from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.config.setting import settings
from app.modules.system.inquiry.schema import InquiryCreate, InquiryUpdate


def payload(**changes):
    return {"request_id": str(uuid4()), "message": "需要了解供应链自动化", "contact": "e2e_contact@example.com", "source_path": "/products/agents/", **changes}


@pytest.mark.parametrize(
    "field,value",
    [
        ("message", ""),
        ("message", "    "),
        ("message", "abcd"),
        ("message", "a" * 2001),
        ("contact", ""),
        ("contact", "ab"),
        ("contact", "a" * 201),
        ("contact", "abc\r\nBcc: victim@example.com"),
        ("source_path", "https://evil.example/"),
        ("source_path", "//evil.example/"),
        ("source_path", "/?secret=hello"),
        ("request_id", "invalid"),
        ("website", "spam"),
    ],
)
def test_reject_invalid_input(field, value):
    with pytest.raises(ValidationError):
        InquiryCreate(**payload(**{field: value}))


@pytest.mark.parametrize("size", [5, 6, 1999, 2000])
def test_message_boundaries(size):
    assert len(InquiryCreate(**payload(message="a" * size)).message) == size


def test_trim_and_forbid_unknown_fields():
    assert InquiryCreate(**payload(contact="  wx_abc  ")).contact == "wx_abc"
    with pytest.raises(ValidationError):
        InquiryCreate(**payload(status="closed"))


def test_status_and_note_validation():
    for status in ["pending", "following", "closed"]:
        assert InquiryUpdate(status=status, note="跟进").status == status
    with pytest.raises(ValidationError):
        InquiryUpdate(status="sent")
    with pytest.raises(ValidationError):
        InquiryUpdate(status="pending", note="x" * 2001)


@pytest.fixture
def intake(test_client, monkeypatch):
    monkeypatch.setattr(test_client.app.state.redis, "eval", AsyncMock(return_value=1))
    monkeypatch.setattr(settings, "INQUIRY_SMTP_HOST", "")
    return test_client


def test_submission_idempotency_and_management(intake, auth_headers):
    body = payload()
    first = intake.post("/public/inquiries", json=body)
    assert first.status_code == 200, first.text
    assert set(first.json()["data"]) == {"receipt"}
    again = intake.post("/public/inquiries", json=body)
    assert again.json()["data"] == first.json()["data"]
    changed = intake.post("/public/inquiries", json={**body, "message": "另一个不同的需求"})
    assert changed.status_code == 409
    listing = intake.get("/system/inquiry/list", headers=auth_headers)
    assert listing.status_code == 200, listing.text
    rows = [row for row in listing.json()["data"]["items"] if row["uuid"] == first.json()["data"]["receipt"]]
    assert len(rows) == 1
    row = rows[0]
    assert row["notification_status"] == "not_configured"
    result = intake.put(f"/system/inquiry/{row['id']}", headers=auth_headers, json={"status": "following", "note": "e2e 已联系"})
    assert result.status_code == 200, result.text
    assert result.json()["data"]["status"] == "following"
    assert intake.post(f"/system/inquiry/{row['id']}/notify", headers=auth_headers).status_code == 503


def test_anonymous_cannot_read_or_manage(intake):
    assert intake.get("/system/inquiry/list").status_code in (401, 403)
    assert intake.put("/system/inquiry/1", json={"status": "closed"}).status_code in (401, 403)
    assert intake.post("/system/inquiry/1/notify").status_code in (401, 403)


def test_rate_limit_and_redis_failure(intake, monkeypatch):
    monkeypatch.setattr(intake.app.state.redis, "eval", AsyncMock(return_value=999))
    assert intake.post("/public/inquiries", json=payload()).status_code == 429
    monkeypatch.setattr(intake.app.state.redis, "eval", AsyncMock(side_effect=ConnectionError("offline")))
    assert intake.post("/public/inquiries", json=payload()).status_code == 503


def test_email_failure_preserves_record(intake, auth_headers, monkeypatch):
    from app.modules.system.inquiry import notification
    from app.modules.system.inquiry.mail_config import MailConfigInput

    monkeypatch.setattr(
        notification,
        "read_config",
        AsyncMock(return_value=MailConfigInput(enabled=True, host="smtp.example.com", username="sender@example.com", password="test-only", recipient="receiver@example.com")),
    )

    def fail(*args):
        raise RuntimeError("smtp-private-secret")

    monkeypatch.setattr(notification, "send_email", fail)
    response = intake.post("/public/inquiries", json=payload())
    assert response.status_code == 200
    rows = intake.get("/system/inquiry/list", headers=auth_headers).json()["data"]["items"]
    row = next(row for row in rows if row["uuid"] == response.json()["data"]["receipt"])
    assert row["notification_status"] == "failed"
    assert "smtp-private-secret" not in row["notification_error"]


def test_unprivileged_user_cannot_read_update_or_notify(intake):
    from types import SimpleNamespace

    from app.core.dependencies import get_current_user

    intake.app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(user=SimpleNamespace(id=999, is_superuser=False), permissions=[])
    try:
        assert intake.get("/system/inquiry/list").status_code == 403
        assert intake.put("/system/inquiry/1", json={"status": "closed"}).status_code == 403
        assert intake.post("/system/inquiry/1/notify").status_code == 403
    finally:
        intake.app.dependency_overrides.pop(get_current_user, None)


def test_notification_success_does_not_resend_on_duplicate(intake, auth_headers, monkeypatch):
    from app.modules.system.inquiry import notification
    from app.modules.system.inquiry.mail_config import MailConfigInput

    monkeypatch.setattr(
        notification,
        "read_config",
        AsyncMock(return_value=MailConfigInput(enabled=True, host="smtp.example.com", username="sender@example.com", password="test-only", recipient="receiver@example.com")),
    )
    monkeypatch.setattr(notification, "send_email", lambda *args: None)
    body = payload()
    response = intake.post("/public/inquiries", json=body)
    intake.post("/public/inquiries", json=body)
    rows = intake.get("/system/inquiry/list", headers=auth_headers).json()["data"]["items"]
    row = next(row for row in rows if row["uuid"] == response.json()["data"]["receipt"])
    assert row["notification_status"] == "sent"
    assert row["notification_attempts"] == 1


def test_upgrade_creates_inquiry_schema_and_admin_menu():
    import importlib.util
    from pathlib import Path

    import sqlalchemy as sa
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    from app.core.base_model import MappedBase
    from app.modules.system.role.model import RoleModel

    migration = Path(__file__).parents[1] / "app/alembic/versions/2026_12_06_website_inquiry.py"
    spec = importlib.util.spec_from_file_location("inquiry_migration", migration)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        MappedBase.metadata.create_all(connection, tables=[t for t in MappedBase.metadata.sorted_tables if t.name != "sys_inquiry"])
        connection.execute(RoleModel.__table__.insert().values(name="test admin", code="ADMIN"))
        with Operations.context(MigrationContext.configure(connection)):
            module.upgrade()
        context = MigrationContext.configure(connection, opts={"include_object": lambda obj, name, type_, reflected, compare_to: name == "sys_inquiry" if type_ == "table" else True})
        changes = compare_metadata(context, MappedBase.metadata)
        assert not changes, changes
        assert connection.scalar(sa.text("SELECT COUNT(*) FROM sys_menu WHERE route_name='WebsiteInquiry'")) == 1
        assert connection.scalar(sa.text("SELECT COUNT(*) FROM sys_role_menus")) == 4
        assert connection.scalar(sa.text("SELECT parent_id FROM sys_menu WHERE route_name='WebsiteInquiry'")) is not None
    engine.dispose()


def test_rejected_ip_does_not_consume_global_quota():
    import asyncio
    from unittest.mock import AsyncMock

    from fastapi import HTTPException

    from app.modules.system.inquiry.service import check_rate

    redis = AsyncMock()
    redis.eval.return_value = 999
    with pytest.raises(HTTPException) as error:
        asyncio.run(check_rate(redis, "127.0.0.1"))
    assert error.value.status_code == 429
    assert redis.eval.await_count == 1
    assert redis.eval.call_args.args[2] != "inquiry:rate:global"


def test_inquiry_routes_do_not_copy_private_data_to_operation_log():
    from app.core.router_class import OperationLogRoute
    from app.modules.system.inquiry.controller import InquiryRouter, PublicInquiryRouter

    assert all(not isinstance(route, OperationLogRoute) for router in (InquiryRouter, PublicInquiryRouter) for route in router.routes)
