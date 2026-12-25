import { Router } from "express";
import { collections } from "../../db.js";
import { badRequest } from "../../lib/http-error.js";
import { rateLimit } from "../../lib/rate-limit.js";
import { cleanMultiline } from "../../lib/validate.js";
import { requireRole } from "../../middleware/auth-checks.js";
import { listDepartments } from "../departments/departments.service.js";
import { PUBLIC_DOCTOR_PROJECTION, toPublicDoctor } from "../doctors/doctors.service.js";
import { DISCLAIMER, EMERGENCY_NOTICE, askTriage, hasWarningSign } from "./triage.service.js";

const router = Router();
const MAX_MESSAGE = 1000;
const MAX_HISTORY = 8;

function cleanHistory(value) {
  if (!Array.isArray(value)) return [];
  const turns = value
    .slice(-MAX_HISTORY)
    .map((item) => ({
      role: item?.role === "assistant" ? "assistant" : "user",
      text: cleanMultiline(item?.text).slice(0, 2000),
    }))
    .filter((item) => item.text);
  while (turns.length && turns[0].role === "assistant") turns.shift();
  return turns;
}

router.post(
  "/chat",
  requireRole("patient"),
  rateLimit({
    windowMs: 60 * 1000,
    max: 8,
    message: "You are sending messages quickly. Please wait a minute and try again.",
  }),
  async (req, res) => {
    const message = cleanMultiline(req.body?.message);
    if (message.length < 2) throw badRequest("Please type your question.");
    if (message.length > MAX_MESSAGE) throw badRequest(`Please keep your message under ${MAX_MESSAGE} characters.`);

    const warning = hasWarningSign(message);
    const departments = await listDepartments();
    let result;

    try {
      result = await askTriage({ message, history: cleanHistory(req.body?.history), departments });
    } catch {
      return res.status(503).json({
        message: "The assistant is not available right now. Please try again in a few minutes.",
        code: "AI_UNAVAILABLE",
        emergencyNotice: warning ? EMERGENCY_NOTICE : null,
        disclaimer: DISCLAIMER,
      });
    }

    const emergency = warning || result.urgency === "emergency";
    const doctors = result.department
      ? await collections.doctors
          .find({ status: "approved", department: result.department.slug }, { projection: PUBLIC_DOCTOR_PROJECTION })
          .sort({ isVerified: -1, averageRating: -1, reviewCount: -1 })
          .limit(3)
          .toArray()
      : [];

    res.json({
      reply: result.reply,
      urgency: emergency ? "emergency" : result.urgency,
      department: result.department ? { slug: result.department.slug, name: result.department.name } : null,
      doctors: doctors.map(toPublicDoctor),
      emergencyNotice: emergency ? EMERGENCY_NOTICE : null,
      disclaimer: DISCLAIMER,
    });
  },
);

export default router;
