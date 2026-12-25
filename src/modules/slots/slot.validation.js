import { MAX_FEE, MIN_FEE } from "../../constants.js";
import { toInt } from "../../lib/validate.js";

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const MAX_DAYS_AHEAD = 90;
export const MODES = ["in-person", "online"];

function parseDhaka(date, time) {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!dateMatch || !timeMatch) return null;
  const [, year, month, day] = dateMatch.map(Number);
  const [, hour, minute] = timeMatch.map(Number);
  const utc = Date.UTC(year, month - 1, day, hour, minute) - DHAKA_OFFSET_MS;
  const check = new Date(utc + DHAKA_OFFSET_MS);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== month - 1) return null;
  return new Date(utc);
}

export function validateSlot(body = {}) {
  const errors = {};
  const date = typeof body.date === "string" ? body.date.trim() : "";
  const startTime = typeof body.startTime === "string" ? body.startTime.trim() : "";
  const endTime = typeof body.endTime === "string" ? body.endTime.trim() : "";

  const start = parseDhaka(date, startTime);
  const end = parseDhaka(date, endTime);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (!start && /^\d{2}:\d{2}$/.test(startTime))) {
    errors.date = "Please choose a valid date.";
  }
  if (!start && !errors.date) errors.startTime = "Please choose a start time.";
  if (!end && !errors.date) errors.endTime = "Please choose an end time.";

  if (start && end) {
    const minutes = (end - start) / 60000;
    if (minutes <= 0) {
      errors.endTime = "End time must be after the start time.";
    } else if (minutes < 10) {
      errors.endTime = "A slot must be at least 10 minutes long.";
    } else if (minutes > 240) {
      errors.endTime = "A slot can be at most 4 hours long.";
    }

    if (start.getTime() <= Date.now()) {
      errors.startTime = "This time has already passed. Choose a future time.";
    } else if (start.getTime() > Date.now() + MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000) {
      errors.date = `Slots can be added up to ${MAX_DAYS_AHEAD} days ahead.`;
    }
  }

  const fee = toInt(body.fee);
  if (fee === null || fee < MIN_FEE || fee > MAX_FEE) {
    errors.fee = `Fee must be a whole number from ${MIN_FEE} to ${MAX_FEE} BDT.`;
  }

  const mode = MODES.includes(body.mode) ? body.mode : null;
  if (!mode) errors.mode = "Choose in-person or online.";

  return { errors, value: { start, end, fee, mode } };
}
