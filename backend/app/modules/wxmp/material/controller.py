from typing import Annotated

from fastapi import APIRouter, Body, Depends, Path, Query, Security, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.response import ResponseSchema, SuccessResponse
from app.core.base_schema import AuthSchema, BatchSetAvailable, PageResultSchema, PaginationQueryParam
from app.core.dependencies import AuthPermission, db_getter
from app.core.router_class import OperationLogRoute

from .schema import (
    MaterialCreateSchema,
    MaterialOutSchema,
    MaterialQueryParam,
    MaterialUpdateSchema,
)
from .service import MaterialService

MaterialRouter = APIRouter(route_class=OperationLogRoute, prefix="/material", tags=["公众号素材"])


@MaterialRouter.get("/detail/{id}", summary="获取素材详情", response_model=ResponseSchema[MaterialOutSchema])
async def get_material_detail_controller(
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:material:query"]))],
    id: Annotated[int, Path(description="素材ID", ge=1)],
    db: Annotated[AsyncSession, Depends(db_getter)],
) -> JSONResponse:
    result = await MaterialService(auth, db).detail(id=id)
    return SuccessResponse(data=result, msg="获取素材详情成功")


@MaterialRouter.get("/list", summary="查询素材列表", response_model=ResponseSchema[PageResultSchema[MaterialOutSchema]])
async def get_material_list_controller(
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:material:query"]))],
    page: Annotated[PaginationQueryParam, Depends()],
    search: Annotated[MaterialQueryParam, Query()],
    db: Annotated[AsyncSession, Depends(db_getter)],
) -> JSONResponse:
    result = await MaterialService(auth, db).page(
        page_no=page.page_no,
        page_size=page.page_size,
        search=search,
        order_by=page.order_by,
    )
    return SuccessResponse(data=result, msg="查询素材列表成功")


@MaterialRouter.post("/create", status_code=status.HTTP_201_CREATED, summary="创建素材", response_model=ResponseSchema[MaterialOutSchema])
async def create_material_controller(
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:material:create"]))],
    data: Annotated[MaterialCreateSchema, Body(description="素材创建参数")],
) -> JSONResponse:
    result = await MaterialService(auth, db).create(data=data)
    return SuccessResponse(data=result, msg="创建素材成功")


@MaterialRouter.put("/update/{id}", summary="修改素材", response_model=ResponseSchema[MaterialOutSchema])
async def update_material_controller(
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:material:update"]))],
    id: Annotated[int, Path(description="素材ID", ge=1)],
    data: Annotated[MaterialUpdateSchema, Body(description="素材更新参数")],
) -> JSONResponse:
    result = await MaterialService(auth, db).update(id=id, data=data)
    return SuccessResponse(data=result, msg="修改素材成功")


@MaterialRouter.delete("/delete", summary="删除素材", response_model=ResponseSchema[None])
async def delete_material_controller(
    db: Annotated[AsyncSession, Depends(db_getter)],
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:material:delete"]))],
    ids: Annotated[list[int], Body(description="素材ID列表")],
) -> JSONResponse:
    await MaterialService(auth, db).delete(ids=ids)
    return SuccessResponse(msg="删除素材成功")


@MaterialRouter.patch("/status/batch", summary="批量修改素材状态", response_model=ResponseSchema[None])
async def batch_set_material_status_controller(
    auth: Annotated[AuthSchema, Security(AuthPermission(["module_wxmp:material:update"]))],
    data: Annotated[BatchSetAvailable, Body(description="状态设置")],
    db: Annotated[AsyncSession, Depends(db_getter)],
) -> JSONResponse:
    await MaterialService(auth, db).set_available(data=data)
    return SuccessResponse(msg="批量修改素材状态成功")
