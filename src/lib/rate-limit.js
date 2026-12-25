export function rateLimit({ windowMs, max, message }) {
  const hits = new Map();

  return (req, res, next) => {
    const now = Date.now();
    const recent = (hits.get(req.user.id) ?? []).filter((time) => time > now - windowMs);

    if (recent.length >= max) {
      res.set("Retry-After", String(Math.ceil((recent[0] + windowMs - now) / 1000)));
      return res.status(429).json({ message, code: "RATE_LIMITED" });
    }

    recent.push(now);
    hits.set(req.user.id, recent);

    if (hits.size > 1000) {
      for (const [key, times] of hits) {
        if (times.at(-1) <= now - windowMs) hits.delete(key);
      }
    }

    next();
  };
}
