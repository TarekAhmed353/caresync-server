import { Router } from "express";
import { CITIES, MAX_FEE, MIN_FEE } from "../../constants.js";
import { collections } from "../../db.js";
import { notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { escapeRegex, getPagination } from "../../lib/pagination.js";
import { cleanText } from "../../lib/validate.js";
import { findAvailableSlots } from "../slots/available-slots.js";
import doctorMeRouter from "./doctor-me.routes.js";
import { PUBLIC_DOCTOR_PROJECTION, toPublicDoctor } from "./doctors.service.js";

const router = Router();

const SORTS = {
  rating: { averageRating: -1, reviewCount: -1, _id: 1 },
  "fee-asc": { baseFee: 1, averageRating: -1, _id: 1 },
  "fee-desc": { baseFee: -1, averageRating: -1, _id: 1 },
  experience: { experienceYears: -1, averageRating: -1, _id: 1 },
  newest: { approvedAt: -1, createdAt: -1, _id: 1 },
};

function readFee(value) {
  const number = Number.parseInt(value, 10);
  if (!Number.isFinite(number)) return null;
  return Math.min(MAX_FEE, Math.max(0, number));
}

router.use("/me", doctorMeRouter);

router.get("/", async (req, res) => {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 9, maxLimit: 30 });
  const filter = { status: "approved" };

  const search = cleanText(req.query.search).slice(0, 80);
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [
      { name: pattern },
      { departmentName: pattern },
      { conditions: pattern },
      { clinic: pattern },
      { city: pattern },
      { qualifications: pattern },
    ];
  }

  const department = cleanText(req.query.department).toLowerCase();
  if (department && department !== "all") filter.department = department;

  const location = cleanText(req.query.location);
  if (location && location !== "all") {
    const city = CITIES.find((item) => item.toLowerCase() === location.toLowerCase());
    filter.city = city ?? location;
  }

  const minFee = readFee(req.query.minFee);
  const maxFee = readFee(req.query.maxFee);
  if (minFee !== null || maxFee !== null) {
    filter.baseFee = {};
    if (minFee !== null) filter.baseFee.$gte = minFee;
    if (maxFee !== null) filter.baseFee.$lte = maxFee;
  }

  if (req.query.verified === "true") filter.isVerified = true;

  const sortKey = SORTS[req.query.sort] ? req.query.sort : "rating";

  const [doctors, total] = await Promise.all([
    collections.doctors
      .find(filter, { projection: PUBLIC_DOCTOR_PROJECTION })
      .sort(SORTS[sortKey])
      .skip(skip)
      .limit(limit)
      .toArray(),
    collections.doctors.countDocuments(filter),
  ]);

  res.json({
    items: doctors.map(toPublicDoctor),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    sort: sortKey,
    feeRange: { min: MIN_FEE, max: MAX_FEE },
  });
});

async function loadPublicDoctor(id) {
  const _id = toObjectId(id);
  const doctor = _id
    ? await collections.doctors.findOne({ _id, status: "approved" }, { projection: PUBLIC_DOCTOR_PROJECTION })
    : null;
  if (!doctor) throw notFoundError("This doctor is not available.");
  return doctor;
}

router.get("/:id", async (req, res) => {
  const doctor = await loadPublicDoctor(req.params.id);
  const [slots, reviews] = await Promise.all([
    findAvailableSlots(doctor._id),
    collections.reviews
      .find({ doctorId: doctor._id }, { projection: { patientId: 0, appointmentId: 0, isDemo: 0 } })
      .sort({ createdAt: -1 })
      .limit(6)
      .toArray(),
  ]);

  res.json({
    doctor: toPublicDoctor(doctor),
    slots,
    reviews: reviews.map(({ _id, doctorId, ...rest }) => ({ id: _id.toString(), ...rest })),
  });
});

router.get("/:id/slots", async (req, res) => {
  const doctor = await loadPublicDoctor(req.params.id);
  res.json({ slots: await findAvailableSlots(doctor._id) });
});

export default router;
