import { Router } from "express";
import { collections } from "../../db.js";
import { badRequest, forbidden, notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { getPagination } from "../../lib/pagination.js";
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

router.get("/mine", async (req, res) => {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 10 });
  const filter = { patientId: req.user._id };
  const [transactions, total, totals] = await Promise.all([
    collections.transactions.find(filter).sort({ paidAt: -1, _id: -1 }).skip(skip).limit(limit).toArray(),
    collections.transactions.countDocuments(filter),
    collections.transactions
      .aggregate([{ $match: { ...filter, status: "paid" } }, { $group: { _id: null, spent: { $sum: "$amount" }, count: { $sum: 1 } } }])
      .toArray(),
  ]);
  const appointments = await collections.appointments
    .find({ _id: { $in: transactions.map((item) => item.appointmentId) } })
    .toArray();
  const byId = new Map(appointments.map((item) => [item._id.toString(), item]));

  res.json({
    items: transactions.map((item) => ({
      id: item._id.toString(),
      paymentIntentId: item.paymentIntentId,
      amount: item.amount,
      currency: item.currency,
      status: item.status,
      paidAt: item.paidAt,
      appointment: toAppointmentResponse(byId.get(item.appointmentId.toString()) ?? null),
    })),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    totalSpent: totals[0]?.spent ?? 0,
    paidCount: totals[0]?.count ?? 0,
  });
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
