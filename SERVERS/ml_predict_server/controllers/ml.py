from services import ml

def health():
    return {"success":True,"service":"ml-api","model_trained":ml.state is not None,"auto_training_enabled":True,"last_auto_train_status":ml.status}

def info():
    return {**(ml.state[1] if ml.state else {"trained":False}),"last_auto_train_status":ml.status}

def manual():
    return ml.train()

def predict(horizon_minutes=None):
    return ml.predict(horizon_minutes)
