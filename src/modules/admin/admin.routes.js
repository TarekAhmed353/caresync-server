import { Router } from "express";
import { requireRole } from "../../middleware/auth-checks.js";
import adminDepartmentsRouter from "./admin-departments.routes.js";
import adminDoctorsRouter from "./admin-doctors.routes.js";
import adminUsersRouter from "./admin-users.routes.js";

const router = Router();

router.use(requireRole("admin"));
router.use("/users", adminUsersRouter);
router.use("/doctors", adminDoctorsRouter);
router.use("/departments", adminDepartmentsRouter);

export default router;
