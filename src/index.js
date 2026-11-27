
import express from "express";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB } from "./config/db.js";
import { errorHandler } from "./middleware/errorMiddleware.js";
import { logger } from "./config/logger.js";
import authRoutes from "./routes/authRoutes.js";
import attendanceRoutes from "./routes/attendanceRoutes.js";
import darsboardroute from './routes/dashboardRoute.js';
import adminRout from './routes/admin.js'
import companyLeadRoutes from "./routes/companyLeadRoutes.js";
import enqueryRoutes from "./routes/Enquery.js";
import careerRoutes from "./routes/careerRoutes.js";
dotenv.config();
const app = express();
const PORT = process.env.PORT || 3000;
app.set("trust proxy", 1);

app.use(helmet());
app.use(cors());
app.use(morgan("combined", { stream: { write: (message) => logger.info(message.trim()) } }));

// ✅ Allow larger image uploads (up to 10 MB)
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ limit: "10mb", extended: true }));

const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
});
app.use(limiter);



app.get("/", (req, res) => {
    res.send("Precore Running Smoothly!");
});

app.use("/api/auth", authRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/dashboard", darsboardroute);
app.use("/api/adminRout", adminRout);
app.use("/api/v1/company-leads", companyLeadRoutes);
app.use("/api/v1/enqueries", enqueryRoutes);
app.use("/api/careers", careerRoutes);

app.use(errorHandler);

const startServer = async () => {
    try {
        await connectDB();
        app.listen(PORT, () => {
            logger.info(`Server is running on port ${PORT} in ${process.env.NODE_ENV} mode`);
        });
    } catch (error) {
        logger.error("Failed to start server:", error);
        process.exit(1);
    }
};

startServer();
