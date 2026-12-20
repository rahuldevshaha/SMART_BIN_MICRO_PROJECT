const mongoose = require("mongoose");
const Setting = require("../models/Setting");
const Reading = require("../models/Reading");
const { parseScan, saveScan, types } = require("../services/readings");
const offline = (res) =>
  res.status(503).json({ success: false, message: "Database unavailable" });
exports.create = async (req, res) => {
  const scan = parseScan(req.body);
  if (!scan)
    return res
      .status(400)
      .json({
        success: false,
        message:
          "Provide a binId and one or two unique dry/wet readings with numeric distanceCm >= 0 and fillLevel 0-100.",
      });
  if (mongoose.connection.readyState !== 1) return offline(res);
  try {
    const settings = await Setting.findById("global").lean();
    if (settings?.systemEnabled === false)
      return res
        .status(200)
        .json({
          success: true,
          storage: "none",
          message: "System disabled. Reading ignored.",
        });
    const data = await saveScan(scan);
    return res.status(201).json({ success: true, storage: "mongodb", data });
  } catch (error) {
    console.error("Scan write failed", error.name, error.code);
    return res
      .status(500)
      .json({
        success: false,
        message: "Unable to save scan. Check database and transaction support.",
      });
  }
};

exports.list = async (req, res) => {
  try {
    const { binId, sort = "desc" } = req.query;
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 50);
    const offset = (page - 1) * limit;
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 500 ||
      !Number.isSafeInteger(offset) ||
      !["asc", "desc"].includes(sort) ||
      (binId !== undefined && (typeof binId !== "string" || !binId.trim())) ||
      req.query.cursor !== undefined
    ) {
      return res
        .status(400)
        .json({
          success: false,
          message:
            "Use page >= 1, limit 1-500, valid binId and sort asc/desc; cursor is no longer supported.",
        });
    }
    const direction = sort === "asc" ? 1 : -1;
    const filter = binId ? { binId } : {};
    const { type } = req.query;
    if (type !== undefined) {
      if (type === "legacy") filter.type = { $exists: false };
      else if (types.includes(type)) filter.type = type;
      else
        return res
          .status(400)
          .json({ success: false, message: "Unknown compartment" });
    }
    if (mongoose.connection.readyState !== 1) return offline(res);
    const [data, total] = await Promise.all([
      Reading.find(filter)
        .sort({ createdAt: direction, _id: direction })
        .skip(offset)
        .limit(limit)
        .lean(),
      Reading.countDocuments(filter),
    ]);
    const totalPages = Math.ceil(total / limit);
    return res.json({
      success: true,
      count: data.length,
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page < totalPages,
      },
    });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Unable to list readings" });
  }
};
