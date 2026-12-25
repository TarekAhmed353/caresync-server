import { closeDB, collections, connectDB } from "../src/db.js";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const weeks = Number.parseInt(process.argv[2], 10) || 8;

await connectDB();
const doctors = await collections.doctors.find({ isDemo: true, status: "approved" }).toArray();
let added = 0;

for (const doctor of doctors) {
  const [latest] = await collections.slots.find({ doctorId: doctor._id }).sort({ start: -1 }).limit(1).toArray();
  if (!latest) continue;

  const lastWeek = await collections.slots
    .find({ doctorId: doctor._id, start: { $gt: new Date(latest.start.getTime() - WEEK_MS) } })
    .toArray();
  const now = new Date();
  const copies = [];

  for (let week = 1; week <= weeks; week += 1) {
    for (const { _id, start, end, ...slot } of lastWeek) {
      const nextStart = new Date(start.getTime() + week * WEEK_MS);
      if (nextStart <= now) continue;
      copies.push({
        ...slot,
        start: nextStart,
        end: new Date(end.getTime() + week * WEEK_MS),
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  if (copies.length > 0) added += (await collections.slots.insertMany(copies)).insertedCount;
}

console.log(`Added ${added} open slots for ${doctors.length} demo doctors.`);
await closeDB();
process.exit(0);
