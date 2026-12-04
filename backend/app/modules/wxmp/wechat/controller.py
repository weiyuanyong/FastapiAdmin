from typing import Annotated

from fastapi import APIRouter, Body, Depends, Header, Query, Security
from fastapi.responses import JSONResponse
from redis.asyncio.client import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.enums import RET
from app.common.response import ResponseSchema, SuccessResponse
from app.config.setting import settings
from app.core.base_schema import AuthSchema
from app.core.dependencies import AuthPermission, db_getter, redis_getter
from app.core.exceptions import CustomException
from app.core.router_class import OperationLogRoute

from .schema import DraftAddRequest
from .service import WechatService

WechatRouter = APIRouter(route_class=OperationLogRoute, prefix="/wechat", tags=["公众号接入"])


@WechatRouter.post("/draft/add", summary="写入草稿箱(简单入口)", response_model=ResponseSchema[dict])
async def wechat_draft_add_controller(
    redis: Annotated[Redis, Depends(redis_getter)],
    data: Annotated[DraftAddRequest, Body(description="写草稿参数")],
    x_internal_token: Annotated[str, Header(description="内部调用令牌")] = "",
) -> JSONResponse:
    """简单写草稿入口，供外部数字员工工具调用（内部 token 认证，不走用户登录）。"""
    if not settings.WECHAT_DRAFT_INTERNAL_TOKEN or x_internal_token != settings.WECHAT_DRAFT_INTERNAL_TOKEN:
        raise CustomException(msg="内部令牌无效", code=RET.UNAUTHORIZED.code)
    result = await WechatService().add_draft(
        redis=redis,
        title=data.title,
        content=data.content,
        cover_media_id=data.cover_media_id or "",
    )
    return SuccessResponse(data=result, msg="写入草稿箱成功")


@WechatRouter.get("/precheck", summary="公众号连接预检", response_model=ResponseSchema[dict])
async def wechat_precheck_controller(
    redis: Annotated[Redis, Depends(redis_getter)],
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:wechat:query"]))],
) -> JSONResponse:
    result = await WechatService(auth, db).precheck(redis=redis)
    return SuccessResponse(data=result, msg="连接预检完成")


@WechatRouter.get("/drafts", summary="获取微信草稿箱列表", response_model=ResponseSchema[dict])
async def wechat_drafts_controller(
    redis: Annotated[Redis, Depends(redis_getter)],
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:wechat:query"]))],
    offset: Annotated[int, Query(description="偏移量", ge=0)] = 0,
    count: Annotated[int, Query(description="每页数量", ge=1, le=20)] = 20,
) -> JSONResponse:
    result = await WechatService(auth, db).list_drafts(redis=redis, offset=offset, count=count)
    return SuccessResponse(data=result, msg="获取草稿箱列表成功")


@WechatRouter.get("/draft", summary="获取草稿详情", response_model=ResponseSchema[dict])
async def wechat_draft_detail_controller(
    redis: Annotated[Redis, Depends(redis_getter)],
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:wechat:query"]))],
    media_id: Annotated[str, Query(description="草稿 media_id", min_length=1)],
) -> JSONResponse:
    result = await WechatService(auth, db).get_draft(redis=redis, media_id=media_id)
    return SuccessResponse(data=result, msg="获取草稿详情成功")


@WechatRouter.delete("/draft", summary="删除草稿", response_model=ResponseSchema[None])
async def wechat_draft_delete_controller(
    redis: Annotated[Redis, Depends(redis_getter)],
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:wechat:delete"]))],
    media_id: Annotated[str, Query(description="草稿 media_id", min_length=1)],
) -> JSONResponse:
    await WechatService(auth, db).delete_draft(redis=redis, media_id=media_id)
    return SuccessResponse(msg="删除草稿成功")


@WechatRouter.post("/draft/update", summary="修改草稿", response_model=ResponseSchema[None])
async def wechat_draft_update_controller(
    redis: Annotated[Redis, Depends(redis_getter)],
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:wechat:update"]))],
    data: Annotated[dict, Body(description="草稿修改参数 {media_id,title,content,thumb_media_id,digest,author}")],
) -> JSONResponse:
    await WechatService(auth, db).update_draft(
        redis=redis,
        media_id=data.get("media_id", ""),
        title=data.get("title", ""),
        content=data.get("content", ""),
        thumb_media_id=data.get("thumb_media_id", ""),
        digest=data.get("digest", ""),
        author=data.get("author", ""),
    )
    return SuccessResponse(msg="修改草稿成功")
