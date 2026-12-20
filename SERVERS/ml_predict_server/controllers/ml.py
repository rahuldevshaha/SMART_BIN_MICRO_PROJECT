from typing import Literal
from services import ml

Side = Literal['dry', 'wet']


def health():
    info = {side: model.info() for side, model in ml.models.items()}
    return {'success': True, 'service': 'ml-api', 'auto_training_enabled': True,
            'model_trained': all(m['trained'] for m in info.values()), 'compartments': info}


def info(type: Side | None = None):
    return ml.models[type].info() if type else health()


def manual(type: Side | None = None):
    return ml.train([type] if type else list(ml.models))


def predict(side, horizon_minutes):
    return ml.models[side].predict(horizon_minutes)
