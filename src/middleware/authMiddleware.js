import jwt from "jsonwebtoken";
import Admin from "../models/Admin.js";
import { config } from "../config/index.js";
import { logger } from "../config/logger.js";

const unauthorized = (res, message = "Please log in to continue.") =>
    res.status(401).json({ success: false, message });

/**
 * Protects admin-only routes.
 * Expects: Authorization: Bearer <jwt>
 * On success: req.admin = admin document, req.adminToken = raw token
 */
export const protectAdmin = async (req, res, next) => {
    try {
        const header = req.headers.authorization || "";
        const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
        if (!token) return unauthorized(res);

        let decoded;
        try {
            decoded = jwt.verify(token, config.jwtSecret || process.env.JWT_SECRET);
        } catch {
            return unauthorized(res, "Your session has expired. Please log in again.");
        }

        if (!decoded || decoded.role !== "admin" || !decoded._id) {
            return unauthorized(res, "Invalid session. Please log in again.");
        }

        const admin = await Admin.findById(decoded._id);
        if (!admin) return unauthorized(res, "Admin account no longer exists.");

        // Reject tokens that were invalidated by logout.
        const stillValid = admin.tokens.some((t) => t.token === token);
        if (!stillValid) {
            return unauthorized(res, "Your session has expired. Please log in again.");
        }

        req.admin = admin;
        req.adminToken = token;
        next();
    } catch (error) {
        logger.error("Admin authentication error:", error);
        unauthorized(res, "Authentication failed.");
    }
};

// Employee-facing middleware (unchanged behaviour, kept for other routes)
export const protect = async (req, res, next) => {
    try {
        const token = req.headers.authorization?.split(" ")[1];
        if (!token) {
            throw Object.assign(new Error("No token provided"), { statusCode: 401 });
        }

        const decoded = jwt.verify(token, config.jwtSecret);
        const Employee = (await import("../models/Employee.js")).default;
        const user = await Employee.findById(decoded.id).select("-password");

        if (!user) {
            throw Object.assign(new Error("Invalid token"), { statusCode: 401 });
        }

        req.user = user;
        next();
    } catch (error) {
        logger.error("Authentication error:", error);
        next(error);
    }
};
