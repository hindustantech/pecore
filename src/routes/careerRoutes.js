import express from "express";
import {
  getJobs,
  getAllJobs,
  createJob,
  updateJob,
  deleteJob,
  getApplications,
  applyForJob,
  updateApplicationStatus,
} from "../controllers/careerController.js";
import { protectAdmin } from "../middleware/authMiddleware.js";

const router = express.Router();

/* ---------------------------- Public ---------------------------- */
router.get("/jobs", getJobs);
router.post("/apply", applyForJob);

/* ------------------------ Admin protected ----------------------- */
router.get("/admin/jobs", protectAdmin, getAllJobs);
router.get("/applications", protectAdmin, getApplications);
router.patch("/applications/:id/status", protectAdmin, updateApplicationStatus);
router.post("/jobs", protectAdmin, createJob);
router.put("/jobs/:id", protectAdmin, updateJob);
router.delete("/jobs/:id", protectAdmin, deleteJob);

export default router;
