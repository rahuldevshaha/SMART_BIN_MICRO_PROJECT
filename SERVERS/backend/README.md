# Smart Waste Bin Backend (MVC)
Copy .env.example to .env, set MONGODB_URI to your existing Atlas URI, run npm ci and npm start. No credentials included.

Five endpoints:
- POST /api/readings: original JSON {binId, distanceCm, fillLevel}.
- GET /api/readings?binId=BIN-01&sort=desc&page=1&limit=50 : offset-based pagination. Response includes data and pagination {page, limit, total, totalPages, hasMore}. Defaults: page=1, limit=50; maximum limit=500. Latest: page=1&limit=1&sort=desc. Increment page to fetch more. New inserts between requests can shift page boundaries; use caution for training data collection.
- GET /health: server/database status. Old /api/health and /api/readings/latest are removed; update clients and Render health check accordingly.
- GET /api/settings: global settings, defaults 90% alert, 5 minute prediction horizon, 60 minute retraining.
- PATCH /api/settings: partial JSON, e.g. {"alertThreshold":85}. Settings are global, not per-user (no authentication yet). Protect writes before public production use.

MongoDB stores readings and settings only. Prediction and full history are not stored separately. Original temporary memory fallback for readings retained (500 records, lost on restart); settings require MongoDB. ML and frontend changes are separate. Custom prediction horizons are request parameters on the ML service, not necessarily persisted. Syntax checked; live Atlas integration not tested.
