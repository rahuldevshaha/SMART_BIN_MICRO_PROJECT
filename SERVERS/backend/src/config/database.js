const dns =require("dns");
dns.setServers(['8.8.8.8','1.1.1.1']);


const mongoose = require('mongoose');
module.exports = async function connect() {
  if (!process.env.MONGODB_URI) return console.log('MONGODB_URI not set; temporary memory mode.');
  try { await mongoose.connect(process.env.MONGODB_URI,{serverSelectionTimeoutMS:4000}); console.log('MongoDB connected successfully.'); }
  catch(e) { console.log('MongoDB unavailable; temporary memory mode:',e.message); }
};
