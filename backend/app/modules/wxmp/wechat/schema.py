from pydantic import BaseModel, Field


class DraftAddRequest(BaseModel):
    """简单写草稿请求（供外部数字员工工具调用，内部 token 认证）"""

    title: str = Field(..., min_length=1, max_length=255, description="标题")
    content: str = Field(..., min_length=1, description="正文（Markdown，服务端转 HTML）")
    cover_media_id: str | None = Field(default=None, max_length=255, description="封面 media_id（空则用默认封面）")
