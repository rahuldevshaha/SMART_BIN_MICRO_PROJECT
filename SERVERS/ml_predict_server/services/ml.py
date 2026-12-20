from datetime import datetime, timezone, timedelta
from threading import Lock
from time import monotonic
import numpy as np
from fastapi import HTTPException
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error
from config.settings import BIN, log
from services.backend import readings, settings
from models.features import features, samples
from models.full_time import (growth_eta, forecast_eta, historical_rate, historical_eta,
                              cached_eta, smooth_target, THRESHOLD)

training_lock = Lock()


class Compartment:
    def __init__(self, side):
        self.side = side
        self.state = None
        self.status = 'waiting'
        self.reason = None
        self.last_attempt = None
        self.eta_lock = Lock()
        self.last_eta = None

    def due(self, interval):
        if self.status in ('waiting_for_data', 'failed'):
            interval = min(interval, 60)
        return self.last_attempt is None or monotonic() - self.last_attempt >= interval

    def info(self):
        state = self.state
        return {**(state[1] if state else {'trained': False}), 'type': self.side,
                'binId': BIN, 'last_auto_train_status': self.status, 'detail': self.reason}

    def fit(self, source):
        t, f, d, stamp = readings(self.side)
        X, y, orig, end = samples(t, f, d)
        cut = int(len(t) * .8)
        train_mask, test_mask = end < cut, orig >= cut
        horizons, counts = np.unique(X[train_mask, -1], return_counts=True)
        supported = sorted(int(h) for h in horizons[counts >= 20])
        keep = np.isin(X[:, -1], supported)
        train_mask &= keep
        test_mask &= keep
        if not supported or test_mask.sum() < 5:
            raise HTTPException(422, f'{self.side}: {len(t)} usable readings. Need 20 training pairs at one horizon and 5 later test pairs. Collect more timed scans.')
        model = RandomForestRegressor(n_estimators=60, max_depth=8, n_jobs=1, random_state=42)
        model.fit(X[train_mask], y[train_mask])
        mae = mean_absolute_error(y[test_mask], model.predict(X[test_mask]))
        model.fit(X[keep], y[keep])
        meta = {'trained': True, 'type': self.side, 'binId': BIN, 'readings_used': len(t),
                'training_sequences': int(keep.sum()), 'test_sequences': int(test_mask.sum()),
                'supported_horizons': supported, 'test_mae_percentage_points': round(float(mae), 2),
                'trained_at': datetime.now(timezone.utc).isoformat(), 'training_source': source,
                'trained_through': stamp.isoformat()}
        self.state = (model, meta, historical_rate(t, f))

    def predict(self, horizon_minutes):
        snapshot = self.state
        if snapshot is None:
            raise HTTPException(409, self.reason or f'{self.side}: waiting for initial training')
        s = settings()
        if not s['systemEnabled']:
            raise HTTPException(409, 'System disabled')
        h = horizon_minutes or s['predictionHorizonMinutes']
        model, meta, rate = snapshot
        supported = meta['supported_horizons']
        if not min(supported) <= h <= max(supported):
            raise HTTPException(422, f'{self.side}: learned range {min(supported)}-{max(supported)} minutes. Collect more readings or adjust horizon.')
        t, f, d, stamp = readings(self.side, 50)
        if len(t) < 6:
            raise HTTPException(422, f'{self.side}: need six recent readings')
        i = len(t) - 1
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

        if full is None:
            full=historical_eta(float(f[i]),rate)
            if full is not None: method="historical_growth"
        with self.eta_lock:
            if full == 0 or (self.last_eta and (abs(float(f[i])-self.last_eta[2])>=10 or (stamp-self.last_eta[0]).total_seconds()>300 or np.any(np.diff(f[t >= (self.last_eta[0].timestamp()/60)])<=-10))):
                self.last_eta=None
            if full is None:
                full=cached_eta(self.last_eta,stamp,float(f[i]),f)
                if full is not None: method="last_valid_eta"
            if full is not None and full>0 and method!="last_valid_eta":
                if self.last_eta is None or stamp>self.last_eta[0]:
                    raw_target=stamp+timedelta(minutes=full)
                    target=smooth_target(self.last_eta[1] if self.last_eta else None,stamp,raw_target,float(f[i]),self.last_eta[2] if self.last_eta else float(f[i]))
                    self.last_eta=(stamp,target,float(f[i]))
                if self.last_eta and stamp==self.last_eta[0]:
                    full=max(1,int(np.ceil((self.last_eta[1]-stamp).total_seconds()/60)))
            target=(self.last_eta[1] if full>0 and self.last_eta and (method=="last_valid_eta" or stamp==self.last_eta[0]) else stamp+timedelta(minutes=full)) if full is not None else None
        return {'success': True, 'binId': BIN, 'type': self.side,
                'current_fill_level': round(float(f[i]), 2),
                'predicted_fill_level': round(predicted, 2), 'prediction_horizon_minutes': h,
                'interpolated_horizon': h not in supported,
                'estimated_full_time': target.isoformat() if target else None,
                'estimated_minutes_to_full': full, 'eta_method': method,
                'full_estimate_threshold': THRESHOLD, 'reading_timestamp': stamp.isoformat(),
                'alert_threshold': s['alertThreshold'], 'alert': bool(f[i] >= s['alertThreshold']),
                'is_full': bool(f[i] >= THRESHOLD),
                'model_test_mae_percentage_points': meta['test_mae_percentage_points'], 'model': meta,
                'warning': 'Experimental estimate from latest reading. ETA may be extrapolated.'}


models = {side: Compartment(side) for side in ('dry', 'wet')}


def train(sides, source='manual', config=None):
    if not training_lock.acquire(False):
        raise HTTPException(409, 'Training already running')
    try:
        if not (config or settings())['systemEnabled']:
            raise HTTPException(409, 'System disabled')
        results = {}
        for side in sides:
            model = models[side]
            model.status, model.reason = 'training', None
            try:
                model.fit(source)
                model.status = 'success'
            except HTTPException as exc:
                model.status = 'waiting_for_data' if exc.status_code == 422 else 'failed'
                model.reason = exc.detail
            except Exception:
                log.exception('Training failed for %s', side)
                model.status, model.reason = 'failed', 'Training failed. Check server logs.'
            finally:
                model.last_attempt = monotonic()
            results[side] = model.info()
        successes = sum(v['last_auto_train_status'] == 'success' for v in results.values())
        return {'success': successes == len(results), 'partial': 0 < successes < len(results),
                'compartments': results}
    finally:
        training_lock.release()
