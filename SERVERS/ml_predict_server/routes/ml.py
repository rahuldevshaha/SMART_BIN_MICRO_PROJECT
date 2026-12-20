from fastapi import APIRouter, Query
from config.settings import MAX_HORIZON
from controllers import ml

router = APIRouter()
router.add_api_route("/", ml.health, methods=["GET"])
router.add_api_route("/health", ml.health, methods=["GET"])
router.add_api_route("/model-info", ml.info, methods=["GET"])
router.add_api_route("/train", ml.manual, methods=["POST"])

@router.get("/predict")
def predict(type: ml.Side, horizon_minutes: int | None = Query(None, ge=1, le=MAX_HORIZON)):
    return ml.predict(type, horizon_minutes)
