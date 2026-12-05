"""Login timestamps must stay correct on hosts using Asia/Shanghai."""
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.modules.system.user import crud
from app.core.validator import to_local_datetime


async def test_login_persists_utc_instead_of_host_wall_clock(monkeypatch):
    class ShanghaiClock(datetime):
        @classmethod
        def now(cls, tz=None):
            instant = datetime(2026, 12, 5, 1, 30, tzinfo=UTC)
            return instant.astimezone(tz) if tz else datetime(2026, 12, 5, 9, 30)

    monkeypatch.setattr(crud, "datetime", ShanghaiClock)
    user = SimpleNamespace(last_login=None)
    service = crud.UserCRUD.__new__(crud.UserCRUD)
    service.db = SimpleNamespace(get=AsyncMock(return_value=user), flush=AsyncMock())
    result = await service.update_last_login(1)
    assert result is user
    # MySQL stores DateTime without timezone metadata: persist UTC wall time.
    assert user.last_login.replace(tzinfo=None) == datetime(2026, 12, 5, 1, 30)
    assert to_local_datetime(user.last_login).strftime("%Y-%m-%d %H:%M:%S") == "2026-12-05 09:30:00"
