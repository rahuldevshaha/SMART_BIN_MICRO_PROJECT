const mongoose = require("mongoose");
module.exports = async function connect() {
  if (!process.env.MONGODB_URI) return console.error("MONGODB_URI missing");
  try {
    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000,
    });
    console.log("MongoDB connected");
  } catch (e) {
    console.error("MongoDB unavailable", e.name);
    setTimeout(connect, 15000);
  }
};
