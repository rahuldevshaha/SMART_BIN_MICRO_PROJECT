const mongoose = require("mongoose");
const Reading = require("../models/Reading");
const types = ["dry", "wet"];

function parseScan(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { binId = "BIN-01", readings } = body;
  if (typeof binId !== "string" || !binId.trim() || binId.length > 100)
    return null;
  const legacy = readings === undefined;
  if (legacy ? "type" in body : "distanceCm" in body || "fillLevel" in body)
    return null;
  const items = legacy ? [body] : readings;
  if (!Array.isArray(items) || !items.length || items.length > 2) return null;
  const seen = new Set();
  const rows = [];
  for (const item of items) {
    if (!item || typeof item !== "object") return null;
    const { type, distanceCm, fillLevel } = item;
    if (!legacy && (!types.includes(type) || seen.has(type))) return null;
    if (
      !Number.isFinite(distanceCm) ||
      distanceCm < 0 ||
      !Number.isFinite(fillLevel) ||
      fillLevel < 0 ||
      fillLevel > 100
    )
      return null;
    seen.add(type);
    rows.push({
      binId: binId.trim(),
      distanceCm,
      fillLevel,
      ...(legacy ? {} : { type }),
    });
  }
  return { legacy, rows };
}

// Keep an incident ID until this compartment reports a value below 100.
function incident(row, previous, scanId) {
  if (row.fillLevel !== 100) return undefined;
  return previous?.fillLevel === 100 && previous.fullEventId
    ? previous.fullEventId
    : scanId;
}

async function saveScan({ legacy, rows }) {
  if (legacy) return Reading.create(rows[0]);
  const scanId = new mongoose.Types.ObjectId();
  return mongoose.connection.transaction(async (session) => {
    const createdAt = new Date();
    const docs = [];
    for (const row of rows) {
      const previous =
        row.fillLevel === 100
          ? await Reading.findOne({ binId: row.binId, type: row.type })
              .sort({ createdAt: -1, _id: -1 })
              .session(session)
              .lean()
          : null;
      docs.push({
        ...row,
        createdAt,
        scanId,
        fullEventId: incident(row, previous, scanId),
      });
    }
    return Reading.insertMany(docs, { session, ordered: true });
  });
}
module.exports = { parseScan, saveScan, incident, types };
