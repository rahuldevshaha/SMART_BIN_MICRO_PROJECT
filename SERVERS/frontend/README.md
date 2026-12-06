# EcoSense frontend

React/Vite dashboard for the updated offset-pagination backend and FastAPI ML service.

1. Copy `.env.example` to `.env.local`; set backend URL and ML URL. The dashboard uses the single bin BIN-01 in src/App.jsx; the ML server must use the same bin.
2. Run `npm ci` then `npm run dev` (port 5173).
3. For deployment set VITE_ML_API_BASE_URL to the deployed ML URL before `npm run build`; `/ml` is a local Vite dev proxy only. Configure backend and ML CORS for the frontend origin.

Dashboard polls readings every 3 seconds and forecasts every 15 seconds. Custom forecasts run automatically after entering a horizon. Settings are global; alerts are in-page only. No prediction or full-bin history is stored. Sensor readings remain available via page/limit. ML may reject horizons outside its learned range and may return null for full time. Forecast times are relative to the latest sensor reading, not necessarily wall-clock now.
