from pydantic import BaseModel, ConfigDict, Field

from app.core.base_schema import BaseQueryParam, BaseSchema


class MaterialCreateSchema(BaseModel):
    """公众号素材创建模型"""

    name: str = Field(..., min_length=1, max_length=255, description="素材名称")
    type: int = Field(default=1, ge=1, le=4, description="素材类型(1:文本 2:Markdown 3:图片 4:文件)")
    content: str | None = Field(default=None, description="文本/Markdown 内容")
    file_url: str | None = Field(default=None, max_length=500, description="文件/图片访问地址")
    file_name: str | None = Field(default=None, max_length=255, description="原文件名")
    description: str | None = Field(default=None, max_length=500, description="备注/摘要")
    status: int = Field(default=0, ge=0, le=1, description="状态(0:正常 1:停用)")


class MaterialUpdateSchema(MaterialCreateSchema):
    """公众号素材更新模型"""


class MaterialOutSchema(MaterialCreateSchema, BaseSchema):
    """公众号素材响应模型"""

    model_config = ConfigDict(from_attributes=True)


class MaterialQueryParam(BaseQueryParam):
    """公众号素材查询参数"""

    name: str | None = Field(default=None, description="素材名称", max_length=255, json_schema_extra={"q": "like"})
    type: int | None = Field(default=None, ge=1, le=4, description="素材类型", json_schema_extra={"q": "eq"})
    status: int | None = Field(default=None, ge=0, le=1, description="状态", json_schema_extra={"q": "eq"})
