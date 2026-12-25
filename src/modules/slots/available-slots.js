import { collections } from "../../db.js";
import { releaseExpiredHolds } from "../appointments/holds.js";

export const BOOKING_LEAD_MINUTES = 40;
const DAYS_AHEAD = 21;

export async function findAvailableSlots(doctorId, { limit = 120 } = {}) {
  const from = new Date(Date.now() + BOOKING_LEAD_MINUTES * 60 * 1000);
  const to = new Date(Date.now() + DAYS_AHEAD * 24 * 60 * 60 * 1000);

  await releaseExpiredHolds({ doctorId, slotStart: { $gte: from } });

  const [slots, taken] = await Promise.all([
    collections.slots
      .find({ doctorId, start: { $gte: from, $lte: to } })
      .sort({ start: 1 })
      .limit(limit)
      .toArray(),
    collections.appointments
      .find({ doctorId, isActive: true, slotStart: { $gte: from } }, { projection: { slotId: 1 } })
      .toArray(),
  ]);

  const takenIds = new Set(taken.map((item) => item.slotId.toString()));

  return slots
    .filter((slot) => !takenIds.has(slot._id.toString()))
    .map((slot) => ({
      id: slot._id.toString(),
      start: slot.start,
      end: slot.end,
      fee: slot.fee,
      mode: slot.mode,
    }));
}
