from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError

from app.modules.system.inquiry.mail_config import MailConfigInput


def config(**changes):
    return {
        "enabled": True,
        "host": "smtp.example.com",
        "port": 465,
        "security": "ssl",
        "username": "sender@example.com",
        "password": "unit-only-smtp-secret",
        "recipient": "receiver@example.com",
        **changes,
    }


@pytest.mark.parametrize(
    "changes", [{"host": "https://smtp.example.com"}, {"host": "host\nBcc:x"}, {"port": 0}, {"port": 65536}, {"security": "none"}, {"recipient": "a@example.com\nBcc: x@example.com"}]
)
def test_invalid_mail_config(changes):
    with pytest.raises(ValidationError):
        MailConfigInput(**config(**changes))


def test_password_not_in_model_representation():
    assert "unit-only-smtp-secret" not in repr(MailConfigInput(**config()))


@pytest.mark.parametrize("security,port", [("ssl", 465), ("starttls", 587)])
def test_connection_authenticates_over_tls_without_sending(monkeypatch, security, port):
    from unittest.mock import MagicMock

    from app.modules.system.inquiry import mail_config

    client = MagicMock()
    client.__enter__.return_value = client
    factory = MagicMock(return_value=client)
    monkeypatch.setattr(mail_config.smtplib, "SMTP_SSL" if security == "ssl" else "SMTP", factory)
    mail_config.check_connection(MailConfigInput(**config(security=security, port=port)))
    client.login.assert_called_once_with("sender@example.com", "unit-only-smtp-secret")
    assert client.starttls.call_count == (1 if security == "starttls" else 0)
    client.send_message.assert_not_called()


def test_mail_config_migration_matches_model_and_adds_permission():
    import importlib.util
    from pathlib import Path

    import sqlalchemy as sa
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    from app.core.base_model import MappedBase
    from app.modules.system.menu.model import MenuModel
    from app.modules.system.role.model import RoleModel

    spec = importlib.util.spec_from_file_location("smtp_migration", Path(__file__).parents[1] / "app/alembic/versions/2026_12_06_inquiry_mail_config.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        MappedBase.metadata.create_all(connection, tables=[t for t in MappedBase.metadata.sorted_tables if t.name != "sys_inquiry_mail_config"])
        connection.execute(MenuModel.__table__.insert().values(name="官网咨询", title="官网咨询", type=2, route_name="WebsiteInquiry"))
        connection.execute(RoleModel.__table__.insert().values(name="test admin", code="ADMIN"))
        with Operations.context(MigrationContext.configure(connection)):
            module.upgrade()
        context = MigrationContext.configure(connection, opts={"include_object": lambda obj, name, type_, reflected, compare_to: name == "sys_inquiry_mail_config" if type_ == "table" else True})
        assert not compare_metadata(context, MappedBase.metadata)
        assert connection.scalar(sa.text("SELECT COUNT(*) FROM sys_menu WHERE permission='module_system:inquiry:config'")) == 1
        assert connection.scalar(sa.text("SELECT COUNT(*) FROM sys_role_menus")) == 1
        assert connection.scalar(sa.text("SELECT encrypted_settings FROM sys_inquiry_mail_config WHERE id=1")) == ""
    engine.dispose()


def test_configuration_permissions(test_client):
    from types import SimpleNamespace

    from app.core.dependencies import get_current_user

    path = "/system/inquiry/mail-config"
    for method, suffix in [("GET", ""), ("PUT", ""), ("POST", "/test")]:
        assert test_client.request(method, path + suffix, json=config() if method == "PUT" else None).status_code in (401, 403)
    test_client.app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(user=SimpleNamespace(id=999, is_superuser=False), permissions=["module_system:inquiry:query"])
    try:
        for method, suffix in [("GET", ""), ("PUT", ""), ("POST", "/test")]:
            assert test_client.request(method, path + suffix, json=config() if method == "PUT" else None).status_code == 403
    finally:
        test_client.app.dependency_overrides.pop(get_current_user, None)


def test_invalid_config_never_echoes_or_logs_password(test_client, auth_headers, monkeypatch):
    from unittest.mock import MagicMock

    from app.core import exceptions

    error_log = MagicMock()
    monkeypatch.setattr(exceptions.logger, "error", error_log)
    for body in [config(host=""), config(clear_password=True), config(password="sensitive-authorization-code" * 30)]:
        response = test_client.put("/system/inquiry/mail-config", headers=auth_headers, json=body)
        assert response.status_code == 422
        assert body["password"] not in response.text
        assert body["password"] not in str(error_log.call_args_list)


def test_encrypted_save_keep_clear_and_immediate_delivery(test_client, auth_headers, monkeypatch):
    import asyncio
    from uuid import uuid4

    from sqlalchemy import delete, select

    from app.core.database import async_db_session
    from app.modules.system.inquiry import mail_config, notification
    from app.modules.system.inquiry.model import InquiryMailConfigModel

    path = "/system/inquiry/mail-config"
    monkeypatch.setattr(test_client.app.state.redis, "eval", AsyncMock(return_value=1))
    sent = []
    monkeypatch.setattr(notification, "send_email", lambda *args: sent.append(args))
    try:
        saved = test_client.put(path, headers=auth_headers, json=config())
        assert saved.status_code == 200, saved.text
        assert "unit-only-smtp-secret" not in saved.text
        assert saved.json()["data"]["password_configured"] is True
        assert "password" not in test_client.get(path, headers=auth_headers).json()["data"]

        async def ciphertext():
            async with async_db_session() as db:
                return (await db.scalar(select(InquiryMailConfigModel))).encrypted_settings

        cipher = asyncio.run(ciphertext())
        assert cipher.startswith("gAAAAA") and "unit-only-smtp-secret" not in cipher
        kept = test_client.put(path, headers=auth_headers, json=config(password="", recipient="other@example.com"))
        assert kept.status_code == 200, kept.text
        result = test_client.post("/public/inquiries", json={"request_id": str(uuid4()), "message": "配置生效验收测试", "contact": "test@example.invalid"})
        assert result.status_code == 200
        assert len(sent) == 1
        assert sent[0][-1].password.get_secret_value() == "unit-only-smtp-secret"
        assert str(sent[0][-1].recipient) == "other@example.com"
        monkeypatch.setattr(mail_config, "check_connection", lambda cfg: None)
        assert test_client.post(path + "/test", headers=auth_headers).status_code == 200

        def fail(cfg):
            raise RuntimeError("unit-only-smtp-secret")

        monkeypatch.setattr(mail_config, "check_connection", fail)
        failed = test_client.post(path + "/test", headers=auth_headers)
        assert failed.status_code == 502 and "unit-only-smtp-secret" not in failed.text
        cleared = test_client.put(path, headers=auth_headers, json=config(enabled=False, password="", clear_password=True))
        assert cleared.status_code == 200 and cleared.json()["data"]["password_configured"] is False
        assert test_client.get("/system/inquiry/list", headers=auth_headers).json()["data"]["mail_configured"] is False
    finally:

        async def cleanup():
            async with async_db_session() as db, db.begin():
                await db.execute(delete(InquiryMailConfigModel))

        asyncio.run(cleanup())
