from pydantic import BaseModel, ConfigDict, Field

from app.core.base_schema import BaseQueryParam, BaseSchema


class ContentCreateSchema(BaseModel):
    """公众号成品创建模型"""

    title: str = Field(..., min_length=1, max_length=255, description="标题")
    type: int = Field(default=1, ge=1, le=3, description="内容类型(1:图文 2:图片 3:纯文本)")
    content: str | None = Field(default=None, description="正文(markdown/纯文本/配文)")
    html_content: str | None = Field(default=None, description="正文HTML(微信图文用)")
    summary: str | None = Field(default=None, max_length=500, description="摘要")
    cover_url: str | None = Field(default=None, max_length=500, description="封面图地址")
    cover_media_id: str | None = Field(default=None, max_length=255, description="微信封面素材media_id")
    source_material_ids: list[int] | None = Field(default=None, description="引用的素材ID列表")
    status: int = Field(default=0, ge=0, le=2, description="状态(0:草稿 1:已同步草稿箱 2:同步失败)")


class ContentUpdateSchema(ContentCreateSchema):
    """公众号成品更新模型"""


class ContentOutSchema(ContentCreateSchema, BaseSchema):
    """公众号成品响应模型"""

    model_config = ConfigDict(from_attributes=True)

    wechat_media_id: str | None = Field(default=None, description="微信草稿箱media_id")
    sync_error: str | None = Field(default=None, description="同步失败原因")


class ContentQueryParam(BaseQueryParam):
    """公众号成品查询参数"""

    title: str | None = Field(default=None, description="标题", max_length=255, json_schema_extra={"q": "like"})
    type: int | None = Field(default=None, ge=1, le=3, description="内容类型", json_schema_extra={"q": "eq"})
    status: int | None = Field(default=None, ge=0, le=2, description="状态", json_schema_extra={"q": "eq"})


class ContentGenerateSchema(BaseModel):
    """AI 生成内容请求模型（不落库）"""

    material_ids: list[int] = Field(default_factory=list, description="引用的素材ID列表")
    topic: str = Field(..., min_length=1, max_length=200, description="主题/选题")
    type: int = Field(default=1, ge=1, le=3, description="内容类型(1:图文 2:图片 3:纯文本)")
    title_hint: str | None = Field(default=None, max_length=200, description="标题方向提示")
