import { Router } from "express";
import { collections } from "../../db.js";
import { badRequest } from "../../lib/http-error.js";
import { rateLimit } from "../../lib/rate-limit.js";
import { checkLength, cleanMultiline, cleanText } from "../../lib/validate.js";

const router = Router();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const ticketLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  message: "You have sent several messages. Please wait a few minutes and try again.",
});

router.post("/", ticketLimit, async (req, res) => {
  const name = cleanText(req.body?.name);
  const email = cleanText(req.body?.email).toLowerCase();
  const subject = cleanText(req.body?.subject);
  const message = cleanMultiline(req.body?.message);

  const errors = {};
  checkLength(errors, "name", name, "Name", 2, 80);
  checkLength(errors, "subject", subject, "Subject", 3, 120);
  checkLength(errors, "message", message, "Message", 10, 2000);
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) errors.email = "Enter a valid email address.";
  if (Object.keys(errors).length > 0) throw badRequest("Please fix the highlighted fields.", errors);

  const now = new Date();
  const { insertedId } = await collections.tickets.insertOne({
    name,
    email,
    subject,
    message,
    status: "open",
    createdAt: now,
    updatedAt: now,
  });

  res.status(201).json({
    ticketNumber: insertedId.toString().slice(-8).toUpperCase(),
    message: "Your support ticket is submitted.",
  });
});

export default router;
