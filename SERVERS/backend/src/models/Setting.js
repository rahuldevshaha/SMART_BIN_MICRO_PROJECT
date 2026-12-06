const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  _id: {type:String, default:'global'},
  systemEnabled: {type:Boolean,default:true},
  alertThreshold: {type:Number, min:1,max:100,default:90},
  predictionHorizonMinutes: {type:Number,min:1,max:1440,default:5},
  autoTrainIntervalMinutes: {type:Number,min:1,max:10080,default:60}
},{versionKey:false});
module.exports = mongoose.model('Setting',schema);
