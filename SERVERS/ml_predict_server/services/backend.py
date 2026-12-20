from datetime import datetime, timezone
import numpy as np
import httpx
from fastapi import HTTPException
from config.settings import BASE, BIN


def fetch(path, **params):
    try:
        response = httpx.get(BASE + path, params=params, timeout=httpx.Timeout(30, connect=5))
        response.raise_for_status()
        body = response.json()
        if not isinstance(body, dict) or not body.get('success') or 'data' not in body:
            raise ValueError()
        return body
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(503, 'Backend API unavailable or invalid response') from exc


def settings():
    data = fetch('/api/settings')['data']
    keys = ('systemEnabled', 'predictionHorizonMinutes', 'autoTrainIntervalMinutes', 'alertThreshold')
    if not isinstance(data, dict) or not all(k in data for k in keys):
        raise HTTPException(503, 'Invalid backend settings')
    return data


def readings(side, max_rows=5000):
    points = {}
    limit = min(500, max_rows)
    for page in range(1, (max_rows + limit - 1)//limit + 1):
        body = fetch('/api/readings', binId=BIN, type=side, page=page, limit=limit, sort='desc')
        if not isinstance(body['data'], list):
            raise HTTPException(503, 'Invalid readings response')
        for row in body['data']:
            if not isinstance(row, dict) or row.get('binId') != BIN or row.get('type') != side:
                continue
            try:
                stamp = datetime.fromisoformat(row['createdAt'].replace('Z', '+00:00'))
                if stamp.tzinfo is None:
                    continue
                fill, dist = float(row['fillLevel']), float(row['distanceCm'])
                if 0 <= fill <= 100 and 0 <= dist < float('inf'):
                    points.setdefault(stamp.astimezone(timezone.utc), (fill, dist))
            except (KeyError, ValueError, TypeError, AttributeError, OverflowError):
                continue
        if not body.get('pagination', {}).get('hasMore') or len(points) >= max_rows:
            break
    stamps = sorted(points)[-max_rows:]
    t = np.array([s.timestamp()/60 for s in stamps])
    f = np.array([points[s][0] for s in stamps])
    d = np.array([points[s][1] for s in stamps])
    return t, f, d, stamps[-1] if stamps else None
