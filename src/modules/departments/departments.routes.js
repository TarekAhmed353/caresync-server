import { Router } from "express";
import { collections } from "../../db.js";
import { listDepartments } from "./departments.service.js";

const router = Router();

router.get("/", async (req, res) => {
  const [departments, counts] = await Promise.all([
    listDepartments(),
    collections.doctors
      .aggregate([
        { $match: { status: "approved" } },
        { $group: { _id: "$department", doctorCount: { $sum: 1 } } },
      ])
      .toArray(),
  ]);
  const countBySlug = Object.fromEntries(counts.map((item) => [item._id, item.doctorCount]));

  res.json({
    departments: departments.map(({ _id, slug, name, description, icon }) => ({
      id: _id.toString(),
      slug,
      name,
      description,
      icon,
      doctorCount: countBySlug[slug] ?? 0,
    })),
  });
});

export default router;
