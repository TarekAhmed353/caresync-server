import { collections } from "../../db.js";
import { conflict } from "../../lib/http-error.js";
import { releaseExpiredHolds } from "../appointments/holds.js";

export async function assertNoOverlap(doctorId, start, end, excludeId) {
  const filter = { doctorId, start: { $lt: end }, end: { $gt: start } };
  if (excludeId) filter._id = { $ne: excludeId };
  const clash = await collections.slots.findOne(filter, { projection: { start: 1, end: 1 } });
  if (clash) {
    throw conflict("This time overlaps another slot of yours. Choose a different time.", "SLOT_OVERLAP");
  }
}

export async function findActiveAppointment(slotId) {
  await releaseExpiredHolds({ slotId });
  return collections.appointments.findOne(
    { slotId, isActive: true },
    { projection: { status: 1, paymentStatus: 1, patientName: 1 } },
  );
}

export function slotState(slot, appointment, now = new Date()) {
  if (appointment) {
    if (appointment.status === "completed") return "completed";
    if (appointment.status === "pending") return "held";
    return "booked";
  }
  return slot.start <= now ? "expired" : "open";
}

export function toSlotResponse(slot, appointment) {
  return {
    id: slot._id.toString(),
    doctorId: slot.doctorId.toString(),
    start: slot.start,
    end: slot.end,
    fee: slot.fee,
    mode: slot.mode,
    clinic: slot.clinic,
    city: slot.city,
    state: slotState(slot, appointment),
    appointment: appointment
      ? {
          id: appointment._id.toString(),
          status: appointment.status,
          paymentStatus: appointment.paymentStatus,
          patientName: appointment.patientName,
        }
      : null,
  };
}
