import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import Admin from "../models/Admin.js";
import { sendWhatsAppOtp, verifyWhatsAppOtp } from "../config/Whatapp.js";
import { logger } from "../config/logger.js";

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_RESEND_MS = 30 * 1000; // 30 seconds
const OTP_MAX_ATTEMPTS = 5;

const isProd = () => (process.env.NODE_ENV || "development") === "production";

const generateOtp = () => String(crypto.randomInt(1000, 10000));

const signAdminToken = (admin) =>
  jwt.sign({ _id: admin._id.toString(), role: "admin" }, process.env.JWT_SECRET, {
    expiresIn: "8h",
  });

const publicAdmin = (admin) => ({
  _id: admin._id,
  name: admin.name,
  phoneNumber: admin.phoneNumber,
  email: admin.email || null,
});

/* ------------------------------------------------------------------ */
/* Registration                                                        */
/* ------------------------------------------------------------------ */

// GET /api/adminRout/setup-status
// Tells the login screen whether the very first admin still needs creating.
export const setupStatus = async (req, res) => {
  try {
    const count = await Admin.estimatedDocumentCount();
    res.json({ success: true, data: { needsSetup: count === 0 } });
  } catch (error) {
    logger.error("setupStatus error:", error);
    res.status(500).json({ success: false, message: "Could not check setup status." });
  }
};

// POST /api/adminRout/register
// Public only for the very first admin (bootstrap). Afterwards requires an
// authenticated admin token (enforced in the route).
export const registerAdmin = async (req, res) => {
  try {
    const { name, phoneNumber, email, password } = req.body ?? {};

    if (!name || !phoneNumber || !password) {
      return res.status(400).json({ success: false, message: "Name, phone number and password are required." });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ success: false, message: "Password must be at least 6 characters." });
    }

    const existing = await Admin.findOne({ phoneNumber: String(phoneNumber).trim() });
    if (existing) {
      return res.status(409).json({ success: false, message: "An admin with this phone number already exists." });
    }

    const admin = new Admin({
      name: String(name).trim(),
      phoneNumber: String(phoneNumber).trim(),
      email: email ? String(email).trim().toLowerCase() : undefined,
      password,
    });
    await admin.save();

    res.status(201).json({
      success: true,
      message: "Admin registered successfully. Log in with OTP.",
      data: publicAdmin(admin),
    });
  } catch (error) {
    logger.error("registerAdmin error:", error);
    if (error?.code === 11000) {
      return res.status(409).json({ success: false, message: "Phone number or email already in use." });
    }
    res.status(500).json({ success: false, message: "Could not register admin." });
  }
};

/* ------------------------------------------------------------------ */
/* Step 1 — send OTP                                                   */
/* ------------------------------------------------------------------ */

// POST /api/adminRout/send-otp  { phoneNumber, password }
export const sendOtp = async (req, res) => {
  try {
    const { phoneNumber, password } = req.body ?? {};

    if (!phoneNumber || !password) {
      return res.status(400).json({ success: false, message: "Phone number and password are required." });
    }

    const admin = await Admin.findOne({ phoneNumber: String(phoneNumber).trim() });
    // Do not reveal whether the account exists.
    if (!admin) {
      return res.status(401).json({ success: false, message: "Invalid phone number or password." });
    }

    const passwordOk = await bcrypt.compare(String(password), admin.password);
    if (!passwordOk) {
      return res.status(401).json({ success: false, message: "Invalid phone number or password." });
    }

    // Throttle resends.
    if (admin.otp?.lastSentAt && Date.now() - new Date(admin.otp.lastSentAt).getTime() < OTP_RESEND_MS) {
      const wait = Math.ceil(
        (OTP_RESEND_MS - (Date.now() - new Date(admin.otp.lastSentAt).getTime())) / 1000
      );
      return res.status(429).json({
        success: false,
        message: `Please wait ${wait}s before requesting another OTP.`,
      });
    }

    const otp = generateOtp();
    admin.otp = {
      code: await bcrypt.hash(otp, 8),
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
      attempts: 0,
      lastSentAt: new Date(),
    };
    await admin.save();

    // Send OTP via WhatsApp only.
    let deliveryOk = false;
    let uid = null;
    try {
      const otpResponse = await sendWhatsAppOtp(admin.phoneNumber, otp);
      deliveryOk = Boolean(otpResponse?.success);
      uid = otpResponse?.uid || null;
      if (!deliveryOk) {
        logger.error("WhatsApp OTP delivery failed:", otpResponse?.error);
      }
    } catch (err) {
      logger.error("WhatsApp OTP delivery error:", err?.message);
    }

    // Never leave a valid OTP behind when delivery failed.
    if (!deliveryOk) {
      admin.otp = { code: null, expiresAt: null, attempts: 0, lastSentAt: null };
      await admin.save();
      return res.status(502).json({ success: false, message: "Could not send OTP. Please try again." });
    }

    logger.info(`OTP sent to ${admin.phoneNumber}`);

    res.status(200).json({
      success: true,
      message: "OTP sent successfully.",
      data: {
        phoneNumber: admin.phoneNumber,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
        uid,
      },
    });
  } catch (error) {
    logger.error("sendOtp error:", error);
    res.status(500).json({ success: false, message: "Could not send OTP." });
  }
};

/* ------------------------------------------------------------------ */
/* Step 2 — verify OTP and issue token                                 */
/* ------------------------------------------------------------------ */

// POST /api/adminRout/verify-otp  { phoneNumber, otp, uid? }
export const verifyOtp = async (req, res) => {
  try {
    const { phoneNumber, otp, uid } = req.body ?? {};

    if (!phoneNumber || !otp) {
      return res.status(400).json({ success: false, message: "Phone number and OTP are required." });
    }

    const admin = await Admin.findOne({ phoneNumber: String(phoneNumber).trim() });
    if (!admin) {
      return res.status(401).json({ success: false, message: "Invalid or expired OTP." });
    }

    const record = admin.otp || {};
    if (!record.code || !record.expiresAt) {
      return res.status(400).json({ success: false, message: "No OTP requested. Please request a new one." });
    }
    if (new Date(record.expiresAt).getTime() < Date.now()) {
      admin.otp = { code: null, expiresAt: null, attempts: 0, lastSentAt: null };
      await admin.save();
      return res.status(400).json({ success: false, message: "OTP has expired. Please request a new one." });
    }
    if ((record.attempts || 0) >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({ success: false, message: "Too many incorrect attempts. Request a new OTP." });
    }

    const matches = await bcrypt.compare(String(otp), record.code);
    if (!matches) {
      admin.otp.attempts = (record.attempts || 0) + 1;
      await admin.save();
      return res.status(400).json({ success: false, message: "Incorrect OTP. Please try again." });
    }

    // Optional provider-side confirmation (non-blocking).
    if (uid) {
      try {
        const provider = await verifyWhatsAppOtp(uid, otp);
        if (!provider?.success) logger.warn("Provider OTP verification failed; local verification passed.");
      } catch (err) {
        logger.warn("Provider OTP verification error:", err?.message);
      }
    }

    // OTP is single-use.
    admin.otp = { code: null, expiresAt: null, attempts: 0, lastSentAt: null };

    const token = signAdminToken(admin);
    admin.tokens = [...admin.tokens.filter((t) => t.token !== token), { token }];
    // Keep at most the 10 most recent sessions.
    if (admin.tokens.length > 10) admin.tokens = admin.tokens.slice(-10);
    await admin.save();

    res.status(200).json({
      success: true,
      message: "Login successful.",
      data: { token, admin: publicAdmin(admin), expiresIn: "8h" },
    });
  } catch (error) {
    logger.error("verifyOtp error:", error);
    res.status(500).json({ success: false, message: "Could not verify OTP." });
  }
};

/* ------------------------------------------------------------------ */
/* Password reset via OTP                                              */
/* ------------------------------------------------------------------ */

// POST /api/adminRout/forgot-password  { phoneNumber }
export const forgotPassword = async (req, res) => {
  try {
    const { phoneNumber } = req.body ?? {};
    if (!phoneNumber) {
      return res.status(400).json({ success: false, message: "Phone number is required." });
    }

    const generic = { success: true, message: "If that number is registered, an OTP has been sent." };
    const admin = await Admin.findOne({ phoneNumber: String(phoneNumber).trim() });
    if (!admin) return res.status(200).json(generic);

    if (admin.otp?.lastSentAt && Date.now() - new Date(admin.otp.lastSentAt).getTime() < OTP_RESEND_MS) {
      const wait = Math.ceil(
        (OTP_RESEND_MS - (Date.now() - new Date(admin.otp.lastSentAt).getTime())) / 1000
      );
      return res.status(429).json({ success: false, message: `Please wait ${wait}s before requesting another OTP.` });
    }

    const otp = generateOtp();
    admin.otp = {
      code: await bcrypt.hash(otp, 8),
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
      attempts: 0,
      lastSentAt: new Date(),
    };
    await admin.save();

    let deliveryOk = false;
    try {
      const otpResponse = await sendWhatsAppOtp(admin.phoneNumber, otp);
      deliveryOk = Boolean(otpResponse?.success);
      if (!deliveryOk) logger.error("WhatsApp reset OTP failed:", otpResponse?.error);
    } catch (err) {
      logger.error("WhatsApp reset OTP error:", err?.message);
    }

    if (!deliveryOk && isProd()) {
      admin.otp = { code: null, expiresAt: null, attempts: 0, lastSentAt: null };
      await admin.save();
      return res.status(502).json({ success: false, message: "Could not send OTP. Please try again." });
    }

    if (!deliveryOk) logger.warn(`[DEV] Password reset OTP for ${admin.phoneNumber} is ${otp}`);

    res.status(200).json({
      ...generic,
      data: {
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
        ...(isProd() || deliveryOk ? {} : { devOtp: null }),
      },
    });
  } catch (error) {
    logger.error("forgotPassword error:", error);
    res.status(500).json({ success: false, message: "Could not start password reset." });
  }
};

// POST /api/adminRout/reset-password  { phoneNumber, otp, newPassword }
export const resetPassword = async (req, res) => {
  try {
    const { phoneNumber, otp, newPassword } = req.body ?? {};
    if (!phoneNumber || !otp || !newPassword) {
      return res.status(400).json({ success: false, message: "Phone number, OTP and new password are required." });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ success: false, message: "Password must be at least 6 characters." });
    }

    const admin = await Admin.findOne({ phoneNumber: String(phoneNumber).trim() });
    if (!admin) {
      return res.status(400).json({ success: false, message: "Invalid or expired OTP." });
    }

    const record = admin.otp || {};
    if (!record.code || !record.expiresAt) {
      return res.status(400).json({ success: false, message: "No OTP requested. Please request a new one." });
    }
    if (new Date(record.expiresAt).getTime() < Date.now()) {
      admin.otp = { code: null, expiresAt: null, attempts: 0, lastSentAt: null };
      await admin.save();
      return res.status(400).json({ success: false, message: "OTP has expired. Please request a new one." });
    }
    if ((record.attempts || 0) >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({ success: false, message: "Too many incorrect attempts. Request a new OTP." });
    }

    const matches = await bcrypt.compare(String(otp), record.code);
    if (!matches) {
      admin.otp.attempts = (record.attempts || 0) + 1;
      await admin.save();
      return res.status(400).json({ success: false, message: "Incorrect OTP. Please try again." });
    }

    admin.password = String(newPassword); // hashed by the pre-save hook
    admin.otp = { code: null, expiresAt: null, attempts: 0, lastSentAt: null };
    admin.tokens = []; // invalidate every existing session
    await admin.save();

    res.json({ success: true, message: "Password updated. Please log in with your new password." });
  } catch (error) {
    logger.error("resetPassword error:", error);
    res.status(500).json({ success: false, message: "Could not reset password." });
  }
};

/* ------------------------------------------------------------------ */
/* Session                                                             */
/* ------------------------------------------------------------------ */

// GET /api/adminRout/me  (protectAdmin)
export const me = async (req, res) => {
  res.json({ success: true, data: { admin: publicAdmin(req.admin) } });
};

// POST /api/adminRout/logout  (protectAdmin)
export const logout = async (req, res) => {
  try {
    req.admin.tokens = req.admin.tokens.filter((t) => t.token !== req.adminToken);
    await req.admin.save();
    res.json({ success: true, message: "Logged out." });
  } catch (error) {
    logger.error("logout error:", error);
    res.status(500).json({ success: false, message: "Could not log out." });
  }
};
