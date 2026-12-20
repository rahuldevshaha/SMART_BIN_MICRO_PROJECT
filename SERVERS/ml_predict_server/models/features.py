"""Daily growth forecast with an optional learned pickup delay."""
import numpy as np
from sklearn.ensemble import RandomForestRegressor
from config.settings import HORIZONS

DAY = 1440


def pairs(t, h):
    i = np.arange(5, len(t))
    j = np.searchsorted(t, t[i] + h)
    valid = j < len(t)
    i, j = i[valid], j[valid]
    near = t[j] - t[i] - h <= min(2, h / 4)
    return i[near], j[near]


def cycles(t, f):
    # Never interpret a large collection drop or an outage as a filling rate.
    return np.cumsum(np.r_[0, (np.diff(f) <= -10) | (np.diff(t) > 30)])


def clock(minutes):
    phase = 2 * np.pi * (minutes % DAY) / DAY
    return np.column_stack((np.sin(phase), np.cos(phase)))


def learn(t, f, supported):
    groups = cycles(t, f)
    for h in sorted(supported, key=lambda x: abs(x - 15)):
        i, j = pairs(t, h)
        valid = (groups[i] == groups[j]) & (f[i] < 100)
        if valid.sum() >= 20:
            break
    else:
        raise ValueError('Need 20 timed pairs without pickups or long gaps')
    i, j = i[valid], j[valid]
    rate = (f[j] - f[i]) / (t[j] - t[i])
    # Keep signed changes while fitting to avoid turning sensor noise into growth.
    forest = RandomForestRegressor(n_estimators=60, max_depth=6,
        min_samples_leaf=max(10, len(i)//60), n_jobs=1, random_state=42)
    forest.fit(clock((t[i]+t[j])/2), rate)
    profile = forest.predict(clock(np.arange(DAY) + .5))
    # Shrink hours with little coverage toward the overall mean.
    hour = ((t[i]+t[j])/120).astype(int) % 24
    weight = np.repeat(np.minimum(1., np.bincount(hour, minlength=24)/60), 60)
    profile = np.maximum(0, weight*profile + (1-weight)*rate.mean())
    return np.r_[0., np.cumsum(np.tile(profile, 2))], int(len(i)), h


def recent(t, f):
    # Each origin uses only its preceding 30 minutes and at most 50 samples.
    groups = cycles(t, f)
    rates = np.zeros(len(t))
    weights = np.zeros(len(t))
    for k in range(5, len(t)):
        start = max(k-49, np.searchsorted(t, t[k]-30), np.searchsorted(groups, groups[k]))
        if k-start < 5 or t[k]-t[start] < 5:
            continue
        x = t[start:k+1] - t[k]
        x -= x.mean()
        rates[k] = max(0., x @ f[start:k+1] / (x @ x))
        weights[k] = .25 * min(1., (t[k]-t[start])/20)
    return rates, weights


def forecast(profile, t, f, rates, weights, h):
    # Integrate the daily rate over this horizon. Recent evidence decays with time.
    start = np.floor(t).astype(int) % DAY
    short = np.minimum(h, 30)
    gain = profile[start+h] - profile[start]
    adjustment = weights*(short*rates - (profile[start+short] - profile[start]))
    return np.clip(f + gain + adjustment, 0, 100)


def pickup_pattern(t, f):
    waits, levels = [], []
    for j in np.flatnonzero((np.diff(f) < -50) & (np.diff(t) <= 5) & (f[:-1] >= 100)):
        k = j
        while k and f[k-1] >= 100 and t[k]-t[k-1] <= 5:
            k -= 1
        waits.append(t[j+1]-t[k])
        levels.append(f[j+1])
    if len(waits) < 3:
        return None
    return int(np.ceil(np.median(waits))), float(np.median(levels))


def project(profile, pickup, t, f, rates, weights, h):
    result = forecast(profile, t, f, rates, weights, h)
    if not pickup or h <= pickup[0]:
        return result
    wait, residual = pickup
    # Only model a pickup if projected capacity is reached before the delay.
    mask = forecast(profile, t, f, rates, weights, h-wait) >= 100
    if not mask.any():
        return result
    args = [a[mask] for a in (t, f, rates, weights)]
    lo = np.zeros(len(args[0]), dtype=int)
    hi = lo + h-wait
    while np.any(lo < hi):
        mid = (lo+hi)//2
        hit = forecast(profile, *args, mid) >= 100
        hi = np.where(hit, mid, hi)
        lo = np.where(hit, lo, mid+1)
    reset = lo + wait
    result[mask] = forecast(profile, args[0]+reset, residual, 0., 0., h-reset)
    return result


def evaluate(t, f):
    cut = int(.8*len(t))
    intervals = {h: pairs(t, h) for h in HORIZONS}
    supported = [h for h, (_, j) in intervals.items() if (j < cut).sum() >= 20]
    profile, _, _ = learn(t[:cut], f[:cut], supported)
    rates, weights = recent(t, f)
    pickup = pickup_pattern(t[:cut], f[:cut])
    scores = {}
    errors = []
    for h in supported:
        i, j = intervals[h]
        test = i >= cut
        i, j = i[test], j[test]
        if not len(i):
            continue
        p = project(profile, pickup, t[i], f[i], rates[i], weights[i], h)
        err = np.abs(p - f[j])
        # Include pickups in evaluation, just as in the previous release.
        errors.append(err)
        scores[str(h)] = dict(mae=round(float(err.mean()), 3), count=len(i))
    if sum(map(len, errors)) < 5:
        raise ValueError('Need at least five later test pairs')
    err = np.concatenate(errors)
    return supported, scores, len(err), round(float(err.mean()), 3)
