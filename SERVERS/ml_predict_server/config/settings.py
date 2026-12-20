import os
import logging
from dotenv import load_dotenv
load_dotenv()
logging.basicConfig(level=logging.INFO)
log = logging.getLogger(__name__)
BASE = os.getenv('BACKEND_URL', 'https://smartwastebinmanagebackend.onrender.com').rstrip('/')
# Single-bin prototype; matches the frontend's fixed bin identifier.
BIN = 'BIN-01'
MAX_HORIZON = 1440
HORIZONS = [1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 360, 720, 1440]
CORS_ORIGINS = [s.strip().rstrip("/") for s in os.getenv("CORS_ORIGINS","http://localhost:5173").split(",") if s.strip()]
