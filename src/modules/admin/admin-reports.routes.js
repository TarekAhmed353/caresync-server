import { Router } from "express";
import { collections } from "../../db.js";
import { escapeRegex, getPagination } from "../../lib/pagination.js";
import { cleanText } from "../../lib/validate.js";
import { lastMonths, mergeMonths, monthKey } from "../analytics/months.js";
import { toAppointmentResponse } from "../appointments/appointments.service.js";
import { releaseExpiredHolds } from "../appointments/holds.js";

const router = Router();
const APPOINTMENT_STATUSES = ["pending", "confirmed", "in-progress", "completed", "cancelled"];
const TRANSACTION_STATUSES = ["paid", "refunded", "refund-needed"];

function readSearch(value, fields) {
  const search = cleanText(value).slice(0, 80);
  if (!search) return {};
  const pattern = new RegExp(escapeRegex(search), "i");
  return { $or: fields.map((field) => ({ [field]: pattern })) };
}

async function countByStatus(collection) {
  const rows = await collection.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]).toArray();
  return Object.fromEntries(rows.map((row) => [row._id, row.count]));
}

router.get("/analytics", async (req, res) => {
  await releaseExpiredHolds();
  const months = lastMonths(6);

  const [revenue, usersByRole, activeAppointments, completedAppointments, topDepartments, monthlyRevenue, monthlyAppointments, pendingDoctors, approvedDoctors] =
    await Promise.all([
      collections.transactions
        .aggregate([
          { $match: { status: "paid" } },
          { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
          { $project: { _id: 0, total: 1, count: 1 } },
        ])
        .toArray(),
      collections.users.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]).toArray(),
      collections.appointments.countDocuments({ status: { $in: ["pending", "confirmed", "in-progress"] } }),
      collections.appointments.countDocuments({ status: "completed" }),
      collections.appointments
        .aggregate([
          { $match: { paymentStatus: "paid", status: { $ne: "cancelled" } } },
          { $group: { _id: "$departmentName", bookings: { $sum: 1 }, revenue: { $sum: "$fee" } } },
          { $project: { _id: 0, department: "$_id", bookings: 1, revenue: 1 } },
          { $sort: { bookings: -1, department: 1 } },
          { $limit: 6 },
        ])
        .toArray(),
      collections.transactions
        .aggregate([
          { $match: { status: "paid", paidAt: { $gte: months[0].start } } },
          { $group: { _id: monthKey("$paidAt"), revenue: { $sum: "$amount" } } },
          { $project: { _id: 0, month: "$_id", revenue: 1 } },
        ])
        .toArray(),
      collections.appointments
        .aggregate([
          { $match: { paymentStatus: "paid", status: { $ne: "cancelled" }, slotStart: { $gte: months[0].start } } },
          { $group: { _id: monthKey("$slotStart"), appointments: { $sum: 1 } } },
          { $project: { _id: 0, month: "$_id", appointments: 1 } },
        ])
        .toArray(),
      collections.doctors.countDocuments({ status: "pending" }),
      collections.doctors.countDocuments({ status: "approved" }),
    ]);

  const roles = Object.fromEntries(usersByRole.map((row) => [row._id, row.count]));

  res.json({
    totals: {
      revenue: revenue[0]?.total ?? 0,
      payments: revenue[0]?.count ?? 0,
      users: usersByRole.reduce((sum, row) => sum + row.count, 0),
      patients: roles.patient ?? 0,
      operators: roles.operator ?? 0,
      activeAppointments,
      completedAppointments,
      pendingDoctors,
      approvedDoctors,
    },
    topDepartments,
    monthly: mergeMonths(months, monthlyAppointments, monthlyRevenue),
  });
});

router.get("/bookings", async (req, res) => {
  await releaseExpiredHolds();
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 10 });
  const filter = readSearch(req.query.search, ["patientName", "patientEmail", "doctorName", "clinic"]);
  if (APPOINTMENT_STATUSES.includes(req.query.status)) filter.status = req.query.status;

  const [bookings, total, counts] = await Promise.all([
    collections.appointments
      .find(filter, { projection: { symptoms: 0 } })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    collections.appointments.countDocuments(filter),
    countByStatus(collections.appointments),
  ]);

  res.json({
    items: bookings.map((item) => toAppointmentResponse(item)),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    counts,
  });
});

router.get("/transactions", async (req, res) => {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 10 });
  const filter = readSearch(req.query.search, ["patientName", "patientEmail", "doctorName", "paymentIntentId", "stripeSessionId"]);
  if (TRANSACTION_STATUSES.includes(req.query.status)) filter.status = req.query.status;

  const [transactions, total, counts, revenue] = await Promise.all([
    collections.transactions.find(filter).sort({ paidAt: -1, _id: -1 }).skip(skip).limit(limit).toArray(),
    collections.transactions.countDocuments(filter),
    countByStatus(collections.transactions),
    collections.transactions
      .aggregate([{ $match: { status: "paid" } }, { $group: { _id: null, total: { $sum: "$amount" } } }])
      .toArray(),
  ]);

  res.json({
    items: transactions.map((item) => ({
      id: item._id.toString(),
      appointmentId: item.appointmentId.toString(),
      paymentIntentId: item.paymentIntentId,
      patientName: item.patientName,
      patientEmail: item.patientEmail,
      doctorName: item.doctorName,
      amount: item.amount,
      currency: item.currency,
      status: item.status,
      paidAt: item.paidAt,
    })),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    counts,
    totalRevenue: revenue[0]?.total ?? 0,
  });
});

export default router;
