from sqlalchemy.ext.asyncio import AsyncSession

from app.core.base_schema import AuthSchema, BatchSetAvailable, PageResultSchema
from app.core.exceptions import CustomException
from app.utils.common_util import search_to_dict

from .crud import MaterialCRUD
from .schema import (
    MaterialCreateSchema,
    MaterialOutSchema,
    MaterialQueryParam,
    MaterialUpdateSchema,
)


class MaterialService:
    """公众号素材管理服务"""

    def __init__(self, auth: AuthSchema, db: AsyncSession) -> None:
        self.auth = auth
        self.db = db

    async def detail(self, id: int) -> MaterialOutSchema:
        """获取素材详情"""
        obj = await MaterialCRUD(self.auth, self.db).get_or_404(id=id)
        return MaterialOutSchema.model_validate(obj)

    async def get_list(
        self,
        search: MaterialQueryParam | None = None,
        order_by: list[dict] | None = None,
    ) -> list[MaterialOutSchema]:
        """获取素材列表"""
        obj_list = await MaterialCRUD(self.auth, self.db).get_list(search=search_to_dict(search), order_by=order_by)
        return [MaterialOutSchema.model_validate(obj) for obj in obj_list]

    async def page(
        self,
        page_no: int,
        page_size: int,
        search: MaterialQueryParam | None = None,
        order_by: list[dict] | None = None,
    ) -> PageResultSchema[MaterialOutSchema]:
        """分页查询素材"""
        offset = (page_no - 1) * page_size
        return await MaterialCRUD(self.auth, self.db).page(
            offset=offset,
            limit=page_size,
            order_by=order_by or [{"id": "desc"}],
            search=search_to_dict(search),
            out_schema=MaterialOutSchema,
        )

    async def create(self, data: MaterialCreateSchema) -> MaterialOutSchema:
        """创建素材"""
        obj = await MaterialCRUD(self.auth, self.db).create(data=data)
        return MaterialOutSchema.model_validate(obj)

    async def update(self, id: int, data: MaterialUpdateSchema) -> MaterialOutSchema:
        """更新素材"""
        await MaterialCRUD(self.auth, self.db).get_or_404(id=id, msg="更新失败，该素材不存在")
        obj = await MaterialCRUD(self.auth, self.db).update(id=id, data=data)
        return MaterialOutSchema.model_validate(obj)

    async def delete(self, ids: list[int]) -> None:
        """删除素材"""
        if not ids:
            raise CustomException(msg="删除失败，删除对象不能为空")
        await MaterialCRUD(self.auth, self.db).delete(ids=ids)

    async def set_available(self, data: BatchSetAvailable) -> None:
        """批量设置素材状态"""
        await MaterialCRUD(self.auth, self.db).set(ids=data.ids, status=data.status)
