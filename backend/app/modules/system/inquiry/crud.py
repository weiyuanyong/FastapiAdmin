from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.enums import RET
from app.core.exceptions import CustomException

from .model import InquiryModel


async def get_inquiry(db: AsyncSession, id: int) -> InquiryModel:
    row = await db.scalar(select(InquiryModel).where(InquiryModel.id == id, InquiryModel.is_deleted.is_(False)))
    if row is None:
        raise CustomException(msg="咨询不存在", code=RET.NOT_FOUND.code)
    return row


def serialize(row: InquiryModel) -> dict:
    return {
        name: getattr(row, name)
        for name in ("id", "uuid", "message", "contact", "source_path", "status", "note", "notification_status", "notification_error", "notification_attempts", "created_time", "updated_time")
    }


async def list_inquiries(db: AsyncSession, page_no: int, page_size: int, status: str | None) -> dict:
    criteria = [InquiryModel.is_deleted.is_(False)]
    if status:
        criteria.append(InquiryModel.status == status)
    total = await db.scalar(select(func.count()).select_from(InquiryModel).where(*criteria))
    rows = (await db.scalars(select(InquiryModel).where(*criteria).order_by(InquiryModel.created_time.desc(), InquiryModel.id.desc()).offset((page_no - 1) * page_size).limit(page_size))).all()
    return {"items": [serialize(row) for row in rows], "total": total, "page_no": page_no, "page_size": page_size}
