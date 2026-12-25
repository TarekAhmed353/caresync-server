export function cleanText(value) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

export function cleanMultiline(value) {
  return typeof value === "string" ? value.trim().replace(/\n{3,}/g, "\n\n") : "";
}

export function checkLength(errors, key, value, label, min, max) {
  if (value.length < min) {
    errors[key] = min <= 1 ? `${label} is required.` : `${label} must be at least ${min} characters.`;
  } else if (value.length > max) {
    errors[key] = `${label} must be ${max} characters or less.`;
  }
}

export function isHttpsUrl(value) {
  if (typeof value !== "string" || value.length > 500) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export function toInt(value) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) ? number : null;
}
