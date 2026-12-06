# Updated ML server
Python 3.11 recommended. Install `pip install -r requirements.txt`, copy `.env.example` to `.env`, set backend URL and deployed frontend origin, then `uvicorn main:app --host 0.0.0.0 --port 8000`. Render start: `uvicorn main:app --host 0.0.0.0 --port $PORT` (one worker). Deploy updated backend first.

GET /health, GET /model-info, POST /train, GET /predict, GET /predict?horizon_minutes=20. Settings fetched from backend; scheduler checks every 30 seconds. Training uses latest up to 5000 readings, offset pages, chronological split with target leakage excluded. Model is in memory and retrains on restart. Forecast is relative to latest reading timestamp, not necessarily wall clock. Custom horizons limited to learned range; full estimate is first forecast minute reaching 99.5% proxy, with recent growth-rate extrapolation as fallback. Already near-full returns zero minutes. Fallback uses up to 30 minutes of the latest 50 readings, excludes readings before a substantial drop, requires at least six readings spanning 15 seconds, positive growth and R-squared >= 0.5, and caps extrapolation at 24 hours. Flat, declining, noisy or insufficient trends may return null. ETA is experimental and not validated by fill-level MAE. No prediction history or MongoDB credentials. MAE pooled across horizons; not a guarantee. Offset pages can shift during concurrent inserts; timestamps deduplicated but omissions possible. Public manual training endpoint should be protected before public production use.

Single-bin configuration: `BIN-01` is fixed in config/settings.py to match the frontend. No BIN_ID environment variable is required.

## MVC-style structure
`routes/` defines endpoints, `controllers/` handles requests, `models/` contains feature engineering, `services/` handles backend access, training, prediction and scheduling, and `config/` holds configuration. FastAPI returns JSON rather than HTML views. Existing API and startup command are unchanged.

## ETA fallback v2
If neither threshold crossing nor recent observed growth provides an ETA, extrapolate positive model forecast growth (5 minutes when supported, otherwise requested horizon). Cap ETA at 1440 minutes; nonpositive growth returns null. `eta_method` identifies the method. This is an unvalidated linear estimate, not a guaranteed full time.

## ETA v3
Historical fallback uses median positive net filling rates from at least three contiguous 10-minute windows in training data. It is conditional on filling resuming, not a guaranteed ETA. Last valid ETA is held for up to five minutes in memory, never extended by cache hits; invalidated by substantial fill changes or expiry. Frontend v3 labels cached and historical estimates. All extrapolations capped at 24 hours.

## ETA v4
Absolute ETA timestamps use an exponential moving average (25% new estimate, 75% previous estimate). Repeated requests for the same reading do not reapply smoothing. A fill change of at least 10 percentage points, already-full status, or an expired target resets smoothing. Current fill and alert are not smoothed. ETA remains experimental; existing fallback and cache labels are unchanged. Smoothing is in memory and resets on restart.

V5: Historical ETA includes observed idle time, excludes gaps over five minutes and drops of ten percentage points, and requires sufficient growth evidence. Existing 24-hour ETA limit and EMA remain. Restart to retrain.
