# EcoSense ML for BIN-01

## Windows quick start

Use Python 3.11 or 3.12. Extract the folder and open PowerShell next to main.py.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m uvicorn main:app --port 8000
```

Use the copy command only for a new folder. The old .env pointed to localhost. The new example points to the Render backend. Do not include /api/readings in BACKEND_URL. No MongoDB credentials are needed. Visit http://127.0.0.1:8000/docs or http://127.0.0.1:8000/health. For local Vite use VITE_ML_API_BASE_URL=/ml. Offline tests run with `.\.venv\Scripts\python.exe test_ml.py`.

## Render

Deploy the folder containing main.py as a Python web service. Use Python 3.11 or 3.12, build with `pip install -r requirements.txt`, start with `uvicorn main:app --host 0.0.0.0 --port $PORT --workers 1`. Set health path /health.

- BACKEND_URL=https://smartwastebinmanagebackend.onrender.com
- CORS_ORIGINS=https://YOUR-DASHBOARD.onrender.com,http://localhost:5173
- Replace the dashboard placeholder with your real frontend origin. Keep localhost if needed.
- Set the frontend VITE_ML_API_BASE_URL to the ML service HTTPS origin and rebuild the frontend if the value changed. The Vite /ml proxy only works in local dev. No ESP32 or Node backend changes.
- No real .env is bundled. Keep secrets out of Git. The manual training route is unauthenticated. Restrict access or rate-limit it before public use. CORS alone does not restrict non-browser clients.

## How to check

- GET /health returns both compartment states. Check each trained flag and detail. A healthy API may still be waiting for data.
- GET /model-info?type=dry and GET /model-info?type=wet show training status and learned horizons.
- GET /predict?type=dry and GET /predict?type=wet use the dashboard horizon. For example, GET /predict?type=wet&horizon_minutes=5.
- POST /train runs both sequentially. Add ?type=dry or ?type=wet to run one. Check success, partial and compartments even on HTTP 200.
- Auto-training starts when enabled, checks settings every 30 seconds and follows autoTrainIntervalMinutes. Failed or insufficient sides retry after about a minute. A failed retrain keeps the previous model if available. A restart retrains from backend data. System OFF pauses scheduling and prediction.

## Reading interpretation

Only typed BIN-01 readings are used. Each side reads up to 5000 latest records in pages of 500 and uses its own random forest and ETA cache. Historic single-bin records are ignored. Collect consecutive scans with varied levels. The first 80% must contain 20 usable pairs at one horizon and the final 20% at least five usable test pairs across eligible horizons. A five-minute pair needs a later measurement 5 to 6.25 minutes after a sample. PIR scans can be irregular. Try one scan per minute for an hour to start. Total row count alone does not guarantee a forecast.

MAE is pooled across evaluated horizons in percentage points. Intermediate custom horizons are approximate. Out-of-range requests return 422. Forecasts refer to reading_timestamp, not the current clock. A long idle period can make them stale. ETA is experimental and can be null. The configurable warning threshold is distinct from actual 100% full. The dashboard still triggers notifications from measured readings only.
