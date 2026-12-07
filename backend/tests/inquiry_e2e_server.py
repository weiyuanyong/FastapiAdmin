"""Loopback-only E2E harness: actual app/routes and temporary SQLite, isolated Redis test double.

Run from backend: python -m uvicorn tests.inquiry_e2e_server:app --host 127.0.0.1 --port 8009
Never use this harness for deployment. It uses the test admin credentials.
"""

import importlib.util
import os
from contextlib import asynccontextmanager
from pathlib import Path
from unittest.mock import AsyncMock

os.environ["TEST_DB_TYPE"] = "sqlite"  # Never inherit a developer's external test database.
spec = importlib.util.spec_from_file_location("inquiry_e2e_conftest", Path(__file__).with_name("conftest.py"))
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)

from app.config.setting import settings  # noqa: E402
from app.core.database import async_engine  # noqa: E402
from app.modules.system.auth import service as auth_service  # noqa: E402

# Login logging opens a second writer while login owns a transaction; SQLite
# cannot run those concurrently. Keep authentication real, omit unrelated audit I/O.
auth_service._write_login_log = AsyncMock()
settings.OPERATION_RECORD_METHOD = []

settings.INQUIRY_SMTP_HOST = ""
settings.INQUIRY_SMTP_PASSWORD = ""
counts = {}


async def rate_eval(script, number, key, ttl):
    counts[key] = counts.get(key, 0) + 1
    return counts[key]


fixture._mock_redis.eval = AsyncMock(side_effect=rate_eval)
app = fixture._app
original = app.router.lifespan_context


@asynccontextmanager
async def lifespan(application):
    try:
        async with original(application):
            yield
    finally:
        await async_engine.dispose()
        Path(fixture._TEST_DB_PATH).unlink(missing_ok=True)


app.router.lifespan_context = lifespan
