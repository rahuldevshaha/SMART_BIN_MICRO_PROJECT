# Smart Waste Bin ML API (Automatic Training)

FastAPI ML service that reads sensor records from MongoDB Atlas, trains a Random Forest model, and predicts bin fill level after the configured horizon.

## Local run

```powershell
cd F:\smart-waste-bin-ml
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload
```

Keep your real `.env` file in this folder. Do not commit it. Copy `.env.example` to `.env` and set your MongoDB connection string if needed.

## Environment variables

- `MONGODB_URI`, `MONGODB_DB`, `MONGODB_COLLECTION`, `BIN_ID`
- `HORIZON_MINUTES=5`: how far ahead the model predicts
- `AUTO_TRAIN_INTERVAL_MINUTES=60`: automatically retrain every 60 minutes (change to e.g. 30 or 120)
- `AUTO_TRAIN_ON_STARTUP=true`: train once after the service starts, then retrain on the interval

The automatic training runs in a background task and does not block API requests. Training uses one CPU worker to reduce resource pressure. `POST /train` remains available for manual training. `GET /predict` returns the latest forecast; the dashboard can poll it periodically.

## API

- `GET /health`
- `POST /train` (manual training)
- `GET /predict`
- `GET /model-info`

## Important

The model is experimental. The current dataset has abrupt changes and limited history, so a high MAE means forecasts are not reliable enough for operational decisions. Collect realistic readings over a longer period and report the measured MAE honestly.
