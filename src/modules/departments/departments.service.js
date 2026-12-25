import { DEFAULT_DEPARTMENTS } from "../../constants.js";
import { collections } from "../../db.js";

export async function ensureDefaultDepartments() {
  const now = new Date();
  await Promise.all(
    DEFAULT_DEPARTMENTS.map((department) =>
      collections.departments.updateOne(
        { slug: department.slug },
        { $setOnInsert: { ...department, isActive: true, createdAt: now, updatedAt: now } },
        { upsert: true },
      ),
    ),
  );
}

export async function listDepartments({ includeInactive = false } = {}) {
  const filter = includeInactive ? {} : { isActive: true };
  return collections.departments.find(filter).sort({ name: 1 }).toArray();
}

export async function findActiveDepartment(slug) {
  if (typeof slug !== "string") return null;
  return collections.departments.findOne({ slug, isActive: true });
}
