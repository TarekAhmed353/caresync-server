import cors from "cors";
import express from "express";
import { clientUrl } from "./src/config.js";
import { connectDB } from "./src/db.js";
import { createIndexes } from "./src/indexes.js";
import { errorHandler, notFound } from "./src/middleware/error-handlers.js";
import healthRouter from "./src/modules/health/health.routes.js";

const app = express();
const port = process.env.PORT || 8000;

app.disable("x-powered-by");
app.use(
  cors({
    origin: clientUrl,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);
app.use(express.json({ limit: "100kb" }));

app.get("/", (req, res) => {
  res.json({ message: "CareSync server is running" });
});

app.use("/api/health", healthRouter);

app.use(notFound);
app.use(errorHandler);

if (!process.env.VERCEL) {
  try {
    const dbName = await connectDB();
    await createIndexes();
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
