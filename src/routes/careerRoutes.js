import { Router } from "express";
import {
  getJobs,
  createApplication,
  getApplications,
  updateApplicationStatus,
} from "../controllers/careerController.js";

// import { protect, adminOnly } from "../middleware/auth.js"; // <- plug in your own auth

const router = Router();

// Public
router.get("/jobs", getJobs);
router.post("/applications", createApplication);

// Admin: add protect + adminOnly before going live. Anyone can read these until you do.
router.get("/applications", /* protect, adminOnly, */ getApplications);
router.patch("/applications/:id/status", /* protect, adminOnly, */ updateApplicationStatus);

export default router;