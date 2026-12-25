import { Router } from "express";
import { db } from "../../db.js";

const router = Router();

router.get("/", async (req, res) => {
  await db.command({ ping: 1 });
  res.json({ status: "ok", database: db.databaseName, time: new Date() });
});

export default router;
