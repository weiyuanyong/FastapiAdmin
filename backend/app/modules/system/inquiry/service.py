import hashlib
import json

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.config.setting import settings
from app.core.database import async_db_session

from .model import InquiryModel
from .schema import InquiryCreate

RATE_SCRIPT = """
local value = redis.call('INCR', KEYS[1])
if value == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return value
"""


async def check_rate(redis, ip: str) -> None:
    key = hashlib.sha256(ip.encode()).hexdigest()
    try:
        count = await redis.eval(RATE_SCRIPT, 1, "inquiry:rate:" + key, 600)
    except Exception:
        raise HTTPException(503, "咨询暂时不可用，请通过电话或邮箱联系")
    if int(count) > settings.INQUIRY_RATE_LIMIT:
        raise HTTPException(429, "提交较频繁，请稍后再试", headers={"Retry-After": "600"})
    try:
        global_count = await redis.eval(RATE_SCRIPT, 1, "inquiry:rate:global", 3600)
    except Exception:
        raise HTTPException(503, "咨询暂时不可用，请通过电话或邮箱联系")
    if int(global_count) > settings.INQUIRY_GLOBAL_RATE_LIMIT:
        raise HTTPException(429, "提交较频繁，请稍后再试", headers={"Retry-After": "3600"})


async def accept_inquiry(data: InquiryCreate) -> tuple[int, str, bool]:
    content = data.model_dump(exclude={"request_id", "website"})
    digest = hashlib.sha256(json.dumps(content, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
    request_id = str(data.request_id)

    def receipt(row):
        if row.payload_hash != digest:
            raise HTTPException(409, "请求编号已使用，请重新打开表单提交")
        return row.id, row.uuid, False

    async with async_db_session() as db:
        row = await db.scalar(select(InquiryModel).where(InquiryModel.request_id == request_id))
        if row:
            return receipt(row)
        row = InquiryModel(request_id=request_id, payload_hash=digest, **content)
        db.add(row)
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            existing = await db.scalar(select(InquiryModel).where(InquiryModel.request_id == request_id))
            if existing:
                return receipt(existing)
            raise
        await db.refresh(row)
        return row.id, row.uuid, True
