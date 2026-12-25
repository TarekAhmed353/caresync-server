import { Router } from "express";
import { collections } from "../../db.js";
import { badRequest, conflict, notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { checkLength, cleanText } from "../../lib/validate.js";

const router = Router();

export const DEPARTMENT_ICONS = [
  "heart-pulse",
  "brain",
  "baby",
  "sparkles",
  "bone",
  "stethoscope",
  "eye",
  "ear",
  "pill",
  "activity",
];

function slugify(name) {
  return name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function validate(body, { partial = false } = {}) {
  const errors = {};
  const value = {};

  if (!partial || body.name !== undefined) {
    value.name = cleanText(body.name);
    checkLength(errors, "name", value.name, "Name", 3, 40);
  }

  if (!partial || body.description !== undefined) {
    value.description = cleanText(body.description);
    checkLength(errors, "description", value.description, "Description", 20, 240);
  }

  if (!partial || body.icon !== undefined) {
    value.icon = body.icon;
    if (!DEPARTMENT_ICONS.includes(body.icon)) errors.icon = "Please choose an icon.";
  }

  if (body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") errors.isActive = "isActive must be true or false.";
    else value.isActive = body.isActive;
  }

  if (Object.keys(errors).length > 0) {
    throw badRequest("Please fix the highlighted fields.", errors);
  }

  return value;
}

function toAdminDepartment({ _id, ...department }, doctorCount = 0) {
  return { id: _id.toString(), ...department, doctorCount };
}

router.get("/", async (req, res) => {
  const [departments, counts] = await Promise.all([
    collections.departments.find().sort({ name: 1 }).toArray(),
    collections.doctors.aggregate([{ $group: { _id: "$department", count: { $sum: 1 } } }]).toArray(),
  ]);
  const countBySlug = Object.fromEntries(counts.map((item) => [item._id, item.count]));

  res.json({
    departments: departments.map((department) =>
      toAdminDepartment(department, countBySlug[department.slug] ?? 0),
    ),
    icons: DEPARTMENT_ICONS,
  });
});

router.post("/", async (req, res) => {
  const value = validate(req.body ?? {});
  const slug = slugify(value.name);

  if (!slug) throw badRequest("Name must contain letters.");

  const now = new Date();
  const department = { ...value, slug, isActive: value.isActive ?? true, createdAt: now, updatedAt: now };

  try {
    const result = await collections.departments.insertOne(department);
    res.status(201).json({ department: toAdminDepartment({ _id: result.insertedId, ...department }) });
  } catch (error) {
    if (error.code === 11000) throw conflict("A department with this name already exists.");
    throw error;
  }
});

router.patch("/:id", async (req, res) => {
  const _id = toObjectId(req.params.id);
  if (!_id) throw notFoundError("Department not found");

  const value = validate(req.body ?? {}, { partial: true });
  if (Object.keys(value).length === 0) throw badRequest("Nothing to update.");

  const department = await collections.departments.findOneAndUpdate(
    { _id },
    { $set: { ...value, updatedAt: new Date() } },
    { returnDocument: "after" },
  );

  if (!department) throw notFoundError("Department not found");

  if (value.name) {
    await collections.doctors.updateMany(
      { department: department.slug },
      { $set: { departmentName: department.name } },
    );
  }

  res.json({ department: toAdminDepartment(department) });
});

export default router;
