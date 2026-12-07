import re
import smtplib
import ssl
from contextlib import contextmanager
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.setting import settings
from app.core.database import async_db_session
from app.utils.crypto_util import CryptoUtil

from .model import InquiryMailConfigModel


class MailConfigInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    enabled: bool = False
    host: str = Field(default="", max_length=253)
    port: int = Field(default=465, ge=1, le=65535)
    security: Literal["ssl", "starttls"] = "ssl"
    username: EmailStr | Literal[""] = ""
    password: SecretStr = Field(default=SecretStr(""), max_length=500)
    recipient: EmailStr | Literal[""] = ""
    clear_password: bool = False

    @field_validator("host")
    @classmethod
    def hostname(cls, value: str) -> str:
        if value and not re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?", value):
            raise ValueError("请输入 SMTP 主机名，不包含协议、端口或路径")
        return value

    @model_validator(mode="after")
    def required_fields(self):
        if self.enabled and not all((self.host, self.username, self.recipient)):
            raise ValueError("启用邮件通知需要填写服务器、发件邮箱和收件邮箱")
        if self.clear_password and self.password.get_secret_value():
            raise ValueError("清除授权码时不能同时填写新授权码")
        return self

    @property
    def configured(self) -> bool:
        return self.enabled and all((self.host, self.username, self.password.get_secret_value(), self.recipient))


def environment_config() -> MailConfigInput:
    return MailConfigInput(
        enabled=all((settings.INQUIRY_SMTP_HOST, settings.INQUIRY_SMTP_USER, settings.INQUIRY_SMTP_PASSWORD, settings.INQUIRY_MAIL_TO)),
        host=settings.INQUIRY_SMTP_HOST,
        port=settings.INQUIRY_SMTP_PORT,
        security="ssl" if settings.INQUIRY_SMTP_SSL else "starttls",
        username=settings.INQUIRY_SMTP_USER,
        password=settings.INQUIRY_SMTP_PASSWORD,
        recipient=settings.INQUIRY_MAIL_TO,
    )


async def read_config(db: AsyncSession | None = None) -> MailConfigInput:
    if db is None:
        async with async_db_session() as session:
            return await read_config(session)
    row = await db.get(InquiryMailConfigModel, 1)
    if not row or not row.encrypted_settings:
        return environment_config()
    return MailConfigInput.model_validate_json(CryptoUtil.decrypt(row.encrypted_settings))


def public_config(config: MailConfigInput) -> dict:
    return {**config.model_dump(mode="json", exclude={"password", "clear_password"}), "password_configured": bool(config.password.get_secret_value()), "configured": config.configured}


async def save_config(db: AsyncSession, data: MailConfigInput) -> dict:
    row = await db.scalar(select(InquiryMailConfigModel).where(InquiryMailConfigModel.id == 1).with_for_update())
    previous = await read_config(db)
    password = "" if data.clear_password else data.password.get_secret_value() or previous.password.get_secret_value()
    if data.enabled and not password:
        raise HTTPException(422, "请填写 SMTP 授权码后启用邮件通知")
    config = data.model_copy(update={"password": SecretStr(password), "clear_password": False})
    value = config.model_dump(mode="json", exclude={"password", "clear_password"})
    value["password"] = password
    import json

    encrypted = CryptoUtil.encrypt(json.dumps(value))
    if row:
        row.encrypted_settings = encrypted
    else:
        db.add(InquiryMailConfigModel(id=1, encrypted_settings=encrypted))
    await db.flush()
    return public_config(config)


@contextmanager
def smtp_connection(config: MailConfigInput):
    tls = ssl.create_default_context()
    client = smtplib.SMTP_SSL(config.host, config.port, timeout=15, context=tls) if config.security == "ssl" else smtplib.SMTP(config.host, config.port, timeout=15)
    with client:
        if config.security == "starttls":
            client.starttls(context=tls)
        client.login(str(config.username), config.password.get_secret_value())
        yield client


def check_connection(config: MailConfigInput) -> None:
    # Only authenticate; never send a message from the configuration test.
    with smtp_connection(config):
        pass
