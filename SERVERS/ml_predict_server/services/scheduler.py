import asyncio
from contextlib import asynccontextmanager
from config.settings import log
from services.backend import settings
from services.ml import models, train


async def scheduler():
    while True:
        try:
            config = await asyncio.to_thread(settings)
            if config['systemEnabled']:
                interval = config['autoTrainIntervalMinutes'] * 60
                due = [side for side, model in models.items() if model.due(interval)]
                if due:
                    await asyncio.to_thread(train, due, 'automatic', config)
        except Exception as exc:
            log.warning('Automatic training delayed: %s', exc)
        await asyncio.sleep(30)


@asynccontextmanager
async def lifespan(app):
    task = asyncio.create_task(scheduler())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
