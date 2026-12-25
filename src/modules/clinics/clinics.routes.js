import { Router } from "express";
import { collections } from "../../db.js";

const router = Router();

router.get("/", async (req, res) => {
  const clinics = await collections.doctors
    .aggregate([
      { $match: { status: "approved" } },
      {
        $group: {
          _id: { name: "$clinic", city: "$city" },
          doctorCount: { $sum: 1 },
          departments: { $addToSet: "$departmentName" },
          startingFee: { $min: "$baseFee" },
        },
      },
      { $project: { _id: 0, name: "$_id.name", city: "$_id.city", doctorCount: 1, departments: 1, startingFee: 1 } },
      { $sort: { city: 1, name: 1 } },
      { $limit: 60 },
    ])
    .toArray();
  res.json({ clinics });
});

export default router;
