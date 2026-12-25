import { Router } from "express";
import { collections } from "../../db.js";
import { badRequest, notFoundError } from "../../lib/http-error.js";
import { toObjectId } from "../../lib/ids.js";
import { getPagination } from "../../lib/pagination.js";

const router = Router();
const TICKET_STATUSES = ["open", "resolved"];

router.get("/", async (req, res) => {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 10 });
  const filter = TICKET_STATUSES.includes(req.query.status) ? { status: req.query.status } : {};
  const [tickets, total, open, resolved] = await Promise.all([
    collections.tickets.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).toArray(),
    collections.tickets.countDocuments(filter),
    collections.tickets.countDocuments({ status: "open" }),
    collections.tickets.countDocuments({ status: "resolved" }),
  ]);

  res.json({
    items: tickets.map(({ _id, ...ticket }) => ({
      id: _id.toString(),
      ticketNumber: _id.toString().slice(-8).toUpperCase(),
      ...ticket,
    })),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    counts: { open, resolved },
  });
});

router.patch("/:id", async (req, res) => {
  const { status } = req.body ?? {};
  if (!TICKET_STATUSES.includes(status)) throw badRequest("Choose open or resolved.");
  const _id = toObjectId(req.params.id);
  const result = _id
    ? await collections.tickets.updateOne({ _id }, { $set: { status, updatedAt: new Date() } })
    : null;
  if (!result?.matchedCount) throw notFoundError("Ticket not found");
  res.json({ message: status === "resolved" ? "Ticket marked as resolved." : "Ticket reopened." });
});

export default router;
