const mongoose = require("mongoose");

const readingSchema = new mongoose.Schema(
  {
    binId: { type: String, required: true, trim: true },
    type: { type: String, enum: ["dry", "wet"] },
    scanId: mongoose.Schema.Types.ObjectId,
    fullEventId: mongoose.Schema.Types.ObjectId,
    distanceCm: { type: Number, required: true, min: 0 },
    fillLevel: { type: Number, required: true, min: 0, max: 100 },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

readingSchema.index({ createdAt: -1, _id: -1 });
readingSchema.index({ binId: 1, createdAt: -1, _id: -1 });
readingSchema.index({ binId: 1, type: 1, createdAt: -1, _id: -1 });
module.exports = mongoose.model("Reading", readingSchema);
