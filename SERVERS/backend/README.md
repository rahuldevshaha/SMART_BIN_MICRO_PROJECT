# EcoSense data API

Use Node 22 and MongoDB Atlas (or a replica set). The server writes both compartments in a transaction. Standalone MongoDB cannot run this transaction.

1. Keep your local .env or copy .env.example to .env. Set MONGODB_URI including the database name. Never commit a password.
2. Run npm ci and npm start. Check http://localhost:5000/health for database "connected".
3. On Render keep the existing MONGODB_URI. Use backend as the root in a combined repo, npm ci to build and npm start to run.
4. Run npm test for isolated route tests using a simulated database.

POST /api/readings accepts the BinEasy JSON below.

```json
{"binId":"BIN-01","readings":[{"type":"dry","distanceCm":3,"fillLevel":100},{"type":"wet","distanceCm":21.5,"fillLevel":50}]}
```

One or two unique types are accepted. Only submit successful measurements. A missing side keeps its previous dashboard reading and original timestamp. HTTP 201 returns the saved records with a shared scanId. A continuous 100% episode keeps the same fullEventId per compartment. A reading below 100% resets that side. Legacy single readings keep their old object response and no type. System OFF returns 200 with storage none. An unavailable database returns 503.

GET /api/readings?binId=BIN-01&type=dry&page=1&limit=10&sort=desc

Use dry, wet, legacy or omit type for all. Limit is 1–500. pagination.total counts readings, not scans. Existing settings routes and collection names remain unchanged. Do not run the old mixed-bin ML trainer on the new records. Filter by both binId and type before training.

The original routes have no authentication. Restrict write access before public production use. In particular anyone with access to PATCH /api/settings can change the system state.
