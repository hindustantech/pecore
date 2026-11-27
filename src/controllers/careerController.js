import mongoose from "mongoose";
import Job from "../models/Job.js";
import Application, { APPLICATION_STATUSES } from "../models/Application.js";

/* ----------------------------- helpers ----------------------------- */
const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const normalizePhone = (v) => v.replace(/[^\d]/g, "").replace(/^91(?=\d{10}$)/, "");

const makeApplicationId = () =>
  `AASH-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

const DUPLICATE_MESSAGE = "You have already applied for this position with this email.";

// Use the client's ID if valid and free, otherwise generate a new one.
const resolveApplicationId = async (clientId) => {
  if (typeof clientId === "string" && /^AASH-\d{4}-\d{6}$/.test(clientId)) {
    if (!(await Application.exists({ applicationId: clientId }))) return clientId;
  }
  for (let i = 0; i < 5; i++) {
    const id = makeApplicationId();
    if (!(await Application.exists({ applicationId: id }))) return id;
  }
  throw new Error("Could not generate a unique application ID");
};

/* ----------------------------- controllers ----------------------------- */

// GET /api/careers/jobs  (public)
export const getJobs = async (req, res) => {
  try {
    const jobs = await Job.find({ isActive: true }).sort({ createdAt: -1 }).lean();
    res.json({ success: true, data: jobs });
  } catch (err) {
    console.error("getJobs:", err);
    res.status(500).json({ success: false, message: "Could not load jobs." });
  }
};

// POST /api/careers/applications  (public)
export const createApplication = async (req, res) => {
  try {
    const { applicationId, jobId, position, name, phone, email, about } = req.body ?? {};

    // ---- validate ----
    const errors = {};
    if (typeof name !== "string" || name.trim().length < 2) errors.name = "Enter your full name.";
    if (typeof phone !== "string" || normalizePhone(phone).length !== 10)
      errors.phone = "Enter a valid 10-digit phone number.";
    if (typeof email !== "string" || !emailOk(email.trim())) errors.email = "Enter a valid email address.";
    if (typeof about !== "string" || about.trim().length < 50 || about.trim().length > 1000)
      errors.about = "Write between 50 and 1000 characters about yourself.";
    if (typeof position !== "string" || !position.trim()) errors.position = "Position is required.";
    if (jobId && !mongoose.isValidObjectId(jobId)) errors.jobId = "Invalid job.";

    if (Object.keys(errors).length > 0) {
      return res
        .status(422)
        .json({ success: false, message: "Please fix the highlighted fields.", errors });
    }

    // ---- job (optional; general applications have no job) ----
    let job = null;
    if (jobId) {
      job = await Job.findOne({ _id: jobId, isActive: true });
      if (!job) return res.status(404).json({ success: false, message: "This position is no longer open." });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPosition = job ? job.title : position.trim();

    // ---- duplicate guard ----
    if (await Application.exists({ email: cleanEmail, position: cleanPosition })) {
      return res.status(409).json({ success: false, message: DUPLICATE_MESSAGE });
    }

    // ---- save ----
    const saved = await Application.create({
      applicationId: await resolveApplicationId(applicationId),
      job: job ? job._id : null,
      position: cleanPosition,
      name: name.trim(),
      phone: normalizePhone(phone),
      email: cleanEmail,
      about: about.trim(),
    });

    res.status(201).json({
      success: true,
      message: "Application submitted.",
      data: { applicationId: saved.applicationId },
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ success: false, message: DUPLICATE_MESSAGE });
    }
    console.error("createApplication:", err);
    res.status(500).json({ success: false, message: "Could not submit your application." });
  }
};

// GET /api/careers/applications  (ADMIN ONLY: protect with your auth middleware)
export const getApplications = async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);

    const filter = {};
    if (APPLICATION_STATUSES.includes(req.query.status)) filter.status = req.query.status;
    if (typeof req.query.position === "string") filter.position = req.query.position;

    const [items, total] = await Promise.all([
      Application.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Application.countDocuments(filter),
    ]);

    res.json({ success: true, data: items, meta: { page, limit, total } });
  } catch (err) {
    console.error("getApplications:", err);
    res.status(500).json({ success: false, message: "Could not load applications." });
  }
};

// PATCH /api/careers/applications/:id/status  (ADMIN ONLY)
export const updateApplicationStatus = async (req, res) => {
  try {
    const { status } = req.body ?? {};
    if (!APPLICATION_STATUSES.includes(status)) {
      return res.status(422).json({ success: false, message: "Invalid status." });
    }

    const updated = await Application.findOneAndUpdate(
      { applicationId: String(req.params.id) },
      { status },
      { new: true }
    );
    if (!updated) return res.status(404).json({ success: false, message: "Application not found." });

    res.json({ success: true, data: updated });
  } catch (err) {
    console.error("updateApplicationStatus:", err);
    res.status(500).json({ success: false, message: "Could not update status." });
  }
};