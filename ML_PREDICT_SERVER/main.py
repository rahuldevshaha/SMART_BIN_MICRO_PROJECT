import asyncio
import logging
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from threading import Lock
from typing import Optional

import numpy as np
import pandas as pd
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from pymongo import MongoClient
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error

load_dotenv()
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("smart-waste-bin-ml")

MONGODB_URI = os.getenv("MONGODB_URI")
MONGODB_DB = os.getenv("MONGODB_DB", "smart_waste_bin")
MONGODB_COLLECTION = os.getenv("MONGODB_COLLECTION", "readings")
BIN_ID = os.getenv("BIN_ID", "BIN-01")
HORIZON_MINUTES = max(1, int(os.getenv("HORIZON_MINUTES", "5")))
AUTO_TRAIN_INTERVAL_MINUTES = max(1, int(os.getenv("AUTO_TRAIN_INTERVAL_MINUTES", "60")))
AUTO_TRAIN_ON_STARTUP = os.getenv("AUTO_TRAIN_ON_STARTUP", "true").strip().lower() in {"1", "true", "yes", "on"}

_model: Optional[RandomForestRegressor] = None
_model_info = {
    "trained": False,
    "auto_training_enabled": True,
    "auto_train_interval_minutes": AUTO_TRAIN_INTERVAL_MINUTES,
    "last_auto_train_status": "Waiting for first training cycle",
}
_train_lock = Lock()


def get_collection():
    if not MONGODB_URI:
        raise HTTPException(status_code=503, detail="MONGODB_URI environment variable is not configured")
    client = None
    try:
        client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=7000)
        client.admin.command("ping")
        collection = client[MONGODB_DB][MONGODB_COLLECTION]
        # Keep the client alive through the query; callers receive the collection handle.
        return collection
    except Exception as exc:
        if client:
            client.close()
        raise HTTPException(status_code=503, detail=f"MongoDB connection failed: {str(exc)}")


def load_readings():
    collection = get_collection()
    docs = list(collection.find(
        {"binId": BIN_ID},
        {"_id": 0, "binId": 1, "distanceCm": 1, "fillLevel": 1, "createdAt": 1}
    ).sort("createdAt", 1).limit(5000))
    if not docs:
        raise HTTPException(status_code=404, detail=f"No readings found for {BIN_ID}")

    df = pd.DataFrame(docs)
    required = ["distanceCm", "fillLevel", "createdAt"]
    if any(col not in df.columns for col in required):
        raise HTTPException(status_code=422, detail="Readings must contain distanceCm, fillLevel and createdAt")

    df["distanceCm"] = pd.to_numeric(df["distanceCm"], errors="coerce")
    df["fillLevel"] = pd.to_numeric(df["fillLevel"], errors="coerce")
    df["createdAt"] = pd.to_datetime(df["createdAt"], utc=True, errors="coerce")
    df = df.dropna(subset=required)
    df = df[(df.distanceCm >= 0) & (df.fillLevel >= 0) & (df.fillLevel <= 100)]
    df = df.sort_values("createdAt").drop_duplicates(subset=["createdAt", "fillLevel", "distanceCm"])
    if len(df) < 10:
        raise HTTPException(status_code=422, detail="Not enough valid readings; collect at least 10 first")
    return df.reset_index(drop=True)


def make_training_data(df):
    rows = []
    times = df["createdAt"].tolist()
    fills = df["fillLevel"].to_numpy(dtype=float)
    distances = df["distanceCm"].to_numpy(dtype=float)
    horizon = pd.Timedelta(minutes=HORIZON_MINUTES)

    for i in range(5, len(df) - 1):
        target_idx = None
        target_time = times[i] + horizon
        for j in range(i + 1, len(df)):
            delta = times[j] - target_time
            if delta >= pd.Timedelta(0):
                if delta <= pd.Timedelta(minutes=2):
                    target_idx = j
                break
        if target_idx is None:
            continue
        elapsed = max((times[i] - times[i - 5]).total_seconds() / 60.0, 0.01)
        slope = (fills[i] - fills[i - 5]) / elapsed
        rows.append([fills[i], distances[i], fills[i - 1], fills[i - 3], fills[i - 5], slope, fills[target_idx]])

    if len(rows) < 20:
        raise HTTPException(
            status_code=422,
            detail=f"Only {len(rows)} training sequences found. Need at least 20; collect readings over a longer period."
        )
    values = np.asarray(rows, dtype=float)
    return values[:, :-1], values[:, -1]


def train_model(source="manual"):
    global _model, _model_info
    if not _train_lock.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="Training is already in progress")
    try:
        df = load_readings()
        X, y = make_training_data(df)
        split = max(int(len(X) * 0.8), 1)
        if len(X) - split < 1:
            raise HTTPException(status_code=422, detail="Not enough samples for train/test evaluation")

        model = RandomForestRegressor(n_estimators=100, max_depth=6, random_state=42, n_jobs=1)
        model.fit(X[:split], y[:split])
        predictions = model.predict(X[split:])
        mae = float(mean_absolute_error(y[split:], predictions))
        model.fit(X, y)
        _model = model
        _model_info = {
            "trained": True,
            "binId": BIN_ID,
            "readings_used": int(len(df)),
            "training_sequences": int(len(X)),
            "horizon_minutes": HORIZON_MINUTES,
            "test_mae_percentage_points": round(mae, 2),
            "trained_at": datetime.now(timezone.utc).isoformat(),
            "training_source": source,
            "auto_training_enabled": True,
            "auto_train_interval_minutes": AUTO_TRAIN_INTERVAL_MINUTES,
            "last_auto_train_status": "success" if source == "automatic" else _model_info.get("last_auto_train_status"),
            "note": "Experimental estimate; reliability depends on collecting realistic readings over time."
        }
        logger.info("Model training successful (%s): %s readings, MAE %.2f pp", source, len(df), mae)
        return {"success": True, "model": _model_info}
    finally:
        _train_lock.release()


async def auto_training_loop():
    if AUTO_TRAIN_ON_STARTUP:
        try:
            await asyncio.to_thread(train_model, "automatic")
        except Exception as exc:
            _model_info["last_auto_train_status"] = f"failed: {str(exc)}"
            logger.exception("Initial automatic training failed")

    while True:
        await asyncio.sleep(AUTO_TRAIN_INTERVAL_MINUTES * 60)
        try:
            await asyncio.to_thread(train_model, "automatic")
        except Exception as exc:
            _model_info["last_auto_train_status"] = f"failed: {str(exc)}"
            logger.exception("Scheduled automatic training failed")


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(auto_training_loop())
    yield
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass


app = FastAPI(title="Smart Waste Bin ML API", version="1.1.0", lifespan=lifespan)


@app.get("/")
def root():
    return {
        "service": "Smart Waste Bin ML API",
        "status": "running",
        "auto_training": True,
        "auto_train_interval_minutes": AUTO_TRAIN_INTERVAL_MINUTES,
        "prediction_horizon_minutes": HORIZON_MINUTES,
    }


@app.get("/health")
def health():
    return {
        "success": True,
        "service": "ml-api",
        "model_trained": _model is not None,
        "auto_training_enabled": True,
        "auto_train_interval_minutes": AUTO_TRAIN_INTERVAL_MINUTES,
    }


@app.post("/train")
def train():
    return train_model("manual")


@app.get("/predict")
def predict():
    if _model is None:
        raise HTTPException(status_code=409, detail="Model is not trained yet. Wait for automatic training or call POST /train.")
    df = load_readings()
    if len(df) < 6:
        raise HTTPException(status_code=422, detail="Need at least 6 recent readings")
    tail = df.tail(6).reset_index(drop=True)
    fills = tail["fillLevel"].to_numpy(dtype=float)
    distances = tail["distanceCm"].to_numpy(dtype=float)
    elapsed = max((tail.createdAt.iloc[-1] - tail.createdAt.iloc[0]).total_seconds() / 60.0, 0.01)
    slope = (fills[-1] - fills[0]) / elapsed
    features = [[fills[-1], distances[-1], fills[-2], fills[-4], fills[-6], slope]]
    predicted = float(np.clip(_model.predict(features)[0], 0, 100))
    return {
        "success": True,
        "binId": BIN_ID,
        "current_fill_level": round(float(fills[-1]), 2),
        "predicted_fill_level": round(predicted, 2),
        "prediction_horizon_minutes": HORIZON_MINUTES,
        "model_test_mae_percentage_points": _model_info.get("test_mae_percentage_points"),
        "model": _model_info,
        "warning": "Experimental prediction, not a guaranteed forecast."
    }


@app.get("/model-info")
def model_info():
    return _model_info
