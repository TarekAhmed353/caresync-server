export const clientUrl = (
  process.env.CLIENT_URL || "http://localhost:3000"
).replace(/\/$/, "");

export const isProduction = process.env.NODE_ENV === "production";
