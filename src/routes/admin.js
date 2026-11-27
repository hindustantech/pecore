import express from "express";
import Admin from "../models/Admin.js";
import { registerAdmin, sendOtp, verifyOtp, me, logout, setupStatus, forgotPassword, resetPassword } from "../controllers/admin.js";
import { protectAdmin } from "../middleware/authMiddleware.js";

const router = express.Router();

/* ------------------------------------------------------------------ */
/* Lightweight in-memory rate limiting for OTP endpoints               */
/* ------------------------------------------------------------------ */
const buckets = new Map(); // key -> { count, resetAt }
const WINDOW_MS = 15 * 60 * 1000;

const limiter = (max) => (req, res, next) => {
  const key = `${req.ip}:${req.path}`;
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || now > entry.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return next();
  }
  if (entry.count >= max) {
    return res.status(429).json({
      success: false,
      message: "Too many attempts. Please try again in a few minutes.",
    });
  }
  entry.count += 1;
  next();
};

// Registration is public only until the first admin exists (bootstrap),
// afterwards a valid admin token is required.
const registerGuard = async (req, res, next) => {
  const count = await Admin.estimatedDocumentCount();
  if (count === 0) return next();
  return protectAdmin(req, res, next);
};

/* ------------------------------------------------------------------ */
/* Routes                                                              */
/* ------------------------------------------------------------------ */

router.get("/setup-status", setupStatus);
router.post("/register", registerGuard, registerAdmin);
router.post("/send-otp", limiter(10), sendOtp);
router.post("/verify-otp", limiter(20), verifyOtp);
router.post("/forgot-password", limiter(10), forgotPassword);
router.post("/reset-password", limiter(20), resetPassword);

// Protected session endpoints
router.get("/me", protectAdmin, me);
router.post("/logout", protectAdmin, logout);

export default router;
