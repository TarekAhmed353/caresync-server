import cors from "cors";
import express from "express";
import { clientUrl } from "./src/config.js";
import { connectDB } from "./src/db.js";
import { createIndexes } from "./src/indexes.js";
import { ensureDefaultDepartments } from "./src/modules/departments/departments.service.js";
import { errorHandler, notFound } from "./src/middleware/error-handlers.js";
import healthRouter from "./src/modules/health/health.routes.js";
import adminRouter from "./src/modules/admin/admin.routes.js";
import departmentsRouter from "./src/modules/departments/departments.routes.js";
import doctorsRouter from "./src/modules/doctors/doctors.routes.js";
import meRouter from "./src/modules/me/me.routes.js";
import aiRouter from "./src/modules/ai/ai.routes.js";
import analyticsRouter from "./src/modules/analytics/analytics.routes.js";
import reviewsRouter from "./src/modules/reviews/reviews.routes.js";
import slotsRouter from "./src/modules/slots/slots.routes.js";
import appointmentsRouter from "./src/modules/appointments/appointments.routes.js";
import consultationRouter from "./src/modules/appointments/consultation.routes.js";
import clinicsRouter from "./src/modules/clinics/clinics.routes.js";
import savedDoctorsRouter from "./src/modules/saved-doctors/saved-doctors.routes.js";
import statsRouter from "./src/modules/stats/stats.routes.js";
import ticketsRouter from "./src/modules/tickets/tickets.routes.js";
import paymentsRouter, { stripeWebhook } from "./src/modules/payments/payments.routes.js";

const app = express();
const port = process.env.PORT || 8000;

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(
  cors({
    origin: clientUrl,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);
app.post("/api/payments/webhook", express.raw({ type: "application/json", limit: "1mb" }), stripeWebhook);
app.use(express.json({ limit: "100kb" }));

app.get("/", (req, res) => {
  res.json({ message: "CareSync server is running" });
});

app.use("/api/health", healthRouter);
app.use("/api/me", meRouter);
app.use("/api/departments", departmentsRouter);
app.use("/api/doctors", doctorsRouter);
app.use("/api/slots", slotsRouter);
app.use("/api/appointments", consultationRouter);
app.use("/api/appointments", appointmentsRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/reviews", reviewsRouter);
app.use("/api/analytics", analyticsRouter);
app.use("/api/ai", aiRouter);
app.use("/api/stats", statsRouter);
app.use("/api/clinics", clinicsRouter);
app.use("/api/tickets", ticketsRouter);
app.use("/api/saved-doctors", savedDoctorsRouter);
app.use("/api/admin", adminRouter);

app.use(notFound);
app.use(errorHandler);

if (!process.env.VERCEL) {
  try {
    const dbName = await connectDB();
    await createIndexes();
    await ensureDefaultDepartments();
    console.log(`Connected to MongoDB database "${dbName}"`);
  } catch (error) {
    console.error(`Could not connect to MongoDB: ${error.message}`);
    process.exit(1);
  }

  app.listen(port, (error) => {
    if (error) {
      console.error(`Could not start server on port ${port}: ${error.code}`);
      process.exit(1);
    }
    console.log(`CareSync server running on http://localhost:${port}`);
  });
}

export default app;
