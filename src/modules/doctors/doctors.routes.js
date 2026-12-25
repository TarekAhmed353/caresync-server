import { Router } from "express";
import doctorMeRouter from "./doctor-me.routes.js";

const router = Router();

router.use("/me", doctorMeRouter);

export default router;
