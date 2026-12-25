import { Router } from "express";
import { collections } from "../../db.js";
import { escapeRegex, getPagination } from "../../lib/pagination.js";

const router = Router();

const roles = ["patient", "operator", "admin"];

router.get("/", async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filter = {};

  if (roles.includes(req.query.role)) {
    filter.role = req.query.role;
  }

  if (typeof req.query.search === "string" && req.query.search.trim()) {
    const pattern = new RegExp(escapeRegex(req.query.search.trim().slice(0, 80)), "i");
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const [users, total] = await Promise.all([
    collections.users
      .find(filter, {
        projection: {
          name: 1,
          email: 1,
          image: 1,
          role: 1,
          roleChosen: 1,
          isSuspended: 1,
          createdAt: 1,
        },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    collections.users.countDocuments(filter),
  ]);

  res.json({
    users: users.map(({ _id, ...user }) => ({ id: _id.toString(), ...user })),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
});

export default router;
