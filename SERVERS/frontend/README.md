# EcoSense dashboard

Run npm ci then npm run dev. For a local backend set VITE_API_BASE_URL=http://localhost:5000 in .env.local. For Render set VITE_API_BASE_URL=https://smartwastebinmanagebackend.onrender.com without /api/readings. Rebuild after changing it. Use npm ci && npm run build and publish dist. Deploy the backend first.

The two cards show the latest valid measurement and its time. Click either card to change the chart and prediction target. The history filter is independent. The chart uses 50 recent readings per side. All history pages are accessible.

At 100%, a red banner appears for each full compartment. Click Enable browser alerts and allow permission on HTTPS or localhost to get desktop notifications while the dashboard is running. The dashboard polls every 3 seconds when online. Browser alerts are remembered per browser and compartment. A new alert becomes possible once that compartment drops below 100% and fills again. Offline or paused monitoring shows last known readings. No email, SMS or closed-browser push service is included.

The ML service must accept type=dry or type=wet on /predict and /model-info and return the same type. Set VITE_ML_API_BASE_URL to the ML origin when available. The /ml proxy goes to port 8000 in Vite development only. Old responses without type are ignored to avoid showing incorrect predictions.
