const mongoose = require('mongoose');
const Setting = require('../models/Setting');
const defaults = {systemEnabled:true,alertThreshold:90,predictionHorizonMinutes:5,autoTrainIntervalMinutes:60};
const bounds = {alertThreshold:100,predictionHorizonMinutes:1440,autoTrainIntervalMinutes:10080};
exports.get = async (req,res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({success:false,message:'Database unavailable'});
    const data = await Setting.findById('global').lean();
    res.json({success:true,data:{...defaults,...data}});
  } catch(e) {res.status(500).json({success:false,message:e.message});}
};
exports.update = async (req,res) => {
  try {
    const body = req.body;
    if (!body || Array.isArray(body) || typeof body !== 'object' || !Object.keys(body).length || Object.entries(body).some(([k,v])=>k==='systemEnabled'?typeof v!=='boolean':(!Object.hasOwn(bounds,k)||!Number.isInteger(v)||v<1||v>bounds[k]))) return res.status(400).json({success:false,message:'Invalid settings.'});
    if (mongoose.connection.readyState !== 1) return res.status(503).json({success:false,message:'Database unavailable'});
    const data = await Setting.findByIdAndUpdate('global',{$set:body},{upsert:true,new:true,runValidators:true,setDefaultsOnInsert:true}).lean();
    res.json({success:true,data});
  } catch(e) {res.status(500).json({success:false,message:e.message});}
};
