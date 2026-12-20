import numpy as np

THRESHOLD = 100.0
MAX_ETA_MINUTES = 1440


def growth_eta(t, f):
    """Conservative trend extrapolation in percentage points per minute."""
    if f[-1] >= THRESHOLD:
        return 0
    # Use only recent readings, after the last substantial emptying event.
    start = int(np.searchsorted(t, t[-1] - 30))
    drops = np.flatnonzero(np.diff(f[start:]) <= -10)
    if len(drops):
        start += int(drops[-1]) + 1
    x = t[start:] - t[-1]
    y = f[start:]
    if len(x) < 6 or x[-1] - x[0] < 0.25:
        return None
    # Avoid extrapolating across long gaps between historical and live data.
    if np.max(np.diff(x)) > 5:
        return None
    slope, intercept = np.polyfit(x, y, 1)
    residual = np.sum((y - (slope*x + intercept))**2)
    total = np.sum((y - y.mean())**2)
    if total <= 0 or slope < 0.05 or y[-1]-y[0] < 2 or 1-residual/total < 0.5:
        return None
    eta = (THRESHOLD - y[-1])/slope
    return int(np.ceil(eta)) if 0 < eta <= MAX_ETA_MINUTES else None


def forecast_eta(current, predicted, horizon):
    """Experimental linear extrapolation of positive model forecast growth."""
    if current >= THRESHOLD:
        return 0
    if not np.isfinite([current, predicted, horizon]).all() or horizon <= 0:
        return None
    slope = (predicted - current) / horizon
    if slope <= 0:
        return None
    eta = (THRESHOLD - current) / slope
    return int(np.ceil(eta)) if 0 < eta <= MAX_ETA_MINUTES else None


def historical_rate(t, f):
    """Time-weighted net filling rate, including observed idle periods.

    Split at collection events and unobserved gaps; never treat either as
    ordinary filling time. Require at least 30 observed minutes and three
    distinct growth windows before extrapolating.
    """
    elapsed = growth = 0.0
    active = 0
    cuts = np.flatnonzero((np.diff(t) > 5) | (np.diff(f) <= -10)) + 1
    for indices in np.split(np.arange(len(t)), cuts):
        if len(indices) < 2:
            continue
        x, y = t[indices], f[indices]
        i = 0
        while i < len(x)-1:
            j = min(int(np.searchsorted(x, x[i]+10)), len(x)-1)
            dt = x[j]-x[i]
            if dt >= 5:
                delta = float(y[j]-y[i])
                elapsed += dt
                growth += delta
                active += int(delta >= 2)
            i = j
    if elapsed < 30 or active < 3 or growth <= 0:
        return None
    return float(growth/elapsed)


def historical_eta(current, rate):
    if rate is None or not np.isfinite(rate) or rate <= 0: return None
    eta = (THRESHOLD-current)/rate
    return int(np.ceil(eta)) if 0 < eta <= MAX_ETA_MINUTES else None


def cached_eta(cache, stamp, current, recent_fill):
    if cache is None: return None
    saved, target, previous_fill = cache
    age = (stamp-saved).total_seconds()/60
    remaining = (target-stamp).total_seconds()/60
    if not 0 <= age <= 5 or remaining <= 0 or abs(current-previous_fill)>=10 or np.any(np.diff(recent_fill)<=-10): return None
    return int(np.ceil(remaining))


def smooth_target(previous, stamp, target, current, previous_fill):
    """Weighted moving average of absolute ETA timestamps, not countdowns."""
    if previous is None or abs(current-previous_fill)>=10 or previous<=stamp:
        return target
    return previous + (target-previous)*0.25
