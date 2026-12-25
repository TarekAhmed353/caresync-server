import { Router } from "express";
import { collections } from "../../db.js";
import { notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { requireRole } from "../../middleware/auth-checks.js";
import { PUBLIC_DOCTOR_PROJECTION, toPublicDoctor } from "../doctors/doctors.service.js";

const router = Router();

router.use(requireRole("patient"));

router.get("/", async (req, res) => {
  const saved = await collections.savedDoctors.find({ patientId: req.user._id }).sort({ createdAt: -1 }).toArray();
  const doctors = await collections.doctors
    .find(
      { _id: { $in: saved.map((item) => item.doctorId) }, status: "approved" },
      { projection: PUBLIC_DOCTOR_PROJECTION },
    )
    .toArray();
  const byId = new Map(doctors.map((doctor) => [doctor._id.toString(), doctor]));
  res.json({
    doctors: saved
      .map((item) => byId.get(item.doctorId.toString()))
      .filter(Boolean)
      .map(toPublicDoctor),
  });
});

router.get("/ids", async (req, res) => {
  const saved = await collections.savedDoctors.find({ patientId: req.user._id }).toArray();
  res.json({ ids: saved.map((item) => item.doctorId.toString()) });
});

router.put("/:doctorId", async (req, res) => {
  const doctorId = toObjectId(req.params.doctorId);
  const doctor = doctorId ? await collections.doctors.findOne({ _id: doctorId, status: "approved" }) : null;
  if (!doctor) throw notFoundError("This doctor is not available.");
  await collections.savedDoctors.updateOne(
    { patientId: req.user._id, doctorId },
    { $setOnInsert: { createdAt: new Date() } },
    { upsert: true },
  );
  res.json({ saved: true, message: "Doctor saved." });
});

router.delete("/:doctorId", async (req, res) => {
  const doctorId = toObjectId(req.params.doctorId);
  if (doctorId) await collections.savedDoctors.deleteOne({ patientId: req.user._id, doctorId });
  res.json({ saved: false, message: "Doctor removed from your saved list." });
});

export default router;
