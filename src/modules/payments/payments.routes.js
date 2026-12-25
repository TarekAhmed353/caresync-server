import { Router } from "express";
import { collections } from "../../db.js";
import { badRequest, forbidden, notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { getStripe } from "../../lib/stripe.js";
import { requireRole } from "../../middleware/auth-checks.js";
import { toAppointmentResponse } from "../appointments/appointments.service.js";
import { confirmPayment, createOrReuseCheckout, releaseForSession } from "./payments.service.js";

const router = Router();

export async function stripeWebhook(req, res) {
  let event;

  try {
    event = getStripe().webhooks.constructEvent(
      req.body,
      req.headers["stripe-signature"],
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    return res.status(400).json({ message: "Invalid Stripe signature" });
  }

  try {
    const session = event.data.object;
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await confirmPayment(session);
        break;
      case "checkout.session.expired":
      case "checkout.session.async_payment_failed":
        await releaseForSession(session);
        break;
      default:
        break;
    }
  } catch (error) {
    console.error(`Stripe webhook ${event.type} failed:`, error);
    return res.status(500).json({ message: "Webhook handling failed" });
  }

  res.json({ received: true });
}

router.use(requireRole("patient"));

router.post("/checkout", async (req, res) => {
  const _id = toObjectId(req.body?.appointmentId);
  if (!_id) throw badRequest("Appointment is missing.");
  const appointment = await collections.appointments.findOne({ _id });
  if (!appointment) throw notFoundError("Appointment not found");
  if (!appointment.patientId.equals(req.user._id)) throw forbidden("You can only pay for your own bookings.");

  const url = await createOrReuseCheckout(appointment);
  res.json({ url });
});

router.get("/session/:sessionId", async (req, res) => {
  const sessionId = String(req.params.sessionId);
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sessionId)) throw badRequest("Invalid payment session.");

  let appointment = await collections.appointments.findOne({ stripeSessionId: sessionId });
  let state;

  if (appointment && !appointment.patientId.equals(req.user._id)) {
    throw forbidden("This payment belongs to another account.");
  }

  if (appointment?.paymentStatus === "paid") {
    state = appointment.refundStatus ? "refunded" : "paid";
  } else {
    const session = await getStripe().checkout.sessions.retrieve(sessionId).catch(() => null);
    if (!session) throw notFoundError("Payment session not found");

    const ownerId = toObjectId(session.metadata?.appointmentId ?? "");
    appointment ??= ownerId ? await collections.appointments.findOne({ _id: ownerId }) : null;
    if (!appointment) throw notFoundError("Appointment not found");
    if (!appointment.patientId.equals(req.user._id)) throw forbidden("This payment belongs to another account.");

    if (session.payment_status === "paid") {
      const result = await confirmPayment(session);
      state = result.status === "refunded" ? "refunded" : "paid";
    } else if (session.status === "expired") {
      await releaseForSession(session);
      state = "expired";
    } else if (session.status === "open") {
      state = "open";
    } else {
      state = "unpaid";
    }
    appointment = await collections.appointments.findOne({ _id: appointment._id });
  }

  const transaction = await collections.transactions.findOne(
    { stripeSessionId: sessionId },
    { projection: { _id: 1, amount: 1, currency: 1, paidAt: 1, paymentIntentId: 1, status: 1 } },
  );

  res.json({
    state,
    appointment: toAppointmentResponse(appointment),
    transaction: transaction
      ? {
          id: transaction._id.toString(),
          amount: transaction.amount,
          currency: transaction.currency,
          paidAt: transaction.paidAt,
          paymentIntentId: transaction.paymentIntentId,
          status: transaction.status,
        }
      : null,
  });
});

export default router;
