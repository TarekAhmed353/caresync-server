import { Router } from "express";
import { requireRole } from "../../middleware/auth-checks.js";
import adminDepartmentsRouter from "./admin-departments.routes.js";
import adminDoctorsRouter from "./admin-doctors.routes.js";
import adminReportsRouter from "./admin-reports.routes.js";
import adminTicketsRouter from "./admin-tickets.routes.js";
import adminUsersRouter from "./admin-users.routes.js";

const router = Router();

router.use(requireRole("admin"));
router.use("/users", adminUsersRouter);
router.use("/doctors", adminDoctorsRouter);
router.use("/departments", adminDepartmentsRouter);
router.use("/tickets", adminTicketsRouter);
router.use("/", adminReportsRouter);

export default router;
