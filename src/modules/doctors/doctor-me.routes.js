import { Router } from "express";
import { collections } from "../../db.js";
import { badRequest, forbidden } from "../../lib/http-error.js";
import { requireRole } from "../../middleware/auth-checks.js";
import { validateDoctorProfile } from "./doctor.validation.js";
import { findDoctorByUser, toOwnDoctor } from "./doctors.service.js";

const router = Router();

router.use(requireRole("operator"));

router.get("/", async (req, res) => {
  const doctor = await findDoctorByUser(req.user._id);
  res.json({ doctor: toOwnDoctor(doctor) });
});

router.put("/", async (req, res) => {
  const { errors, value } = await validateDoctorProfile(req.body);

  if (Object.keys(errors).length > 0) {
    throw badRequest("Please fix the highlighted fields.", errors);
  }

  const existing = await findDoctorByUser(req.user._id);

  if (existing?.status === "suspended") {
    throw forbidden("Your doctor listing is suspended. Please contact support.");
  }

  const now = new Date();
  const resubmit = !existing || existing.status === "rejected";
  const update = {
    ...value,
    name: req.user.name,
    email: req.user.email,
    photo: value.photo ?? req.user.image ?? null,
    updatedAt: now,
    ...(resubmit ? { status: "pending", rejectionReason: null, submittedAt: now } : {}),
  };

  const doctor = await collections.doctors.findOneAndUpdate(
    { userId: req.user._id },
    {
      $set: update,
      $setOnInsert: {
        userId: req.user._id,
        isVerified: false,
        averageRating: 0,
        reviewCount: 0,
        createdAt: now,
      },
    },
    { upsert: true, returnDocument: "after" },
  );

  res.status(existing ? 200 : 201).json({
    doctor: toOwnDoctor(doctor),
    message: resubmit
      ? "Profile sent for review. An admin will check your license soon."
      : "Profile updated.",
  });
});

export default router;
