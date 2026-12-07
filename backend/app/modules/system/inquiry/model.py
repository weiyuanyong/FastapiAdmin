from datetime import UTC, datetime

from sqlalchemy import DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.base_model import MappedBase, ModelMixin


class InquiryModel(ModelMixin):
    __tablename__ = "sys_inquiry"

    request_id: Mapped[str] = mapped_column(String(36), unique=True, nullable=False)
    payload_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    contact: Mapped[str] = mapped_column(String(200), nullable=False)
    source_path: Mapped[str] = mapped_column(String(300), nullable=False, default="/")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    notification_status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    notification_error: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    notification_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class InquiryMailConfigModel(MappedBase):
    __tablename__ = "sys_inquiry_mail_config"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    encrypted_settings: Mapped[str] = mapped_column(Text, nullable=False)
    updated_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(UTC), onupdate=lambda: datetime.now(UTC))
