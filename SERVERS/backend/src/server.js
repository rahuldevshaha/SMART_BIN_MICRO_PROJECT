require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connect = require('./config/database');
const app = express();

const PORT= process.env.PORT||5000;
app.use(cors());
app.use(express.json());
app.get('/',(req,res)=>res.status(200).json({success:true,message:'smart waste bin backend server'}));
app.get('/health',require('./controllers/health').get);
app.use('/api/readings',require('./routes/readings'));
app.use('/api/settings',require('./routes/settings'));
app.use((req,res)=>res.status(404).json({success:false,message:'Not found'}));
connect().then(()=>app.listen(PORT,()=>console.log(`Backend Running On ${PORT}`)));
