import { Router } from "express";
import { collections } from "../../db.js";
import { badRequest, conflict, forbidden, notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { getPagination } from "../../lib/pagination.js";
import { requireRole } from "../../middleware/auth-checks.js";
import { releaseExpiredHolds } from "../appointments/holds.js";
import { findDoctorByUser } from "../doctors/doctors.service.js";
import { validateSlot } from "./slot.validation.js";
import { assertNoOverlap, findActiveAppointment, toSlotResponse } from "./slots.service.js";

const router = Router();

router.use(requireRole("operator"));

async function loadApprovedDoctor(req) {
  const doctor = await findDoctorByUser(req.user._id);
  if (!doctor) throw forbidden("Create your doctor profile before adding slots.");
  if (doctor.status !== "approved") {
    throw forbidden("Your profile must be approved by an admin before you can add slots.");
  }
  return doctor;
}

async function loadOwnSlot(req) {
  const _id = toObjectId(req.params.id);
  const slot = _id ? await collections.slots.findOne({ _id }) : null;
  if (!slot) throw notFoundError("Slot not found");
  if (!slot.doctorUserId.equals(req.user._id)) {
    throw forbidden("You can only change your own slots.");
  }
  return slot;
}

function checkSlotInput(body) {
  const { errors, value } = validateSlot(body);
  if (Object.keys(errors).length > 0) throw badRequest("Please fix the highlighted fields.", errors);
  return value;
}

router.get("/mine", async (req, res) => {
  const doctor = await findDoctorByUser(req.user._id);
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 20, maxLimit: 50 });

  if (!doctor) {
    return res.json({ items: [], page, limit, total: 0, totalPages: 1, doctorStatus: null, baseFee: null });
  }

  const now = new Date();
  const past = req.query.range === "past";
  const filter = { doctorId: doctor._id, end: past ? { $lte: now } : { $gt: now } };

  await releaseExpiredHolds({ doctorId: doctor._id });

  const [slots, total, openCount, bookedCount] = await Promise.all([
    collections.slots.find(filter).sort({ start: past ? -1 : 1 }).skip(skip).limit(limit).toArray(),
    collections.slots.countDocuments(filter),
    collections.slots.countDocuments({ doctorId: doctor._id, start: { $gt: now } }),
    collections.appointments.countDocuments({
      doctorId: doctor._id,
      isActive: true,
      slotStart: { $gt: now },
    }),
  ]);

  const appointments = await collections.appointments
    .find(
      { slotId: { $in: slots.map((slot) => slot._id) }, isActive: true },
      { projection: { slotId: 1, status: 1, paymentStatus: 1, patientName: 1 } },
    )
    .toArray();
  const bySlot = new Map(appointments.map((item) => [item.slotId.toString(), item]));

  res.json({
    items: slots.map((slot) => toSlotResponse(slot, bySlot.get(slot._id.toString()))),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    doctorStatus: doctor.status,
    baseFee: doctor.baseFee,
    counts: { upcoming: openCount, booked: bookedCount, open: Math.max(0, openCount - bookedCount) },
  });
});

router.post("/", async (req, res) => {
  const doctor = await loadApprovedDoctor(req);
  const value = checkSlotInput(req.body);
  await assertNoOverlap(doctor._id, value.start, value.end);

  const now = new Date();
  const slot = {
    doctorId: doctor._id,
    doctorUserId: req.user._id,
    doctorName: doctor.name,
    clinic: doctor.clinic,
    city: doctor.city,
    department: doctor.department,
    ...value,
    createdAt: now,
    updatedAt: now,
  };
  const result = await collections.slots.insertOne(slot);

  res.status(201).json({
    slot: toSlotResponse({ _id: result.insertedId, ...slot }, null),
    message: "Slot added. Patients can book it now.",
  });
});

router.patch("/:id", async (req, res) => {
  const slot = await loadOwnSlot(req);
  const doctor = await loadApprovedDoctor(req);

  if (slot.start <= new Date()) throw conflict("This slot has already started and cannot be changed.");
  if (await findActiveAppointment(slot._id)) {
    throw conflict("This slot has a booking, so it cannot be edited.", "SLOT_BOOKED");
  }

  const value = checkSlotInput(req.body);
  await assertNoOverlap(doctor._id, value.start, value.end, slot._id);

  const updated = await collections.slots.findOneAndUpdate(
    { _id: slot._id },
    { $set: { ...value, clinic: doctor.clinic, city: doctor.city, updatedAt: new Date() } },
    { returnDocument: "after" },
  );

  res.json({ slot: toSlotResponse(updated, null), message: "Slot updated." });
});

router.delete("/:id", async (req, res) => {
  const slot = await loadOwnSlot(req);

  if (await findActiveAppointment(slot._id)) {
    throw conflict("This slot has a booking, so it cannot be deleted.", "SLOT_BOOKED");
  }

  await collections.slots.deleteOne({ _id: slot._id });
  res.json({ message: "Slot deleted." });
});

export default router;
