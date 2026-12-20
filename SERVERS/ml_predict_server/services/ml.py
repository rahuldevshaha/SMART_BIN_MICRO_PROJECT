from datetime import datetime, timezone, timedelta
from threading import Lock
from time import monotonic
import numpy as np
from fastapi import HTTPException
from config.settings import BIN, log
from services.backend import readings, settings
from models.features import evaluate, learn, recent, forecast, DAY, pickup_pattern, project

THRESHOLD = 100.0
training_lock = Lock()


class Compartment:
    def __init__(self, side):
        self.side = side
        self.state = None
        self.status = 'waiting'
        self.reason = None
        self.last_attempt = None

    def due(self, interval):
        if self.status in ('waiting_for_data', 'failed'):
            interval = min(interval, 60)
        return self.last_attempt is None or monotonic() - self.last_attempt >= interval

    def info(self):
        state = self.state
        return {**(state[1] if state else {'trained': False}), 'type': self.side,
                'binId': BIN, 'last_auto_train_status': self.status, 'detail': self.reason}

    def fit(self, source):
        t, f, _, stamp = readings(self.side)
        try:
            supported, scores, n_test, mae = evaluate(t, f)
            profile, n, interval = learn(t, f, supported)
        except ValueError as exc:
            raise HTTPException(422, f'{self.side}: {len(t)} readings. {exc}') from exc
        meta = {'trained': True, 'type': self.side, 'binId': BIN, 'readings_used': len(t),
                'training_sequences': n, 'test_sequences': n_test,
                'rate_window_minutes': interval, 'supported_horizons': supported,
                'test_mae_percentage_points': mae, 'by_horizon': scores,
                'trained_at': datetime.now(timezone.utc).isoformat(), 'training_source': source,
                'trained_through': stamp.isoformat()}
        pickup = pickup_pattern(t, f)
        meta['typical_pickup_delay_minutes'] = pickup[0] if pickup else None
        self.state = (profile, meta, pickup)

    def predict(self, horizon_minutes):
        snapshot = self.state
        if snapshot is None:
            raise HTTPException(409, self.reason or f'{self.side}: waiting for initial training')
        s = settings()
        if not s['systemEnabled']:
            raise HTTPException(409, 'System disabled')
        h = horizon_minutes or s['predictionHorizonMinutes']
        profile, meta, pickup = snapshot
        supported = meta['supported_horizons']
        if not min(supported) <= h <= max(supported):
            raise HTTPException(422, f'{self.side}: learned range {min(supported)}-{max(supported)} minutes. Collect more readings or adjust horizon.')
        t, f, _, stamp = readings(self.side, 50)
        if len(t) < 6:
            raise HTTPException(422, f'{self.side}: need six recent readings')
        rates, weights = recent(t, f)
        i = len(t)-1
        grid = np.arange(0, DAY+1)
        path = forecast(profile, t[i], f[i], rates[i], weights[i], grid)
        predicted = project(profile, pickup, t[-1:], f[-1:], rates[-1:], weights[-1:], h)[0]
        pickup_assumed = bool(pickup and h >= pickup[0] and path[h-pickup[0]] >= 100)
        now = datetime.now(timezone.utc)
        age = (now-stamp).total_seconds()/60
        stale = age > 30 or age < -1
        full, target, method = None, None, None
        hits = np.flatnonzero(path >= THRESHOLD)
        if f[i] >= THRESHOLD:
            full, target, method = 0, stamp, 'already_full'
        elif stale:
            method = 'stale_reading'
        elif len(hits):
            minutes = int(hits[0])
            eta = stamp + timedelta(minutes=minutes)
            if eta > now:
                full, target, method = minutes, eta, 'daily_rate_and_recent_trend'
            else:
                method = 'expired_estimate'
        return {'success': True, 'binId': BIN, 'type': self.side,
                'current_fill_level': round(float(f[i]), 2),
                'predicted_fill_level': round(float(predicted), 2), 'prediction_horizon_minutes': h,
                'pickup_assumed': pickup_assumed, 'interpolated_horizon': h not in supported, 'stale_reading': stale,
                'forecast_at': (stamp+timedelta(minutes=h)).isoformat(),
                'estimated_full_time': target.isoformat() if target else None,
                'estimated_minutes_to_full': full, 'eta_method': method,
                'full_estimate_threshold': THRESHOLD, 'reading_timestamp': stamp.isoformat(),
                'alert_threshold': s['alertThreshold'], 'alert': bool(f[i] >= s['alertThreshold']),
                'is_full': bool(f[i] >= THRESHOLD),
                'model_test_mae_percentage_points': meta['test_mae_percentage_points'], 'model': meta,
                'warning': ('Historical reading. ' if stale else '') +
                           'Forecast from latest reading. Pickup timing and ETA are estimates.'}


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
