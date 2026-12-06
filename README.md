# SMART_BIN_MICRO_PROJECT

## Smart Waste Bin Monitoring with Fill-Level Prediction

**EcoSense | AIUB | EEE4103 – Microprocessor and Embedded Systems Lab | Fall 2026–2027**

An implemented single-bin IoT prototype that measures waste fill level, stores sensor readings, monitors collection thresholds, predicts future fill levels using machine learning, and estimates the time remaining until the bin is nearly full (ETA).

## 1. Live deployment

| Component | URL | Render service type |
|---|---|---|
| Frontend | [Dashboard](https://smartwastebinmanage.onrender.com) | Static Site |
| Backend | [Backend server](https://smartwastebinmanagebackend.onrender.com) | Web Service |
| ML predictor | [ML server](https://smartwastebinlevelpredictor.onrender.com) | Web Service |
| Database | MongoDB Atlas | Cloud database |

Deployment reported working by the project owner. The live URLs were not independently tested for this document. Reference versions: Backend System Control, ML MVC ETA V5, Frontend UI V12 and the median-filter ESP32 sketch.

## 2. Objectives

- Measure available space and fill percentage automatically.
- Collect timestamped sensor data through a REST API.
- Display live status, historical readings and collection alerts.
- Predict fill level at configurable future horizons.
- Estimate time to near-full capacity while accounting for filling pauses and collection events.
- Provide a responsive dashboard and remote monitoring control.

## 3. Architecture

```mermaid
flowchart LR
    S[HC-SR04] --> E[ESP32]
    E -->|Wi-Fi / HTTP POST| B[Node.js / Express API]
    B <-->|Mongoose| D[(MongoDB Atlas)]
    M[FastAPI / Random Forest] -->|Readings and settings| B
    F[React / Vite Dashboard] <-->|Readings and settings| B
    F <-->|Forecast and model status| M
```

Only the backend connects directly to MongoDB. The ML service retrieves data through the backend API. The frontend communicates with both services. The ESP32 sends readings to the backend, not to the ML server. The prototype uses `BIN-01` throughout.

## 4. Hardware and embedded firmware

| Item | Configuration |
|---|---|
| Microcontroller | ESP32 with Wi-Fi |
| Distance sensor | HC-SR04 ultrasonic sensor |
| TRIG | GPIO 5 |
| ECHO | GPIO 18 (use a voltage divider or suitable level shifter for 5 V echo) |
| Sensor supply | 5 V, common ground with ESP32 |
| Calibrated empty distance | 40 cm |
| Calibrated full distance | 3 cm |
| Serial monitor | 115200 baud |

Mount the sensor facing down, away from side-wall reflections. Distance is calculated from echo duration: `distanceCm = duration_us * 0.034 / 2`.

```text
fillLevel = clamp(((40.0 - distanceCm) / (40.0 - 3.0)) * 100, 0, 100)
```

### Noise reduction

The updated firmware takes seven ultrasonic samples, separated by 70 ms, with a 30 ms echo timeout. It rejects timeouts and distances outside 2–45 cm, requires at least four valid samples, sorts the valid readings and uses their median (mean of the middle two for an even count). This reduces isolated echo spikes without assuming that real fill level always increases. Persistent reflections can still cause errors. The loop waits 1 second after sending; sampling and networking add to the actual interval.

### Production API

```cpp
const char* serverURL = "https://smartwastebinmanagebackend.onrender.com/api/readings";
```

Configure Wi-Fi credentials privately. For HTTPS on ESP32, configure a secure TLS client with certificate verification appropriate to the installed Arduino ESP32 core. The earlier local HTTP sketch alone does not establish verified TLS operation.

Example payload:

```json
{"binId":"BIN-01","distanceCm":20.02,"fillLevel":54.0}
```

## 5. Backend service

Node.js, Express, Mongoose, dotenv and CORS. MVC-style separation:

```text
backend/
  src/
    config/database.js
    controllers/{readings,settings,health}.js
    models/{Reading,Setting}.js
    routes/{readings,settings}.js
    server.js
  package.json
  .env.example
```

### REST API

Base: `https://smartwastebinmanagebackend.onrender.com`

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/readings` | Validate and store sensor readings |
| GET | `/api/readings` | Retrieve paginated readings |
| GET | `/health` | Backend/database health |
| GET | `/api/settings` | Retrieve global settings |
| PATCH | `/api/settings` | Update selected global settings |

Example: `/api/readings?binId=BIN-01&sort=desc&page=1&limit=50`. Default page 1, limit 50, maximum 500; `sort=asc` or `desc`. Latest reading: `page=1&limit=1&sort=desc`. Response includes `data`, `count`, and `pagination` with `page`, `limit`, `total`, `totalPages`, `hasMore`. Offset pages may shift during concurrent inserts.

MongoDB stores readings (`binId`, `distanceCm`, `fillLevel`, `createdAt`, `_id`) and global settings. Successful stored readings return HTTP 201. A temporary in-memory fallback holds up to 500 readings if the database disconnects after the enabled state is known; it is not durable. Settings require MongoDB.

### System control and settings

| Setting | Default | Accepted values |
|---|---|---|
| `systemEnabled` | true | Boolean |
| `alertThreshold` | 90 | 1–100 percent |
| `predictionHorizonMinutes` | 5 | 1–1440 minutes |
| `autoTrainIntervalMinutes` | 60 | 1–10080 minutes |

PATCH example: `{"systemEnabled":false}`. OFF ignores incoming readings (HTTP 200, `storage: none`), preserves existing history and pauses dashboard predictions and alerts. It does not physically power down the ESP32 or stop the ML scheduler. ON resumes ingestion. Settings are persisted globally using an upsert.

## 6. Machine learning service

Python, FastAPI, Uvicorn, NumPy, pandas, scikit-learn and requests. MVC-style modules: `config/`, `controllers/`, `models/`, `routes/`, `services/`, `main.py`, `requirements.txt`.

- RandomForestRegressor: 80 trees, maximum depth 8, random state 42, one worker for fitting.
- Fetch up to 5,000 latest readings from the backend in pages of 500; sort chronologically, clean invalid values and deduplicate timestamps.
- Construct time-series training features and future fill targets across candidate horizons: 1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 360, 720 and 1440 minutes. Supported range depends on available samples.
- Chronological 80/20 evaluation boundary with training targets before the boundary and test origins after it, then refit on supported samples.
- Report Mean Absolute Error (MAE) in percentage points; lower is better. This is pooled fill-level error, not ETA accuracy.
- Train at startup and periodically according to backend settings; scheduler checks every 30 seconds. Manual training is also available. Model and ETA state are in memory and reset on restart.
- Prediction uses up to 50 recent readings, requires at least six, and clips predicted fill to 0–100%.

### ML API

Base: `https://smartwastebinlevelpredictor.onrender.com`

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Service health |
| GET | `/model-info` | Training status, MAE, sample counts and metadata |
| POST | `/train` | Trigger manual training |
| GET | `/predict` | Default forecast and ETA |
| GET | `/predict?horizon_minutes=20` | Custom forecast using the same endpoint |

Prediction fields include `current_fill_level`, `predicted_fill_level`, `prediction_horizon_minutes`, `estimated_full_time`, `estimated_minutes_to_full`, `eta_method`, `full_estimate_threshold`, `reading_timestamp`, `alert_threshold`, `alert`, `model_test_mae_percentage_points`, `model` and `warning`.

## 7. ETA – Estimated Time to Full

ETA is a conditional estimate of reaching **99.5% fill**, not a guaranteed collection deadline. The configurable collection alert (default 90%) is separate from this near-full proxy. Forecasts are relative to the latest sensor timestamp, not necessarily the current wall-clock time.

### ETA V5 decision sequence

| Priority | Method | Logic |
|---|---|---|
| 1 | `already_full` | Current fill >= 99.5%; zero minutes |
| 2 | `model_threshold` | First predicted minute reaching 99.5% within the learned horizon range |
| 3 | `recent_growth` | Extrapolate a reliable recent positive trend after the latest substantial drop |
| 4 | `forecast_growth_extrapolation` | Extrapolate positive predicted growth, preferably from the 5-minute forecast |
| 5 | `historical_growth` | Use pause-aware historical net filling rate |
| 6 | `last_valid_eta` | Temporarily reuse a still-valid prior target |
| 7 | Unavailable | Return null if no reliable estimate exists |

For positive rate `r` in percentage points/minute:

```text
ETA_minutes = ceil((99.5 - current_fill_level) / r)
```

Example (illustrative): current fill 54%, historical rate 0.5 pp/min gives 91 minutes before smoothing. This is not a live forecast.

Recent growth uses at most 30 minutes from the recent readings, at least six samples spanning 15 seconds, slope >= 0.05 pp/min, net increase >= 2 pp, R-squared >= 0.5 and no gap over five minutes. Extrapolated ETA is capped at 1,440 minutes (24 hours).

### Pause-aware historical fallback

Real bins fill intermittently: waste may be added, remain unchanged, or be removed. V5 splits historical data at gaps over five minutes or drops of at least 10 percentage points. It aggregates net growth over approximately ten-minute windows, including observed idle time, requires at least 30 observed minutes and three windows with growth of at least 2 pp, and requires positive total net growth. The resulting rate is total net growth divided by observed elapsed time. This can provide an ETA even when the immediate fill trend is flat, provided historical evidence is sufficient. It does not assume unobserved OFF periods are ordinary idle time.

### Stability and countdown

Absolute ETA targets are smoothed using an exponential moving average: 75% previous target and 25% new target. Repeated requests for the same reading do not reapply smoothing. Significant fill changes (>=10 pp), detected collection, expiry or already-full status reset/invalidate prior estimates as applicable. Cached targets are held for up to five minutes measured against reading timestamps, without extending the cache on hits. The dashboard shows a live countdown and estimated full date/time; cached results are labeled separately. Unavailable is valid when evidence is insufficient. No fabricated ETA is used.

## 8. Frontend dashboard – V12

React, Vite, Recharts, Lucide React and CSS. Dark EcoSense theme, responsive mobile/tablet/desktop layouts.

- Navbar: system ON/OFF toggle to the left of Refresh, backend connectivity and last updated information.
- Current Fill, Space Left (cm), Total Readings and alert threshold metrics.
- Automatic forecast, ETA countdown and Model Test MAE; card-level Training, Predicting and Calculating spinners while awaiting data.
- Custom horizon input, explicit Predict button, clear control and conditional result display.
- Premium gradient circular capacity gauge, available capacity and alert threshold.
- Recent sensor activity gradient area chart, dynamic threshold reference line, tooltip and live/paused/offline status.
- Historical readings table with pagination, time and status: Critical at or above configured threshold, otherwise Almost Full >=75%, Moderate >=50%, Normal below 50%.
- Global settings, success/error feedback, number input arrows hidden, horizontal table scrolling on small screens.
- Readings refresh every 3 seconds; forecasts refresh every 15 seconds; countdown updates every second.
- Central loading overlay for initial load and manual actions; background polling does not lock the dashboard. Initial entrance animations, stable status indicators and OFF-state banner.
- No prediction-history or full-bin-history collection; historical sensor readings are retained.

## 9. Local development

### Backend

```bash
cd backend
npm ci
npm run dev
```

`.env`:

```dotenv
PORT=5000
MONGODB_URI=<your-private-atlas-connection-string>
```

### ML server

Python 3.11 recommended. From the ML service root:

```bash
pip install -r requirements.txt
.venv\Scripts\Activate.ps1 [For Powershell]
uvicorn main:app --host 0.0.0.0 --port 8000
```

`.env`:

```dotenv
BACKEND_URL=http://localhost:5000
CORS_ORIGINS=http://localhost:5173
```

### Frontend

```bash
cd frontend
npm ci
npm run dev
```

`.env.local`:

```dotenv
VITE_API_BASE_URL=http://localhost:5000
VITE_ML_API_BASE_URL=http://localhost:8000
```

Open `http://localhost:5173`. Start backend first, then ML, then frontend. For local ESP32 access, use the computer's reachable LAN IP, not localhost.

## 10. Render deployment configuration

Use the service directory containing its package or requirements file as the root. These are recommended reproducible settings, not an inspection of the live Render account.

| Service | Build command | Start command / publish directory |
|---|---|---|
| Backend Web Service | `npm ci` | `npm start` |
| ML Web Service | `pip install -r requirements.txt` | `uvicorn main:app --host 0.0.0.0 --port $PORT` |
| Frontend Static Site | `npm ci && npm run build` | `dist` |

Backend environment: `MONGODB_URI` (private Atlas URI). Render supplies `PORT`. Health check `/health`. Configure Atlas network access for the deployment.

ML environment:

```dotenv
BACKEND_URL=https://smartwastebinmanagebackend.onrender.com
CORS_ORIGINS=https://smartwastebinmanage.onrender.com
```

Frontend build environment:

```dotenv
VITE_API_BASE_URL=https://smartwastebinmanagebackend.onrender.com
VITE_ML_API_BASE_URL=https://smartwastebinlevelpredictor.onrender.com
```

Set variables before building, redeploy after changes, and use one ML worker to avoid duplicate in-memory models/schedulers. Update ESP32 production URL and verify TLS. Never commit Wi-Fi passwords or database credentials. Vite variables are public client configuration, not secret storage.

## 11. Verification and limitations

Development included successful local sensor ingestion, database storage, dashboard integration, synthetic-data training, ETA iterations, system toggling, noise filtering and responsive UI updates, as reported during project development. Approximately 10,000 synthetic readings were imported for initial training experiments; this is not independent real-world validation. The owner reported final deployment working.

Suggested acceptance checks (not a new test report):

- Open backend `/health`, `/api/settings`, and latest readings; confirm fresh timestamps and valid ranges.
- Check ML `/health`, `/model-info`, `/predict` and custom horizon. Allow training to finish; verify MAE and ETA method.
- Keep the bin stationary, add waste, and empty it; verify stable readings, real changes and ETA reset behavior.
- Toggle OFF/ON; confirm OFF ignores writes and preserves history, ON resumes collection.
- Check threshold alerts, pagination, settings persistence, refresh, countdown and mobile layout.

Limitations: ultrasonic reflections and irregular waste surfaces; single-bin configuration; synthetic-data bias; ETA extrapolation uncertainty; no separate ETA accuracy validation; stale data during outages; offset pagination shifts; in-memory model/cache loss on restart; possible Render cold starts and resource constraints depending on plan. Current backend permits CORS broadly and has no authentication for writes; manual training is also unprotected. Before broader public use, add authentication, authorization, rate limiting, restricted CORS, secure device credentials, real-world evaluation and monitoring. Avoid interpreting MAE as a guarantee of ETA accuracy.

## 12. Project outcome

The implemented prototype integrates embedded sensing, REST-based cloud data collection, persistent storage, machine learning and a responsive monitoring interface. Its central contribution is combining current waste-bin status with future fill forecasts and a pause-aware, uncertainty-conscious ETA to support collection planning.

---
Documentation basis: project conversation and available Backend System Control, ML ETA V5 and Frontend V12 source archives. The older bundled frontend README describes automatic custom prediction, but V12 source uses an explicit Predict button; this document follows the source implementation. No credentials included. Live deployment configuration and runtime behavior were not independently verified.
