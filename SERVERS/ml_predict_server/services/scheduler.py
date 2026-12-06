import asyncio
from contextlib import asynccontextmanager
from config.settings import log
from services.backend import settings
from services.ml import train

async def scheduler():
    last=None
    while True:
        try:
            s=await asyncio.to_thread(settings)
            interval=s['autoTrainIntervalMinutes']*60
            now=asyncio.get_running_loop().time()
            if last is None or now-last>=interval:
                last=now
                await asyncio.to_thread(train,'automatic')
        except Exception: log.exception('Automatic training/settings failed')
        await asyncio.sleep(30)


@asynccontextmanager
async def lifespan(app):
    task=asyncio.create_task(scheduler())
    yield
    task.cancel()
    try: await task
    except asyncio.CancelledError: pass


