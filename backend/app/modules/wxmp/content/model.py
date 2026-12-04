from sqlalchemy import Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.base_model import JSONType, ModelMixin, UserMixin


class ContentModel(ModelMixin, UserMixin):
    """公众号成品内容表"""

    __tablename__: str = "wxmp_content"
    __table_args__: dict[str, str] = {"comment": "公众号成品内容表"}

    title: Mapped[str] = mapped_column(String(255), nullable=False, index=True, comment="标题")
    type: Mapped[int] = mapped_column(Integer, nullable=False, default=1, index=True, comment="内容类型(1:图文 2:图片 3:纯文本)")
    content: Mapped[str | None] = mapped_column(Text, default=None, nullable=True, comment="正文(markdown/纯文本/配文)")
    html_content: Mapped[str | None] = mapped_column(Text, default=None, nullable=True, comment="正文HTML(微信图文用)")
    summary: Mapped[str | None] = mapped_column(String(500), default=None, nullable=True, comment="摘要")
    cover_url: Mapped[str | None] = mapped_column(String(500), default=None, nullable=True, comment="封面图地址")
    cover_media_id: Mapped[str | None] = mapped_column(String(255), default=None, nullable=True, comment="微信封面素材media_id")
    source_material_ids: Mapped[list[int] | None] = mapped_column(JSONType, default=None, nullable=True, comment="引用的素材ID列表")
    status: Mapped[int] = mapped_column(Integer, nullable=False, default=0, index=True, comment="状态(0:草稿 1:已同步草稿箱 2:同步失败)")
    wechat_media_id: Mapped[str | None] = mapped_column(String(255), default=None, nullable=True, comment="微信草稿箱media_id")
    sync_error: Mapped[str | None] = mapped_column(Text, default=None, nullable=True, comment="同步失败原因")
