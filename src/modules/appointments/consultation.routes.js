import { Router } from "express";
import { collections } from "../../db.js";
import { badRequest, conflict, forbidden, notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { getPagination } from "../../lib/pagination.js";
import { cleanMultiline, cleanText } from "../../lib/validate.js";
import { requireRole } from "../../middleware/auth-checks.js";
import { toAppointmentResponse } from "./appointments.service.js";

const router = Router();
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const NEXT_STATUS = { "in-progress": "confirmed", completed: "in-progress" };

function todayFilter() {
  const now = Date.now() + DHAKA_OFFSET_MS;
  const start = now - (now % DAY_MS) - DHAKA_OFFSET_MS;
  return { $gte: new Date(start), $lt: new Date(start + DAY_MS) };
}

function queueFilter(view, owner) {
  if (view === "completed") return { ...owner, status: "completed" };
  if (view === "today") {
    return { ...owner, status: { $in: ["confirmed", "in-progress", "completed"] }, slotStart: todayFilter() };
  }
  return { ...owner, status: { $in: ["confirmed", "in-progress"] } };
}

function toPrescriptionResponse(prescription) {
  if (!prescription) return null;
  const { diagnosis, medicines, advice, notes, followUp, createdAt, updatedAt } = prescription;
  return { id: prescription._id.toString(), diagnosis, medicines, advice, notes, followUp, createdAt, updatedAt };
}

async function loadAppointment(req) {
  const _id = toObjectId(req.params.id);
  const appointment = _id ? await collections.appointments.findOne({ _id }) : null;
  if (!appointment) throw notFoundError("Appointment not found");
  return appointment;
}

async function loadDoctorAppointment(req) {
  const appointment = await loadAppointment(req);
  if (!appointment.doctorUserId.equals(req.user._id)) {
    throw forbidden("You can only manage appointments booked with you.");
  }
  return appointment;
}

router.get("/queue", requireRole("operator"), async (req, res) => {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 8 });
  const view = ["active", "today", "completed"].includes(req.query.view) ? req.query.view : "active";
  const owner = { doctorUserId: req.user._id, paymentStatus: "paid" };
  const filter = queueFilter(view, owner);

  const [appointments, total, active, today, completed] = await Promise.all([
    collections.appointments
      .find(filter)
      .sort({ slotStart: view === "completed" ? -1 : 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    collections.appointments.countDocuments(filter),
    collections.appointments.countDocuments(queueFilter("active", owner)),
    collections.appointments.countDocuments(queueFilter("today", owner)),
    collections.appointments.countDocuments(queueFilter("completed", owner)),
  ]);

  const [patients, prescriptions] = await Promise.all([
    collections.users
      .find(
        { _id: { $in: appointments.map((item) => item.patientId) } },
        { projection: { image: 1, phone: 1, medicalHistory: 1 } },
      )
      .toArray(),
    collections.prescriptions.find({ appointmentId: { $in: appointments.map((item) => item._id) } }).toArray(),
  ]);
  const patientById = new Map(patients.map((item) => [item._id.toString(), item]));
  const prescriptionById = new Map(prescriptions.map((item) => [item.appointmentId.toString(), item]));

  res.json({
    items: appointments.map((item) => {
      const patient = patientById.get(item.patientId.toString());
      return {
        ...toAppointmentResponse(item),
        patientImage: patient?.image ?? null,
        patientPhone: patient?.phone ?? item.patientPhone ?? null,
        medicalHistory: patient?.medicalHistory ?? null,
        prescription: toPrescriptionResponse(prescriptionById.get(item._id.toString())),
      };
    }),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    counts: { active, today, completed },
  });
});

router.patch("/:id/attendance", requireRole("operator"), async (req, res) => {
  const appointment = await loadDoctorAppointment(req);
  const attended = req.body?.attended;
  if (typeof attended !== "boolean") throw badRequest("Choose present or absent.");

  const updated = await collections.appointments.findOneAndUpdate(
    { _id: appointment._id, status: "confirmed", paymentStatus: "paid" },
    { $set: { attended, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!updated) throw conflict("Attendance can only be marked before the consultation starts.");

  res.json({
    appointment: toAppointmentResponse(updated),
    message: attended ? "Patient marked present." : "Patient marked absent.",
  });
});

router.patch("/:id/status", requireRole("operator"), async (req, res) => {
  const appointment = await loadDoctorAppointment(req);
  const status = req.body?.status;
  if (typeof status !== "string" || !Object.hasOwn(NEXT_STATUS, status)) {
    throw badRequest("Status must be in-progress or completed.");
  }
  if (appointment.paymentStatus !== "paid") throw conflict("This appointment is not paid yet.");
  if (appointment.status !== NEXT_STATUS[status]) {
    throw conflict(`A ${appointment.status} appointment cannot move to ${status}.`);
  }
  if (status === "in-progress" && appointment.attended === false) {
    throw conflict("This patient is marked absent. Mark them present before you start.");
  }

  const now = new Date();
  const updated = await collections.appointments.findOneAndUpdate(
    { _id: appointment._id, status: NEXT_STATUS[status], paymentStatus: "paid" },
    {
      $set: {
        status,
        attended: true,
        updatedAt: now,
        ...(status === "completed" ? { completedAt: now } : { startedAt: now }),
      },
    },
    { returnDocument: "after" },
  );
  if (!updated) throw conflict("This appointment changed. Please refresh and try again.");

  res.json({
    appointment: toAppointmentResponse(updated),
    message: status === "completed" ? "Consultation completed." : "Consultation started.",
  });
});

function validatePrescription(body = {}) {
  const errors = {};
  const diagnosis = cleanText(body.diagnosis);
  if (diagnosis.length < 3 || diagnosis.length > 200) errors.diagnosis = "Write a diagnosis of 3 to 200 characters.";

  const rows = Array.isArray(body.medicines) ? body.medicines : [];
  if (rows.length > 15) errors.medicines = "Add at most 15 medicines.";
  const medicines = rows.slice(0, 15).map((row) => ({
    name: cleanText(row?.name).slice(0, 100),
    dosage: cleanText(row?.dosage).slice(0, 100),
    duration: cleanText(row?.duration).slice(0, 60),
    instructions: cleanText(row?.instructions).slice(0, 160),
  }));
  if (medicines.some((row) => !row.name || !row.dosage || !row.duration)) {
    errors.medicines = "Each medicine needs a name, dosage and duration.";
  }

  const advice = cleanMultiline(body.advice);
  if (advice.length > 1000) errors.advice = "Advice must be 1000 characters or less.";
  if (!medicines.length && advice.length < 5) errors.advice = "Add at least one medicine or some advice.";

  const notes = cleanMultiline(body.notes);
  if (notes.length > 2000) errors.notes = "Notes must be 2000 characters or less.";
  const followUp = cleanText(body.followUp);
  if (followUp.length > 100) errors.followUp = "Follow-up must be 100 characters or less.";

  return { errors, value: { diagnosis, medicines, advice, notes, followUp } };
}

router.put("/:id/prescription", requireRole("operator"), async (req, res) => {
  const appointment = await loadDoctorAppointment(req);
  if (!["in-progress", "completed"].includes(appointment.status)) {
    throw conflict("Start the consultation before writing a prescription.");
  }

  const { errors, value } = validatePrescription(req.body);
  if (Object.keys(errors).length > 0) throw badRequest("Please fix the highlighted fields.", errors);

  const now = new Date();
  const prescription = await collections.prescriptions.findOneAndUpdate(
    { appointmentId: appointment._id },
    {
      $set: { ...value, updatedAt: now },
      $setOnInsert: {
        doctorId: appointment.doctorId,
        patientId: appointment.patientId,
        createdAt: now,
        ...(appointment.isDemo ? { isDemo: true } : {}),
      },
    },
    { upsert: true, returnDocument: "after" },
  );

  res.json({ prescription: toPrescriptionResponse(prescription), message: "Prescription saved. The patient can download it now." });
});

router.get("/:id/prescription", requireRole("patient", "operator"), async (req, res) => {
  const appointment = await loadAppointment(req);
  const ownerId = req.user.role === "patient" ? appointment.patientId : appointment.doctorUserId;
  if (!ownerId.equals(req.user._id)) throw forbidden("You cannot view this prescription.");

  const [prescription, doctor] = await Promise.all([
    collections.prescriptions.findOne({ appointmentId: appointment._id }),
    collections.doctors.findOne({ _id: appointment.doctorId }, { projection: { qualifications: 1 } }),
  ]);
  if (!prescription) throw notFoundError("The doctor has not written a prescription yet.");

  res.json({
    prescription: toPrescriptionResponse(prescription),
    appointment: { ...toAppointmentResponse(appointment), doctorQualifications: doctor?.qualifications ?? "" },
  });
});

export default router;
