import { collections } from "../../db.js";

export function expiredHoldFilter(now = new Date()) {
  return {
    isActive: true,
    status: "pending",
    paymentStatus: "unpaid",
    holdExpiresAt: { $lte: now },
  };
}

export async function releaseExpiredHolds(extraFilter = {}) {
  const now = new Date();
  const result = await collections.appointments.updateMany(
    { ...extraFilter, ...expiredHoldFilter(now) },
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
  return result.modifiedCount;
}
