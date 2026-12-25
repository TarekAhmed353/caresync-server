import { Router } from "express";
import { collections } from "../../db.js";
import { badRequest, conflict, forbidden, notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { cleanMultiline, toInt } from "../../lib/validate.js";
import { requireRole } from "../../middleware/auth-checks.js";

const router = Router();

export async function refreshDoctorRating(doctorId) {
  const [summary] = await collections.reviews
    .aggregate([
      { $match: { doctorId } },
      { $group: { _id: "$doctorId", average: { $avg: "$rating" }, count: { $sum: 1 } } },
      { $project: { _id: 0, average: { $round: ["$average", 1] }, count: 1 } },
    ])
    .toArray();

  await collections.doctors.updateOne(
    { _id: doctorId },
    { $set: { averageRating: summary?.average ?? 0, reviewCount: summary?.count ?? 0 } },
  );
}

router.get("/latest", async (req, res) => {
  const reviews = await collections.reviews
    .aggregate([
      { $match: { rating: { $gte: 4 } } },
      { $sort: { createdAt: -1 } },
      { $limit: 40 },
      { $group: { _id: "$comment", review: { $first: "$$ROOT" } } },
      { $replaceRoot: { newRoot: "$review" } },
      { $sort: { createdAt: -1 } },
      { $limit: 8 },
      { $lookup: { from: "doctors", localField: "doctorId", foreignField: "_id", as: "doctor" } },
      { $unwind: "$doctor" },
      { $match: { "doctor.status": "approved" } },
      {
        $project: {
          _id: 0,
          id: { $toString: "$_id" },
          patientName: 1,
          patientImage: 1,
          rating: 1,
          comment: 1,
          createdAt: 1,
          doctorName: "$doctor.name",
          departmentName: "$doctor.departmentName",
        },
      },
    ])
    .toArray();
  res.json({ reviews });
});

router.post("/", requireRole("patient"), async (req, res) => {
  const appointmentId = toObjectId(req.body?.appointmentId);
  const rating = toInt(req.body?.rating);
  const comment = cleanMultiline(req.body?.comment);
  const errors = {};
  if (rating === null || rating < 1 || rating > 5) errors.rating = "Choose a rating from 1 to 5 stars.";
  if (comment.length < 10 || comment.length > 500) errors.comment = "Write a comment of 10 to 500 characters.";
  if (Object.keys(errors).length > 0) throw badRequest("Please fix the highlighted fields.", errors);

  const appointment = appointmentId ? await collections.appointments.findOne({ _id: appointmentId }) : null;
  if (!appointment) throw notFoundError("Appointment not found");
  if (!appointment.patientId.equals(req.user._id)) throw forbidden("You can only review your own appointments.");
  if (appointment.status !== "completed") throw conflict("You can review a doctor after the consultation is completed.");

  const review = {
    appointmentId,
    doctorId: appointment.doctorId,
    patientId: req.user._id,
    patientName: req.user.name,
    patientImage: req.user.image,
    rating,
    comment,
    createdAt: new Date(),
  };

  try {
    await collections.reviews.insertOne(review);
  } catch (error) {
    if (error?.code === 11000) throw conflict("You have already reviewed this appointment.", "ALREADY_REVIEWED");
    throw error;
  }

  await refreshDoctorRating(appointment.doctorId);
  res.status(201).json({ review: { rating, comment }, message: "Thank you. Your review is published." });
});

export default router;
