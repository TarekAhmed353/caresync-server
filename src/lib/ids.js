import { ObjectId } from "mongodb";

export function toObjectId(value) {
  if (typeof value !== "string" || !ObjectId.isValid(value)) return null;
  if (String(new ObjectId(value)) !== value.toLowerCase()) return null;
  return new ObjectId(value);
}

export function withId(doc) {
  if (!doc) return doc;
  const { _id, ...rest } = doc;
  return { id: _id.toString(), ...rest };
}
