import asyncio
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage

from sqlalchemy import or_, select, update

from app.core.database import async_db_session

from .mail_config import MailConfigInput, read_config, smtp_connection
from .model import InquiryModel


async def mail_configured() -> bool:
    try:
        return (await read_config()).configured
    except Exception:
        return False


def send_email(message: str, contact: str, source: str, receipt: str, config: MailConfigInput) -> None:
    mail = EmailMessage()
    mail["From"] = str(config.username)
    mail["To"] = str(config.recipient)
    mail["Subject"] = "明佳官网收到新咨询"
    mail["Message-ID"] = "<inquiry-" + receipt + "@youzhi.tech>"
    mail.set_content(f"咨询编号：{receipt}\n联系方式：{contact}\n来源页面：{source}\n\n需求：\n{message}\n\n请登录明佳后台查看并跟进。")
    with smtp_connection(config) as client:
        client.send_message(mail)


async def notify_inquiry(id: int) -> None:
    # Claim in a committed transaction before network I/O. A stale claim can be retried after five minutes.
    async with async_db_session() as db, db.begin():
        claim = await db.execute(
            update(InquiryModel)
            .where(
                InquiryModel.id == id,
                InquiryModel.is_deleted.is_(False),
                or_(
                    InquiryModel.notification_status.in_(["pending", "failed", "not_configured"]),
                    (InquiryModel.notification_status == "sending") & (InquiryModel.updated_time < datetime.now(UTC) - timedelta(minutes=5)),
                ),
            )
            .values(notification_status="sending", notification_error="", notification_attempts=InquiryModel.notification_attempts + 1)
        )
        if claim.rowcount != 1:
            return
        row = await db.scalar(select(InquiryModel).where(InquiryModel.id == id))
        message, contact, source, receipt = row.message, row.contact, row.source_path, row.uuid
    state, error = "sent", ""
    try:
        config = await read_config()
        if not config.configured:
            state, error = "not_configured", "邮件通知未启用或尚未配置，请在官网咨询的邮件配置中设置后重试"
        else:
            await asyncio.to_thread(send_email, message, contact, source, receipt, config)
    except Exception:
        state, error = "failed", "邮件发送失败，请检查邮件配置与网络后重试"
    async with async_db_session() as db, db.begin():
        await db.execute(update(InquiryModel).where(InquiryModel.id == id, InquiryModel.notification_status == "sending").values(notification_status=state, notification_error=error))
