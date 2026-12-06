const mongoose = require('mongoose');
exports.get = (req,res) => res.json({success:true,server:'running',database:mongoose.connection.readyState===1?'connected':'not connected (temporary memory mode)'});
