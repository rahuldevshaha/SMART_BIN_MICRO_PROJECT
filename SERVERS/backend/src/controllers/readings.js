const mongoose = require('mongoose');
const Setting = require('../models/Setting');
const Reading = require('../models/Reading');
const memoryReadings = [];
let lastEnabled = null;
const isMongoConnected = () => mongoose.connection.readyState === 1;
exports.create = async (req, res) => {
  try {
    const { binId = 'BIN-01', distanceCm, fillLevel } = req.body;

    if (typeof distanceCm !== 'number' || typeof fillLevel !== 'number') {
      return res.status(400).json({
        success: false,
        message: 'distanceCm and fillLevel must be numbers.'
      });
    }

    if (distanceCm < 0 || fillLevel < 0 || fillLevel > 100) {
      return res.status(400).json({
        success: false,
        message: 'distanceCm must be >= 0 and fillLevel must be between 0 and 100.'
      });
    }

    if (isMongoConnected()) {
      const settings = await Setting.findById('global').lean();
      lastEnabled = settings?.systemEnabled !== false;
    }
    if (lastEnabled === false) return res.status(200).json({success:true,storage:'none',message:'System disabled; reading ignored.'});
    if (lastEnabled === null) return res.status(503).json({success:false,message:'System status unavailable.'});
    const payload = { binId, distanceCm, fillLevel, createdAt: new Date() };

    if (isMongoConnected()) {
      const saved = await Reading.create(payload);
      return res.status(201).json({ success: true, storage: 'mongodb', data: saved });
    }

    payload._id = new mongoose.Types.ObjectId();
    memoryReadings.unshift(payload);
    if (memoryReadings.length > 500) memoryReadings.pop();

    return res.status(201).json({
      success: true,
      storage: 'memory',
      message: 'MongoDB is not connected; reading stored temporarily in memory.',
      data: payload
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.list = async (req, res) => {
  try {
    const { binId, sort = 'desc' } = req.query;
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 50);
    const offset = (page - 1) * limit;
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 500 || !Number.isSafeInteger(offset) || !['asc','desc'].includes(sort) || (binId !== undefined && (typeof binId !== 'string' || !binId.trim())) || req.query.cursor !== undefined) {
      return res.status(400).json({success:false,message:'Use page >= 1, limit 1-500, valid binId and sort asc/desc; cursor is no longer supported.'});
    }
    const direction = sort === 'asc' ? 1 : -1;
    const filter = binId ? {binId} : {};
    let data, total;
    if (isMongoConnected()) {
      [data, total] = await Promise.all([
        Reading.find(filter).sort({createdAt:direction,_id:direction}).skip(offset).limit(limit).lean(),
        Reading.countDocuments(filter)
      ]);
    } else {
      const rows = memoryReadings.filter(r => !binId || r.binId === binId).sort((a,b)=>direction*((+a.createdAt-+b.createdAt)||String(a._id).localeCompare(String(b._id))));
      total = rows.length;
      data = rows.slice(offset, offset + limit);
    }
    const totalPages = Math.ceil(total / limit);
    return res.json({success:true,count:data.length,data,pagination:{page,limit,total,totalPages,hasMore:page < totalPages}});
  } catch(error) { return res.status(500).json({success:false,message:error.message}); }
};
