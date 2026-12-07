import asyncio
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, Security
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.response import ResponseSchema, SuccessResponse
from app.core.base_schema import AuthSchema
from app.core.dependencies import AuthPermission, db_getter, redis_getter
from app.utils.ip_local_util import get_client_ip

from . import mail_config
from .crud import get_inquiry, list_inquiries, serialize
from .notification import mail_configured, notify_inquiry
from .schema import InquiryCreate, InquiryUpdate
from .service import accept_inquiry, check_rate


class SensitiveInquiryRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request: Request):
            try:
                return await handler(request)
            except RequestValidationError:
                # The global validation handler logs raw `input`, including SMTP passwords.
                # Never forward sensitive request validation details to that handler.
                raise HTTPException(422, "请检查填写内容的格式、长度和必填项") from None

        return handle


# No operation-body logs, and no raw validation inputs in logs/responses.
PublicInquiryRouter = APIRouter(prefix="/public/inquiries", tags=["官网咨询"], route_class=SensitiveInquiryRoute)
InquiryRouter = APIRouter(prefix="/inquiry", tags=["官网咨询管理"], route_class=SensitiveInquiryRoute)


@PublicInquiryRouter.post("", response_model=ResponseSchema[dict], summary="提交官网咨询")
async def submit_inquiry(data: InquiryCreate, request: Request, background: BackgroundTasks, redis: Annotated[Redis, Depends(redis_getter)]):
    await check_rate(redis, get_client_ip(request) or "unknown")
    id, receipt, created = await accept_inquiry(data)
    if created:
        background.add_task(notify_inquiry, id)
    return SuccessResponse(data={"receipt": receipt}, msg="需求已收到，我们会通过你留下的联系方式联系你")


@InquiryRouter.get("/list", response_model=ResponseSchema[dict], summary="咨询列表")
async def inquiry_list(
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_system:inquiry:query"]))],
    db: Annotated[AsyncSession, Depends(db_getter)],
    page_no: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    status: Literal["pending", "following", "closed"] | None = None,
):
    result = await list_inquiries(db, page_no, page_size, status)
    result["mail_configured"] = await mail_configured()
    return SuccessResponse(data=result)


@InquiryRouter.get("/mail-config", response_model=ResponseSchema[dict], summary="读取咨询邮件配置")
async def get_mail_config(auth: Annotated[AuthSchema, Security(AuthPermission(["module_system:inquiry:config"]))], db: Annotated[AsyncSession, Depends(db_getter)]):
    try:
        return SuccessResponse(data=mail_config.public_config(await mail_config.read_config(db)))
    except Exception:
        raise HTTPException(503, "邮件配置读取失败，请联系管理员检查加密配置")


@InquiryRouter.put("/mail-config", response_model=ResponseSchema[dict], summary="保存咨询邮件配置")
async def update_mail_config(
    data: mail_config.MailConfigInput, auth: Annotated[AuthSchema, Security(AuthPermission(["module_system:inquiry:config"]))], db: Annotated[AsyncSession, Depends(db_getter)]
):
    return SuccessResponse(data=await mail_config.save_config(db, data), msg="邮件配置已保存并生效")


@InquiryRouter.post("/mail-config/test", response_model=ResponseSchema[dict], summary="验证已保存的 SMTP 连接")
async def test_mail_connection(auth: Annotated[AuthSchema, Security(AuthPermission(["module_system:inquiry:config"]))]):
    try:
        config = await mail_config.read_config()
        if not config.configured:
            raise HTTPException(422, "请先保存并启用完整的邮件配置")
        await asyncio.to_thread(mail_config.check_connection, config)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(502, "连接或认证失败，请检查服务器、端口、加密方式和授权码")
    return SuccessResponse(data={"connected": True}, msg="SMTP 连接与认证成功，未发送邮件")


@InquiryRouter.put("/{id}", response_model=ResponseSchema[dict], summary="更新咨询跟进")
async def inquiry_update(
    id: int,
    data: InquiryUpdate,
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_system:inquiry:update"]))],
    db: Annotated[AsyncSession, Depends(db_getter)],
):
    row = await get_inquiry(db, id)
    row.status, row.note = data.status, data.note
    await db.flush()
    await db.refresh(row)
    return SuccessResponse(data=serialize(row))


@InquiryRouter.post("/{id}/notify", response_model=ResponseSchema[dict], summary="重试咨询邮件")
async def inquiry_notify(
    id: int,
    background: BackgroundTasks,
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_system:inquiry:notify"]))],
    db: Annotated[AsyncSession, Depends(db_getter)],
):
    row = await get_inquiry(db, id)
    if not await mail_configured():
        raise HTTPException(503, "邮件通知尚未配置")
    if row.notification_status == "sent":
        return SuccessResponse(data={"queued": False}, msg="此咨询已通知")
    background.add_task(notify_inquiry, id)
    return SuccessResponse(data={"queued": True}, msg="已安排通知，请刷新查看结果")
