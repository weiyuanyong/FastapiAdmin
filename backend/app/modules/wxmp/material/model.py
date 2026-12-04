from sqlalchemy import Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.base_model import ModelMixin, UserMixin


class MaterialModel(ModelMixin, UserMixin):
    """公众号素材表"""

    __tablename__: str = "wxmp_material"
    __table_args__: dict[str, str] = {"comment": "公众号素材表"}

    name: Mapped[str] = mapped_column(String(255), nullable=False, index=True, comment="素材名称")
    type: Mapped[int] = mapped_column(Integer, nullable=False, default=1, index=True, comment="素材类型(1:文本 2:Markdown 3:图片 4:文件)")
    content: Mapped[str | None] = mapped_column(Text, default=None, nullable=True, comment="文本/Markdown 内容")
    file_url: Mapped[str | None] = mapped_column(String(500), default=None, nullable=True, comment="文件/图片访问地址")
    file_name: Mapped[str | None] = mapped_column(String(255), default=None, nullable=True, comment="原文件名")
    description: Mapped[str | None] = mapped_column(Text, default=None, nullable=True, comment="备注/摘要")
    status: Mapped[int] = mapped_column(Integer, nullable=False, default=0, index=True, comment="状态(0:正常 1:停用)")
