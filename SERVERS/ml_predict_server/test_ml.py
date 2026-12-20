"""Offline checks using synthetic backend responses and real random forests."""
import unittest
from datetime import datetime, timezone, timedelta
from unittest.mock import patch
from fastapi.testclient import TestClient
from main import app
from services import ml, backend

class Tests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.cfg = dict(systemEnabled=True, predictionHorizonMinutes=5,
                        alertThreshold=90, autoTrainIntervalMinutes=60)
        self.count = {'dry': 110, 'wet': 110}
        self.full = False
        self.pages = []
        for p in [patch.object(backend, 'fetch', self.fetch),
                  patch.object(ml, 'models', {s: ml.Compartment(s) for s in self.count})]:
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(self.client.close)

    def fetch(self, path, **kw):
        if path == '/api/settings':
            return {'data': self.cfg}
        side = kw['type']
        self.assertEqual(kw['binId'], 'BIN-01')
        limit, page = kw['limit'], kw['page']
        self.pages.append(page)
        top = self.count[side] - (page - 1)*limit
        rows = []
        for i in range(top-1, max(0, top-limit)-1, -1):
            fill = (10 if side == 'dry' else 70) + i/10
            if self.full and side == 'wet' and i == self.count[side]-1:
                fill = 100
            stamp = datetime(2026,1,1,tzinfo=timezone.utc) + timedelta(minutes=i)
            row = dict(type=side, binId='BIN-01', createdAt=stamp.isoformat(),
                       distanceCm=40-0.37*fill, fillLevel=fill)
            rows.extend([dict(row, type=None, fillLevel=98),dict(row, binId='BIN-02',fillLevel=99),row])
        return {'data':rows,'pagination':{'hasMore':top>limit}}

    def test_separate_forecasts(self):
        self.assertTrue(self.client.post('/train').json()['success'])
        dry = self.client.get('/predict?type=dry').json()
        wet = self.client.get('/predict?type=wet&horizon_minutes=3').json()
        self.assertEqual(dry['prediction_horizon_minutes'],5)
        self.assertEqual(wet['prediction_horizon_minutes'],3)
        self.assertEqual(dry['current_fill_level'],20.9)
        self.assertEqual(wet['current_fill_level'],80.9)
        self.assertLess(dry['predicted_fill_level'],30)
        self.assertGreater(wet['predicted_fill_level'],65)
        self.assertEqual(self.client.get('/model-info?type=wet').json()['type'],'wet')
        self.full = True
        self.assertEqual(self.client.get('/predict?type=wet').json()['estimated_minutes_to_full'],0)
        self.assertFalse(self.client.get('/predict?type=dry').json()['is_full'])
        self.assertEqual(self.client.get('/predict?type=other').status_code,422)
        self.assertEqual(self.client.get('/predict?type=wet&horizon_minutes=1440').status_code,422)
        self.cfg['systemEnabled'] = False
        self.assertEqual(self.client.get('/predict?type=dry').status_code,409)

    def test_time_and_staleness(self):
        self.client.post('/train?type=dry')
        short = ml.models['dry'].predict(5)
        long = ml.models['dry'].predict(30)
        self.assertLess(short['predicted_fill_level'], long['predicted_fill_level'])
        self.assertTrue(short['stale_reading'])
        self.assertIsNone(short['estimated_full_time'])

    def test_no_artificial_growth_and_pickup(self):
        import numpy as np
        from models.features import project
        args = (np.array([60.]), np.array([94.]), np.zeros(1), np.zeros(1))
        flat = np.zeros(2881)
        rising = np.arange(2881)*.5
        self.assertEqual(project(flat, None, *args, 30)[0],94.)
        self.assertEqual(project(rising, (10, 3.), *args, 15)[0],100.)
        self.assertEqual(project(rising, (10, 3.), *args, 30)[0],7.)

    def test_partial(self):
        self.count['wet'] = 0
        self.assertTrue(self.client.post('/train').json()['partial'])
        self.assertEqual(self.client.get('/predict?type=dry').status_code,200)
        self.assertEqual(self.client.get('/predict?type=wet').status_code,409)
        self.assertFalse(ml.models['dry'].due(3600))
        ml.models['wet'].last_attempt -= 61
        self.assertTrue(ml.models['wet'].due(3600))
        self.count['wet'] = 110
        self.assertTrue(self.client.post('/train?type=wet').json()['success'])
        self.assertTrue(self.client.get('/health').json()['model_trained'])

    def test_startup(self):
        import time
        with TestClient(app) as client:
            for _ in range(200):
                if ml.models['wet'].last_attempt is not None:
                    break
                time.sleep(.05)
            status = client.get('/health').json()
            self.assertTrue(status['model_trained'])
            for info in status['compartments'].values():
                self.assertEqual(info['training_source'], 'automatic')

    def test_pages(self):
        self.count['dry'] = 510
        self.assertEqual(len(backend.readings('dry')[0]),510)
        self.assertEqual(self.pages,[1,2])

if __name__ == '__main__':
    unittest.main()
