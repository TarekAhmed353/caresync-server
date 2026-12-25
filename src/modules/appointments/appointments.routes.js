import { Router } from "express";
import { collections } from "../../db.js";
import { HttpError, badRequest, conflict, forbidden, notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { cleanMultiline } from "../../lib/validate.js";
import { requireAuth, requireRole } from "../../middleware/auth-checks.js";
import { BOOKING_LEAD_MINUTES } from "../slots/available-slots.js";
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

router.get("/:id", requireAuth, async (req, res) => {
  const _id = toObjectId(req.params.id);
  const appointment = _id ? await collections.appointments.findOne({ _id }) : null;
  if (!appointment) throw notFoundError("Appointment not found");
  if (!canView(appointment, req.user)) throw forbidden("You cannot view this appointment.");
  res.json({ appointment: toAppointmentResponse(appointment, { includeSession: true }) });
});

export default router;
