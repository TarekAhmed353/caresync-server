import { Router } from "express";
import { collections } from "../../db.js";
import { badRequest, forbidden, notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { escapeRegex, getPagination } from "../../lib/pagination.js";
import { cleanText } from "../../lib/validate.js";

const router = Router();

const roles = ["patient", "operator", "admin"];

function toAdminUser({ _id, ...user }) {
  return { id: _id.toString(), ...user };
}

async function loadOtherUser(req) {
  const _id = toObjectId(req.params.id);
  if (!_id) throw notFoundError("User not found");
  if (_id.equals(req.user._id)) throw forbidden("You cannot change your own account here.");
  const user = await collections.users.findOne({ _id });
  if (!user) throw notFoundError("User not found");
  return user;
}

router.get("/", async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filter = {};

  if (roles.includes(req.query.role)) {
    filter.role = req.query.role;
  }

  if (req.query.status === "suspended") filter.isSuspended = true;
  if (req.query.status === "active") filter.isSuspended = { $ne: true };

  const search = cleanText(req.query.search).slice(0, 80);
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const [users, total, roleCounts] = await Promise.all([
    collections.users
      .find(filter, {
        projection: { name: 1, email: 1, image: 1, role: 1, roleChosen: 1, isSuspended: 1, createdAt: 1 },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    collections.users.countDocuments(filter),
    collections.users.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]).toArray(),
  ]);

  res.json({
    users: users.map(toAdminUser),
    items: users.map(toAdminUser),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    counts: Object.fromEntries(roleCounts.map((item) => [item._id ?? "none", item.count])),
  });
});

router.patch("/:id/role", async (req, res) => {
  const user = await loadOtherUser(req);
  const role = req.body?.role;

  if (!roles.includes(role)) {
    throw badRequest("Role must be patient, operator or admin.");
  }

  await collections.users.updateOne(
    { _id: user._id },
    { $set: { role, roleChosen: true, updatedAt: new Date() } },
  );

  if (user.role === "operator" && role !== "operator") {
    await collections.doctors.updateOne(
      { userId: user._id, status: { $in: ["approved", "pending"] } },
      { $set: { status: "suspended", updatedAt: new Date() } },
    );
  }

  res.json({ user: toAdminUser({ ...user, role, roleChosen: true }) });
});

router.patch("/:id/suspension", async (req, res) => {
  const user = await loadOtherUser(req);

  if (typeof req.body?.isSuspended !== "boolean") {
    throw badRequest("isSuspended must be true or false.");
  }

  const isSuspended = req.body.isSuspended;

  await collections.users.updateOne(
    { _id: user._id },
    { $set: { isSuspended, updatedAt: new Date() } },
  );

  if (isSuspended) {
    await Promise.all([
      collections.sessions.deleteMany({ userId: user._id }),
      collections.doctors.updateOne(
        { userId: user._id, status: "approved" },
        { $set: { status: "suspended", updatedAt: new Date() } },
      ),
    ]);
  }

  res.json({ user: toAdminUser({ ...user, isSuspended }) });
});

export default router;
