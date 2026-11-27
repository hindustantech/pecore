import mongoose from "mongoose";

export const APPLICATION_STATUSES = ["new", "reviewing", "shortlisted", "rejected", "hired"];

const applicationSchema = new mongoose.Schema(
  {
    applicationId: { type: String, required: true, unique: true },
    job: { type: mongoose.Schema.Types.ObjectId, ref: "Job", default: null }, // null = general application
    position: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    phone: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    about: { type: String, required: true, trim: true, minlength: 50, maxlength: 1000 },
    status: { type: String, enum: APPLICATION_STATUSES, default: "new" },
  },
  { timestamps: true }
);

// One application per email per position
applicationSchema.index({ email: 1, position: 1 }, { unique: true });

const Application = mongoose.model("Application", applicationSchema);

export default Application;