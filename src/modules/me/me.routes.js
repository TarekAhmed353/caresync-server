import { Router } from "express";
import { collections } from "../../db.js";
import { badRequest } from "../../lib/http-error.js";
import { checkLength, cleanMultiline, cleanText, isHttpsUrl } from "../../lib/validate.js";
import { requireAuth } from "../../middleware/auth-checks.js";

const router = Router();
const PHONE_PATTERN = /^\+?[0-9][0-9\s-]{5,18}$/;

function toProfile(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    image: user.image ?? null,
    phone: user.phone ?? "",
    bio: user.bio ?? "",
    role: user.role,
    medicalHistory: user.role === "patient" ? (user.medicalHistory ?? "") : undefined,
    createdAt: user.createdAt,
  };
}

router.use(requireAuth);

router.get("/", async (req, res) => {
  res.json({ user: toProfile(await collections.users.findOne({ _id: req.user._id })) });
});

router.patch("/", async (req, res) => {
  const body = req.body ?? {};
  const errors = {};
  const changes = {};

  if ("name" in body) {
    changes.name = cleanText(body.name);
    checkLength(errors, "name", changes.name, "Name", 2, 80);
  }
  if ("phone" in body) {
    changes.phone = cleanText(body.phone);
    if (changes.phone && !PHONE_PATTERN.test(changes.phone)) errors.phone = "Enter a valid phone number.";
  }
  if ("bio" in body) {
    changes.bio = cleanMultiline(body.bio);
    if (changes.bio.length > 500) errors.bio = "Bio must be 500 characters or less.";
  }
  if ("image" in body) {
    changes.image = body.image || null;
    if (changes.image && !isHttpsUrl(changes.image)) errors.image = "Use an image link that starts with https.";
  }
  if ("medicalHistory" in body && req.user.role === "patient") {
    changes.medicalHistory = cleanMultiline(body.medicalHistory);
    if (changes.medicalHistory.length > 2000) {
      errors.medicalHistory = "Medical history must be 2000 characters or less.";
    }
  }

  if (Object.keys(errors).length > 0) throw badRequest("Please fix the highlighted fields.", errors);
  if (Object.keys(changes).length === 0) throw badRequest("There is nothing to update.");

  const updatedAt = new Date();
  const user = await collections.users.findOneAndUpdate(
    { _id: req.user._id },
    { $set: { ...changes, updatedAt } },
    { returnDocument: "after" },
  );
  if (changes.name && req.user.role === "operator") {
    await collections.doctors.updateOne({ userId: req.user._id }, { $set: { name: changes.name, updatedAt } });
  }

  res.json({ user: toProfile(user), message: "Your profile is updated." });
});

export default router;
