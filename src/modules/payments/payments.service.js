import { clientUrl } from "../../config.js";
import { MIN_FEE } from "../../constants.js";
import { collections } from "../../db.js";
import { conflict } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { getStripe } from "../../lib/stripe.js";
import { releaseExpiredHolds } from "../appointments/holds.js";

const SESSION_MINUTES = 31;
const HOLD_BUFFER_MINUTES = 4;

function dhakaLabel(date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

function isPayable(appointment) {
  return appointment.isActive && appointment.status === "pending" && appointment.paymentStatus === "unpaid";
}

export async function createOrReuseCheckout(appointment) {
  const stripe = getStripe();

  if (appointment.paymentStatus === "paid") {
    throw conflict("This appointment is already paid.", "ALREADY_PAID");
  }

  await releaseExpiredHolds({ _id: appointment._id });
  const fresh = await collections.appointments.findOne({ _id: appointment._id });
  if (!isPayable(fresh)) {
    throw conflict("This booking is no longer on hold. Please choose a slot again.", "HOLD_EXPIRED");
  }

  if (fresh.stripeSessionId) {
    const existing = await stripe.checkout.sessions.retrieve(fresh.stripeSessionId);
    if (existing.status === "complete" && existing.payment_status === "paid") {
      await confirmPayment(existing);
      throw conflict("This appointment is already paid.", "ALREADY_PAID");
    }
    if (existing.status === "open" && existing.expires_at * 1000 > Date.now() + 2 * 60 * 1000) {
      return existing.url;
    }
    if (existing.status === "open") {
      await stripe.checkout.sessions.expire(existing.id).catch(() => null);
    }
  }

  const slot = await collections.slots.findOne({ _id: fresh.slotId }, { projection: { fee: 1 } });
  const fee = slot?.fee ?? fresh.fee;
  if (!Number.isInteger(fee) || fee < MIN_FEE) {
    throw conflict("This slot has an invalid fee. Please contact support.", "INVALID_FEE");
  }

  const now = Date.now();
  const expiresAt = Math.floor((now + SESSION_MINUTES * 60 * 1000) / 1000);
  const holdUntil = new Date(Math.max(fresh.holdExpiresAt?.getTime() ?? 0, expiresAt * 1000 + HOLD_BUFFER_MINUTES * 60 * 1000));
  const appointmentId = fresh._id.toString();
  const doctorLabel = /^dr\.?\s/i.test(fresh.doctorName) ? fresh.doctorName : `Dr. ${fresh.doctorName}`;

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: fresh.patientEmail,
    client_reference_id: appointmentId,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "bdt",
          unit_amount: fee * 100,
          product_data: {
            name: `${fresh.departmentName} consultation with ${doctorLabel}`,
            description: `${dhakaLabel(fresh.slotStart)} (Dhaka time), ${fresh.mode === "online" ? "online video call" : `${fresh.clinic}, ${fresh.city}`}`,
          },
        },
      },
    ],
    metadata: { appointmentId },
    payment_intent_data: { metadata: { appointmentId } },
    expires_at: expiresAt,
    success_url: `${clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${clientUrl}/payment/cancel?appointment=${appointmentId}`,
  });

  const updated = await collections.appointments.updateOne(
    { _id: fresh._id, isActive: true, status: "pending", paymentStatus: "unpaid" },
    {
      $set: {
        stripeSessionId: session.id,
        stripeSessionUrl: session.url,
        fee,
        holdExpiresAt: holdUntil,
        updatedAt: new Date(),
      },
    },
  );

  if (updated.matchedCount === 0) {
    await stripe.checkout.sessions.expire(session.id).catch(() => null);
    throw conflict("This booking is no longer on hold. Please choose a slot again.", "HOLD_EXPIRED");
  }

  return session.url;
}

async function refundPayment(session, reason) {
  const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!paymentIntent) return null;
  try {
    const refund = await getStripe().refunds.create({ payment_intent: paymentIntent, metadata: { reason } });
    return refund.id;
  } catch (error) {
    console.error(`Refund failed for session ${session.id}: ${error.message}`);
    return null;
  }
}

export async function confirmPayment(session) {
  if (session.payment_status !== "paid") return { status: "unpaid" };

  const appointmentId = toObjectId(session.metadata?.appointmentId ?? session.client_reference_id);
  const appointment = appointmentId ? await collections.appointments.findOne({ _id: appointmentId }) : null;
  if (!appointment) {
    console.error(`Paid session ${session.id} has no matching appointment.`);
    return { status: "missing" };
  }

  const paymentIntentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;
  const amount = Math.round((session.amount_total ?? 0) / 100);
  const now = new Date();

  await collections.transactions.updateOne(
    { stripeSessionId: session.id },
    {
      $setOnInsert: {
        stripeSessionId: session.id,
        paymentIntentId,
        appointmentId: appointment._id,
        patientId: appointment.patientId,
        patientName: appointment.patientName,
        patientEmail: appointment.patientEmail,
        doctorId: appointment.doctorId,
        doctorName: appointment.doctorName,
        department: appointment.department,
        amount,
        currency: session.currency ?? "bdt",
        status: "paid",
        createdAt: now,
        paidAt: now,
      },
    },
    { upsert: true },
  );

  if (appointment.paymentStatus === "paid") {
    return { status: "paid", appointmentId: appointment._id };
  }

  const confirmFields = {
    status: "confirmed",
    paymentStatus: "paid",
    isActive: true,
    holdExpiresAt: null,
    stripeSessionId: session.id,
    paymentIntentId,
    paidAmount: amount,
    confirmedAt: now,
    updatedAt: now,
  };

  try {
    const result = await collections.appointments.updateOne(
      { _id: appointment._id, paymentStatus: "unpaid", status: { $in: ["pending", "cancelled"] } },
      { $set: confirmFields, $unset: { cancelledAt: "", cancelReason: "" } },
    );
    if (result.matchedCount === 0) {
      const latest = await collections.appointments.findOne({ _id: appointment._id });
      return { status: latest?.paymentStatus === "paid" ? "paid" : "unpaid", appointmentId: appointment._id };
    }
    return { status: "paid", appointmentId: appointment._id };
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const refundId = await refundPayment(session, "slot_taken");
    await Promise.all([
      collections.appointments.updateOne(
        { _id: appointment._id },
        {
          $set: {
            paymentStatus: "paid",
            refundStatus: refundId ? "refunded" : "refund-needed",
            cancelReason: "The slot was taken after your hold ended. Your payment is being refunded.",
            updatedAt: now,
          },
        },
      ),
      collections.transactions.updateOne(
        { stripeSessionId: session.id },
        { $set: { status: refundId ? "refunded" : "refund-needed", refundId, updatedAt: now } },
      ),
    ]);
    return { status: "refunded", appointmentId: appointment._id };
  }
}

export async function releaseForSession(session) {
  const now = new Date();
  await collections.appointments.updateOne(
    { stripeSessionId: session.id, status: "pending", paymentStatus: "unpaid", isActive: true },
    {
      $set: {
        status: "cancelled",
        isActive: false,
        cancelledAt: now,
        cancelReason: "Payment was not completed in time.",
        updatedAt: now,
      },
    },
  );
}

export async function closeCheckoutForCancel(appointment) {
  if (!appointment.stripeSessionId) return;

  const stripe = getStripe();
  let session = await stripe.checkout.sessions.retrieve(appointment.stripeSessionId);

  if (session.status === "open") {
    try {
      session = await stripe.checkout.sessions.expire(session.id);
    } catch {
      session = await stripe.checkout.sessions.retrieve(session.id);
    }
  }

  if (session.payment_status === "paid") {
    await confirmPayment(session);
    throw conflict("Your payment already went through, so this booking is confirmed and cannot be cancelled.", "ALREADY_PAID");
  }

  if (session.status !== "expired") {
    throw conflict("Your payment is still being processed. Please try again in a minute.", "PAYMENT_PROCESSING");
  }
}
