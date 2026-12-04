from typing import Annotated

from fastapi import APIRouter, Body, Depends, Path, Query, Security, status
from fastapi.responses import JSONResponse
from redis.asyncio.client import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.response import ResponseSchema, SuccessResponse
from app.core.base_schema import AuthSchema, PageResultSchema, PaginationQueryParam
from app.core.dependencies import AuthPermission, db_getter, redis_getter
from app.core.router_class import OperationLogRoute

from .schema import (
    ContentCreateSchema,
    ContentGenerateSchema,
    ContentOutSchema,
    ContentQueryParam,
    ContentUpdateSchema,
)
from .service import ContentService

ContentRouter = APIRouter(route_class=OperationLogRoute, prefix="/content", tags=["公众号内容"])


@ContentRouter.get("/detail/{id}", summary="获取内容详情", response_model=ResponseSchema[ContentOutSchema])
async def get_content_detail_controller(
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:content:query"]))],
    id: Annotated[int, Path(description="内容ID", ge=1)],
    db: Annotated[AsyncSession, Depends(db_getter)],
) -> JSONResponse:
    result = await ContentService(auth, db).detail(id=id)
    return SuccessResponse(data=result, msg="获取内容详情成功")


@ContentRouter.get("/list", summary="查询内容列表", response_model=ResponseSchema[PageResultSchema[ContentOutSchema]])
async def get_content_list_controller(
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:content:query"]))],
    page: Annotated[PaginationQueryParam, Depends()],
    search: Annotated[ContentQueryParam, Query()],
    db: Annotated[AsyncSession, Depends(db_getter)],
) -> JSONResponse:
    result = await ContentService(auth, db).page(
        page_no=page.page_no,
        page_size=page.page_size,
        search=search,
        order_by=page.order_by,
    )
    return SuccessResponse(data=result, msg="查询内容列表成功")


@ContentRouter.post("/create", status_code=status.HTTP_201_CREATED, summary="手动创建内容", response_model=ResponseSchema[ContentOutSchema])
async def create_content_controller(
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:content:create"]))],
    data: Annotated[ContentCreateSchema, Body(description="内容创建参数")],
) -> JSONResponse:
    result = await ContentService(auth, db).create(data=data)
    return SuccessResponse(data=result, msg="创建内容成功")


@ContentRouter.post("/generate", status_code=status.HTTP_201_CREATED, summary="AI 生成内容", response_model=ResponseSchema[ContentOutSchema])
async def generate_content_controller(
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:content:create"]))],
    data: Annotated[ContentGenerateSchema, Body(description="AI 生成参数")],
) -> JSONResponse:
    result = await ContentService(auth, db).generate(data=data)
    return SuccessResponse(data=result, msg="AI 生成内容成功")


@ContentRouter.put("/update/{id}", summary="修改内容", response_model=ResponseSchema[ContentOutSchema])
async def update_content_controller(
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:content:update"]))],
    id: Annotated[int, Path(description="内容ID", ge=1)],
    data: Annotated[ContentUpdateSchema, Body(description="内容更新参数")],
) -> JSONResponse:
    result = await ContentService(auth, db).update(id=id, data=data)
    return SuccessResponse(data=result, msg="修改内容成功")


@ContentRouter.post("/sync/{id}", summary="同步到微信草稿箱", response_model=ResponseSchema[ContentOutSchema])
async def sync_content_controller(
    redis: Annotated[Redis, Depends(redis_getter)],
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:content:update"]))],
    id: Annotated[int, Path(description="内容ID", ge=1)],
) -> JSONResponse:
    result = await ContentService(auth, db).sync_to_wechat(redis=redis, id=id)
    return SuccessResponse(data=result, msg="同步到微信草稿箱成功")


@ContentRouter.delete("/delete", summary="删除内容", response_model=ResponseSchema[None])
async def delete_content_controller(
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:content:delete"]))],
    ids: Annotated[list[int], Body(description="内容ID列表")],
) -> JSONResponse:
    await ContentService(auth, db).delete(ids=ids)
    return SuccessResponse(msg="删除内容成功")
