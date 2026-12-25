import { Router } from "express";
import { requireRole } from "../../middleware/auth-checks.js";
import adminUsersRouter from "./admin-users.routes.js";

const router = Router();

router.use(requireRole("admin"));
router.use("/users", adminUsersRouter);

export default router;
