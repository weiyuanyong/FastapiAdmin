from sqlalchemy.ext.asyncio import AsyncSession

from app.core.base_crud import CRUDBase
from app.core.base_schema import AuthSchema

from .model import MaterialModel
from .schema import MaterialCreateSchema, MaterialUpdateSchema


class MaterialCRUD(CRUDBase[MaterialModel, MaterialCreateSchema, MaterialUpdateSchema]):
    """公众号素材数据层"""

    def __init__(self, auth: AuthSchema, db: AsyncSession) -> None:
        super().__init__(model=MaterialModel, auth=auth, db=db)
