import { Router } from "express";
import { DOCTOR_STATUSES } from "../../constants.js";
import { collections } from "../../db.js";
import { badRequest, conflict, notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { escapeRegex, getPagination } from "../../lib/pagination.js";
import { cleanText } from "../../lib/validate.js";
import { toOwnDoctor } from "../doctors/doctors.service.js";

const router = Router();

const allowedMoves = {
  approved: ["pending", "rejected", "suspended"],
  rejected: ["pending"],
  suspended: ["approved"],
};

async function loadDoctor(id) {
  const _id = toObjectId(id);
  const doctor = _id ? await collections.doctors.findOne({ _id }) : null;
  if (!doctor) throw notFoundError("Doctor not found");
  return doctor;
}

router.get("/", async (req, res) => {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 10 });
  const filter = {};

  if (DOCTOR_STATUSES.includes(req.query.status)) {
    filter.status = req.query.status;
  }

  const search = cleanText(req.query.search).slice(0, 80);
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }, { registrationNumber: pattern }, { clinic: pattern }];
  }

  const [doctors, total, statusCounts] = await Promise.all([
    collections.doctors.find(filter).sort({ submittedAt: -1, createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collections.doctors.countDocuments(filter),
    collections.doctors.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]).toArray(),
  ]);

  res.json({
    items: doctors.map(toOwnDoctor),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    counts: Object.fromEntries(statusCounts.map((item) => [item._id, item.count])),
  });
});

router.patch("/:id/status", async (req, res) => {
  const doctor = await loadDoctor(req.params.id);
  const status = req.body?.status;

  if (!allowedMoves[status]) {
    throw badRequest("Status must be approved, rejected or suspended.");
  }

  if (!allowedMoves[status].includes(doctor.status)) {
    throw conflict(`A ${doctor.status} doctor cannot be moved to ${status}.`);
  }

  const reason = cleanText(req.body?.reason);
  if (status === "rejected" && (reason.length < 5 || reason.length > 300)) {
    throw badRequest("Please give a reason of 5 to 300 characters.", { reason: "Give a short reason for the doctor." });
  }

  const set = { status, reviewedAt: new Date(), updatedAt: new Date() };
  if (status === "rejected") {
    set.rejectionReason = reason;
    set.isVerified = false;
  }
  if (status === "approved") {
    set.rejectionReason = null;
    set.approvedAt = doctor.approvedAt ?? new Date();
  }

  const updated = await collections.doctors.findOneAndUpdate(
    { _id: doctor._id, status: doctor.status },
    { $set: set },
    { returnDocument: "after" },
  );

  if (!updated) throw conflict("This doctor was just updated by someone else. Please refresh.");

  res.json({ doctor: toOwnDoctor(updated) });
});

router.patch("/:id/verified", async (req, res) => {
  const doctor = await loadDoctor(req.params.id);

  if (typeof req.body?.isVerified !== "boolean") {
    throw badRequest("isVerified must be true or false.");
  }

  if (req.body.isVerified && doctor.status !== "approved") {
    throw conflict("Approve the doctor before giving the verified badge.");
  }

  const updated = await collections.doctors.findOneAndUpdate(
    { _id: doctor._id },
    { $set: { isVerified: req.body.isVerified, updatedAt: new Date() } },
    { returnDocument: "after" },
  );

  res.json({ doctor: toOwnDoctor(updated) });
});

export default router;
