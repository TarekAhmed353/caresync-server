import { Router } from "express";
import { requireAuth } from "../../middleware/auth-checks.js";

const router = Router();

router.get("/", requireAuth, (req, res) => {
  const { _id, ...user } = req.user;
  res.json({ user });
});

export default router;
