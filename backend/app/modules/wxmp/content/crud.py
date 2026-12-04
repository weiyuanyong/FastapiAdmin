from sqlalchemy.ext.asyncio import AsyncSession

from app.core.base_crud import CRUDBase
from app.core.base_schema import AuthSchema

from .model import ContentModel
from .schema import ContentCreateSchema, ContentUpdateSchema


class ContentCRUD(CRUDBase[ContentModel, ContentCreateSchema, ContentUpdateSchema]):
    """公众号成品数据层"""

    def __init__(self, auth: AuthSchema, db: AsyncSession) -> None:
        super().__init__(model=ContentModel, auth=auth, db=db)
