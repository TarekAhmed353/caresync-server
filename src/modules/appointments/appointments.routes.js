import { Router } from "express";
import { collections } from "../../db.js";
import { HttpError, badRequest, conflict, forbidden, notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { getPagination } from "../../lib/pagination.js";
import { cleanMultiline } from "../../lib/validate.js";
import { requireAuth, requireRole } from "../../middleware/auth-checks.js";
import { BOOKING_LEAD_MINUTES } from "../slots/available-slots.js";
import { closeCheckoutForCancel } from "../payments/payments.service.js";
import { releaseExpiredHolds } from "./holds.js";
import { HOLD_MINUTES, MAX_OPEN_HOLDS, canView, toAppointmentResponse } from "./appointments.service.js";

const router = Router();

router.post("/", requireRole("patient"), async (req, res) => {
  const slotId = toObjectId(req.body?.slotId);
  const symptoms = cleanMultiline(req.body?.symptoms);
  const errors = {};
  if (!slotId) errors.slotId = "Please choose a time slot.";
  if (symptoms.length < 10) errors.symptoms = "Please describe your symptoms in at least 10 characters.";
  else if (symptoms.length > 600) errors.symptoms = "Symptoms must be 600 characters or less.";
  if (Object.keys(errors).length > 0) throw badRequest("Please fix the highlighted fields.", errors);

  const slot = await collections.slots.findOne({ _id: slotId });
  if (!slot) throw notFoundError("This slot no longer exists. Please choose another time.");

  if (slot.start.getTime() < Date.now() + BOOKING_LEAD_MINUTES * 60 * 1000) {
    throw conflict("This slot starts too soon to book online. Please choose a later time.", "SLOT_TOO_SOON");
  }

  const doctor = await collections.doctors.findOne({ _id: slot.doctorId, status: "approved" });
  if (!doctor) throw conflict("This doctor is not taking bookings right now.", "DOCTOR_UNAVAILABLE");

  await releaseExpiredHolds({ $or: [{ slotId }, { patientId: req.user._id }] });

  const [clash, openHolds] = await Promise.all([
    collections.appointments.findOne({
      patientId: req.user._id,
      isActive: true,
      status: { $ne: "completed" },
      slotStart: { $lt: slot.end },
      slotEnd: { $gt: slot.start },
    }),
    collections.appointments.countDocuments({
      patientId: req.user._id,
      isActive: true,
      status: "pending",
      paymentStatus: "unpaid",
    }),
  ]);

  if (clash) {
    throw conflict(
      clash.slotId.equals(slotId)
        ? "You already have this slot on hold. Open My appointments to pay for it."
        : "You already have another booking at this time.",
      "PATIENT_CLASH",
    );
  }

  if (openHolds >= MAX_OPEN_HOLDS) {
    throw conflict("Please pay for or cancel your other unpaid bookings first.", "TOO_MANY_HOLDS");
  }

  const now = new Date();
  const appointment = {
    slotId,
    doctorId: doctor._id,
    doctorUserId: doctor.userId,
    doctorName: doctor.name,
    doctorPhoto: doctor.photo ?? null,
    department: doctor.department,
    departmentName: doctor.departmentName,
    clinic: slot.clinic,
    city: slot.city,
    registrationNumber: doctor.registrationNumber,
    patientId: req.user._id,
    patientName: req.user.name,
    patientEmail: req.user.email,
    patientPhone: req.user.phone ?? null,
    slotStart: slot.start,
    slotEnd: slot.end,
    mode: slot.mode,
    fee: slot.fee,
    symptoms,
    status: "pending",
    paymentStatus: "unpaid",
    isActive: true,
    holdExpiresAt: new Date(now.getTime() + HOLD_MINUTES * 60 * 1000),
    stripeSessionId: null,
    attended: null,
    createdAt: now,
    updatedAt: now,
  };

  try {
    const result = await collections.appointments.insertOne(appointment);
    appointment._id = result.insertedId;
  } catch (error) {
    if (error?.code === 11000) {
      throw new HttpError(409, "Sorry, someone else just booked this slot. Please choose another time.", {
        code: "SLOT_TAKEN",
      });
    }
    throw error;
  }

  res.status(201).json({
    appointment: toAppointmentResponse(appointment),
    message: `Slot held for ${HOLD_MINUTES} minutes. Complete the payment to confirm.`,
  });
});

const PATIENT_VIEWS = {
  upcoming: ["pending", "confirmed", "in-progress"],
  completed: ["completed"],
  cancelled: ["cancelled"],
};

router.get("/mine", requireRole("patient"), async (req, res) => {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 8 });
  const view = Object.hasOwn(PATIENT_VIEWS, req.query.view) ? req.query.view : "upcoming";
  const owner = { patientId: req.user._id };
  const filter = { ...owner, status: { $in: PATIENT_VIEWS[view] } };

  await releaseExpiredHolds(owner);

  const [appointments, total, statusCounts] = await Promise.all([
    collections.appointments
      .find(filter)
      .sort({ slotStart: view === "upcoming" ? 1 : -1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    collections.appointments.countDocuments(filter),
    collections.appointments
      .aggregate([{ $match: owner }, { $group: { _id: "$status", count: { $sum: 1 } } }])
      .toArray(),
  ]);

  const ids = appointments.map((item) => item._id);
  const [reviews, prescriptions] = await Promise.all([
    collections.reviews
      .find({ appointmentId: { $in: ids } }, { projection: { appointmentId: 1, rating: 1, comment: 1 } })
      .toArray(),
    collections.prescriptions.find({ appointmentId: { $in: ids } }, { projection: { appointmentId: 1 } }).toArray(),
  ]);
  const reviewById = new Map(reviews.map((item) => [item.appointmentId.toString(), item]));
  const prescribed = new Set(prescriptions.map((item) => item.appointmentId.toString()));
  const byStatus = Object.fromEntries(statusCounts.map((item) => [item._id, item.count]));

  res.json({
    items: appointments.map((item) => {
      const review = reviewById.get(item._id.toString());
      return {
        ...toAppointmentResponse(item),
        review: review ? { rating: review.rating, comment: review.comment } : null,
        hasPrescription: prescribed.has(item._id.toString()),
      };
    }),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    counts: Object.fromEntries(
      Object.entries(PATIENT_VIEWS).map(([key, statuses]) => [
        key,
        statuses.reduce((sum, status) => sum + (byStatus[status] ?? 0), 0),
      ]),
    ),
  });
});

router.patch("/:id/cancel", requireRole("patient"), async (req, res) => {
  const _id = toObjectId(req.params.id);
  const appointment = _id ? await collections.appointments.findOne({ _id }) : null;
  if (!appointment) throw notFoundError("Appointment not found");
  if (!appointment.patientId.equals(req.user._id)) throw forbidden("You can only cancel your own appointments.");
  if (appointment.status !== "pending" || appointment.paymentStatus !== "unpaid") {
    throw conflict("Only pending appointments can be cancelled.", "NOT_PENDING");
  }

  await closeCheckoutForCancel(appointment);

  const now = new Date();
  const updated = await collections.appointments.findOneAndUpdate(
    { _id, status: "pending", paymentStatus: "unpaid", stripeSessionId: appointment.stripeSessionId },
    {
      $set: {
        status: "cancelled",
        isActive: false,
        cancelledAt: now,
        cancelReason: "Cancelled by the patient.",
        updatedAt: now,
      },
    },
    { returnDocument: "after" },
  );

  if (!updated) {
    const latest = await collections.appointments.findOne({ _id });
    if (latest?.status !== "cancelled") {
      throw conflict("This booking changed while you were cancelling. Please refresh and try again.", "CHANGED");
    }
    return res.json({ appointment: toAppointmentResponse(latest), message: "Appointment cancelled." });
  }

  res.json({ appointment: toAppointmentResponse(updated), message: "Appointment cancelled." });
});

router.get("/:id", requireAuth, async (req, res) => {
  const _id = toObjectId(req.params.id);
  const appointment = _id ? await collections.appointments.findOne({ _id }) : null;
  if (!appointment) throw notFoundError("Appointment not found");
  if (!canView(appointment, req.user)) throw forbidden("You cannot view this appointment.");
  const response = toAppointmentResponse(appointment, { includeSession: true });
  if (req.user.role === "admin") delete response.symptoms;
  res.json({ appointment: response });
});

export default router;
