import numpy as np
import pandas as pd
import requests
from fastapi import HTTPException
from config.settings import BASE, BIN

def fetch(path, **params):
    try:
        r = requests.get(BASE + path, params=params, timeout=30)
        r.raise_for_status()
        body = r.json()
        if not body.get('success'):
            raise ValueError('Unsuccessful backend response')
        return body
    except (requests.RequestException, ValueError) as exc:
        raise HTTPException(503, 'Backend API unavailable or invalid response') from exc


def settings():
    return fetch('/api/settings')['data']


def readings(max_rows=5000):
    rows = []
    for page in range(1, (max_rows + 499)//500 + 1):
        body = fetch('/api/readings', binId=BIN, page=page, limit=min(500,max_rows), sort='desc')
        rows.extend(body['data'])
        if not body['pagination']['hasMore'] or len(rows)>=max_rows:
            break
    df = pd.DataFrame(rows)
    cols = ['createdAt','fillLevel','distanceCm']
    if not set(cols).issubset(df.columns):
        raise HTTPException(422, 'No usable readings')
    df['createdAt'] = pd.to_datetime(df.createdAt, utc=True, errors='coerce')
    for c in cols[1:]: df[c] = pd.to_numeric(df[c], errors='coerce')
    df = df.dropna(subset=cols).sort_values('createdAt').drop_duplicates('createdAt')
    df = df[np.isfinite(df.distanceCm) & df.fillLevel.between(0,100) & (df.distanceCm>=0)]
    return df.reset_index(drop=True)


