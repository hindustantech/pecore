import Job from "../models/Job.js";
import Application, { APPLICATION_STATUSES } from "../models/Application.js";
import { logger } from "../config/logger.js";

// --- Job Controllers ---

export const getJobs = async (req, res) => {
  try {
    const jobs = await Job.find({ isActive: true }).sort("-createdAt");
    res.json({ success: true, data: jobs });
  } catch (error) {
    logger.error("Error fetching jobs:", error);
    res.status(500).json({ success: false, message: "Could not fetch jobs." });
  }
};

// Admin: includes inactive jobs.
export const getAllJobs = async (req, res) => {
  try {
    const jobs = await Job.find().sort("-createdAt");
    res.json({ success: true, data: jobs });
  } catch (error) {
    logger.error("Error fetching all jobs:", error);
    res.status(500).json({ success: false, message: "Could not fetch jobs." });
  }
};

export const createJob = async (req, res) => {
  try {
    const job = new Job(req.body);
    await job.save();
    res.status(201).json({ success: true, data: job });
  } catch (error) {
    logger.error("Error creating job:", error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateJob = async (req, res) => {
  try {
    const job = await Job.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    if (!job) return res.status(404).json({ success: false, message: "Job not found." });
    res.json({ success: true, data: job });
  } catch (error) {
    logger.error("Error updating job:", error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteJob = async (req, res) => {
  try {
    const job = await Job.findByIdAndDelete(req.params.id);
    if (!job) return res.status(404).json({ success: false, message: "Job not found." });
    // Cleanup: delete applications for this job? Or just keep them orphaned.
    res.json({ success: true, message: "Job deleted." });
  } catch (error) {
    logger.error("Error deleting job:", error);
    res.status(500).json({ success: false, message: "Could not delete job." });
  }
};

// --- Application Controllers ---

export const getApplications = async (req, res) => {
  try {
    const apps = await Application.find().populate("job", "title department").sort("-createdAt");
    res.json({ success: true, data: apps });
  } catch (error) {
    logger.error("Error fetching applications:", error);
    res.status(500).json({ success: false, message: "Could not fetch applications." });
  }
};

export const applyForJob = async (req, res) => {
  try {
    const { email, position, jobId } = req.body;
    if (!email || !position) {
      return res.status(400).json({ success: false, message: "Email and position are required." });
    }

    const existing = await Application.findOne({ email, position });
    if (existing) {
      return res.status(400).json({ success: false, message: "You have already applied for this position." });
    }

    const count = await Application.countDocuments();
    const applicationId = req.body.applicationId || `APP-${Date.now()}-${count + 1}`;

    const app = new Application({
      ...req.body,
      job: jobId || null,
      applicationId,
    });
    await app.save();
    res.status(201).json({ success: true, data: app });
  } catch (error) {
    logger.error("Error applying for job:", error);
    if (error?.code === 11000) {
      return res.status(400).json({ success: false, message: "You have already applied for this position." });
    }
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateApplicationStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!APPLICATION_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid status." });
    }
    const app = await Application.findByIdAndUpdate(req.params.id, { status }, { new: true });
    if (!app) return res.status(404).json({ success: false, message: "Application not found." });
    res.json({ success: true, data: app });
  } catch (error) {
    logger.error("Error updating application:", error);
    res.status(400).json({ success: false, message: error.message });
  }
};
