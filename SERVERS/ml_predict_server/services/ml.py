from datetime import datetime, timezone, timedelta
from threading import Lock
import numpy as np
from fastapi import HTTPException
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error
from config.settings import BIN
from services.backend import readings, settings
from models.features import features, arrays, samples
from models.full_time import growth_eta, forecast_eta, historical_rate, historical_eta, cached_eta, smooth_target, THRESHOLD

lock = Lock()
state = None
status = 'waiting'
eta_lock = Lock()
last_eta = None


def train(source='manual'):
    global state,status
    if not lock.acquire(False): raise HTTPException(409,'Training already running')
    try:
        status='training'
        df=readings(); X,y,orig,end=samples(df)
        cut=int(len(df)*.8); a=end<cut; b=orig>=cut
        if a.sum()<20 or b.sum()<5: raise HTTPException(422,'Collect more time-series readings for chronological evaluation')
        model=RandomForestRegressor(n_estimators=80,max_depth=8,n_jobs=1,random_state=42)
        model.fit(X[a],y[a]); mae=float(mean_absolute_error(y[b],model.predict(X[b])))
        supported=sorted(set(int(h) for h in X[:,-1] if (X[:,-1]==h).sum()>=20))
        if not supported: raise HTTPException(422,'Insufficient samples per horizon')
        keep=np.isin(X[:,-1],supported); model.fit(X[keep],y[keep])
        info={'trained':True,'binId':BIN,'readings_used':len(df),'training_sequences':int(keep.sum()),'supported_horizons':supported,'test_mae_percentage_points':round(mae,2),'trained_at':datetime.now(timezone.utc).isoformat(),'training_source':source}
        t_train,f_train,_=arrays(df)
        state=(model,info,historical_rate(t_train,f_train)); status='success'; return {'success':True,'model':info}
    except Exception:
        status='failed'; raise
    finally: lock.release()


def predict(horizon_minutes: int | None=None):
    global last_eta
    snapshot=state
    if snapshot is None: raise HTTPException(409,'Model not trained yet')
    s=settings(); h=horizon_minutes or s['predictionHorizonMinutes']
    model,meta,rate=snapshot; supported=meta['supported_horizons']
    if not min(supported)<=h<=max(supported): raise HTTPException(422, f'Horizon outside learned range {min(supported)}-{max(supported)} minutes')
    df=readings(50)
    if len(df)<6: raise HTTPException(422,'Need six recent readings')
    t,f,d=arrays(df); i=len(t)-1
    def estimate(m): return float(np.clip(model.predict([features(t,f,d,i,m)])[0],0,100))
    predicted=estimate(h); full=None; method=None
    if f[i]>=THRESHOLD:
        full=0; method="already_full"
    else:
        grid=list(range(min(supported),max(supported)+1))
        vals=model.predict([features(t,f,d,i,m) for m in grid])
        full=next((m for m,v in zip(grid,vals) if v>=THRESHOLD),None)
        if full is not None:
            method="model_threshold"
        else:
            full=growth_eta(t,f)
            if full is not None:
                method="recent_growth"
            else:
                eta_h = 5 if 5 in supported else h
                full=forecast_eta(float(f[i]), estimate(eta_h), eta_h)
                if full is not None:
                    method="forecast_growth_extrapolation"
    stamp=df.createdAt.iloc[-1].to_pydatetime()
    if full is None:
        full=historical_eta(float(f[i]),rate)
        if full is not None: method="historical_growth"
    with eta_lock:
        if full == 0 or (last_eta and (abs(float(f[i])-last_eta[2])>=10 or (stamp-last_eta[0]).total_seconds()>300 or np.any(np.diff(f[t >= (last_eta[0].timestamp()/60)])<=-10))):
            last_eta=None
        if full is None:
            full=cached_eta(last_eta,stamp,float(f[i]),f)
            if full is not None: method="last_valid_eta"
        if full is not None and full>0 and method!="last_valid_eta":
            if last_eta is None or stamp>last_eta[0]:
                raw_target=stamp+timedelta(minutes=full)
                target=smooth_target(last_eta[1] if last_eta else None,stamp,raw_target,float(f[i]),last_eta[2] if last_eta else float(f[i]))
                last_eta=(stamp,target,float(f[i]))
            if last_eta and stamp==last_eta[0]:
                full=max(1,int(np.ceil((last_eta[1]-stamp).total_seconds()/60)))
        target=(last_eta[1] if full>0 and last_eta and (method=="last_valid_eta" or stamp==last_eta[0]) else stamp+timedelta(minutes=full)) if full is not None else None
    return {'success':True,'binId':BIN,'current_fill_level':round(float(f[i]),2),'predicted_fill_level':round(predicted,2),'prediction_horizon_minutes':h,'estimated_full_time':target.isoformat() if target is not None else None,'estimated_minutes_to_full':full,'eta_method':method,'full_estimate_threshold':99.5,'reading_timestamp':stamp.isoformat(),'alert_threshold':s['alertThreshold'],'alert':bool(f[i]>=s['alertThreshold']),'model_test_mae_percentage_points':meta['test_mae_percentage_points'],'model':meta,'warning':'Experimental forecast relative to latest reading; full time uses 99.5% proxy, with recent, model, pause-aware historical growth and short-lived cached ETA fallbacks; extrapolated ETA is experimental and may be unavailable.'}
