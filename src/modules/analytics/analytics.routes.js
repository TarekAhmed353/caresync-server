import { Router } from "express";
import { collections } from "../../db.js";
import { requireRole } from "../../middleware/auth-checks.js";
import { findDoctorByUser } from "../doctors/doctors.service.js";
import { lastMonths, mergeMonths, monthKey } from "./months.js";

const router = Router();

router.get("/operator", requireRole("operator"), async (req, res) => {
  const doctor = await findDoctorByUser(req.user._id);
  const months = lastMonths(6);
  const monthEnd = new Date(Date.now() + 366 * 24 * 60 * 60 * 1000);

  if (!doctor) {
    return res.json({
      totals: { revenue: 0, paidBookings: 0, appointments: 0, completed: 0, upcoming: 0, averageRating: 0, reviewCount: 0 },
      monthly: mergeMonths(months, [], []),
      ratings: [5, 4, 3, 2, 1].map((rating) => ({ rating, count: 0 })),
    });
  }

  const doctorId = doctor._id;

  const [revenueTotals, monthlyRevenue, appointmentTotals, monthlyAppointments, ratingTotals, ratingSpread] =
    await Promise.all([
      collections.transactions
        .aggregate([
          { $match: { doctorId, status: "paid" } },
          { $group: { _id: "$doctorId", revenue: { $sum: "$amount" }, paidBookings: { $sum: 1 } } },
          { $project: { _id: 0, revenue: 1, paidBookings: 1 } },
        ])
        .toArray(),
      collections.transactions
        .aggregate([
          { $match: { doctorId, status: "paid", paidAt: { $gte: months[0].start } } },
          { $group: { _id: monthKey("$paidAt"), revenue: { $sum: "$amount" } } },
          { $project: { _id: 0, month: "$_id", revenue: 1 } },
          { $sort: { month: 1 } },
        ])
        .toArray(),
      collections.appointments
        .aggregate([
          { $match: { doctorId, paymentStatus: "paid", status: { $ne: "cancelled" } } },
          {
            $group: {
              _id: "$doctorId",
              appointments: { $sum: 1 },
              completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
              upcoming: { $sum: { $cond: [{ $in: ["$status", ["confirmed", "in-progress"]] }, 1, 0] } },
            },
          },
          { $project: { _id: 0, appointments: 1, completed: 1, upcoming: 1 } },
        ])
        .toArray(),
      collections.appointments
        .aggregate([
          {
            $match: {
              doctorId,
              paymentStatus: "paid",
              status: { $ne: "cancelled" },
              slotStart: { $gte: months[0].start, $lt: monthEnd },
            },
          },
          { $group: { _id: monthKey("$slotStart"), appointments: { $sum: 1 } } },
          { $project: { _id: 0, month: "$_id", appointments: 1 } },
          { $sort: { month: 1 } },
        ])
        .toArray(),
      collections.reviews
        .aggregate([
          { $match: { doctorId } },
          { $group: { _id: "$doctorId", average: { $avg: "$rating" }, reviewCount: { $sum: 1 } } },
          { $project: { _id: 0, averageRating: { $round: ["$average", 1] }, reviewCount: 1 } },
        ])
        .toArray(),
      collections.reviews
        .aggregate([
          { $match: { doctorId } },
          { $group: { _id: "$rating", count: { $sum: 1 } } },
          { $project: { _id: 0, rating: "$_id", count: 1 } },
        ])
        .toArray(),
    ]);

  const spread = new Map(ratingSpread.map((item) => [item.rating, item.count]));

  res.json({
    totals: {
      revenue: revenueTotals[0]?.revenue ?? 0,
      paidBookings: revenueTotals[0]?.paidBookings ?? 0,
      appointments: appointmentTotals[0]?.appointments ?? 0,
      completed: appointmentTotals[0]?.completed ?? 0,
      upcoming: appointmentTotals[0]?.upcoming ?? 0,
      averageRating: ratingTotals[0]?.averageRating ?? 0,
      reviewCount: ratingTotals[0]?.reviewCount ?? 0,
    },
    monthly: mergeMonths(months, monthlyAppointments, monthlyRevenue),
    ratings: [5, 4, 3, 2, 1].map((rating) => ({ rating, count: spread.get(rating) ?? 0 })),
  });
});

export default router;
