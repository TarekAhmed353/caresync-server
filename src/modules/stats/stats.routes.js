import { Router } from "express";
import { collections } from "../../db.js";

const router = Router();

router.get("/", async (req, res) => {
  const [consultations, specialists, clinics, ratings] = await Promise.all([
    collections.appointments.countDocuments({ status: "completed" }),
    collections.doctors.countDocuments({ status: "approved" }),
    collections.doctors.distinct("clinic", { status: "approved" }),
    collections.reviews
      .aggregate([
        {
          $group: {
            _id: null,
            reviews: { $sum: 1 },
            averageRating: { $avg: "$rating" },
            happy: { $sum: { $cond: [{ $gte: ["$rating", 4] }, 1, 0] } },
          },
        },
        {
          $project: {
            _id: 0,
            reviews: 1,
            averageRating: { $round: ["$averageRating", 1] },
            satisfaction: { $round: [{ $multiply: [{ $divide: ["$happy", "$reviews"] }, 100] }, 1] },
          },
        },
      ])
      .toArray(),
  ]);

  res.json({
    consultations,
    specialists,
    clinics: clinics.length,
    reviews: ratings[0]?.reviews ?? 0,
    averageRating: ratings[0]?.averageRating ?? 0,
    satisfaction: ratings[0]?.satisfaction ?? 0,
  });
});

export default router;
