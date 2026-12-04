import json

import httpx
from redis.asyncio.client import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.setting import settings
from app.core.base_schema import AuthSchema, BatchSetAvailable, PageResultSchema
from app.core.exceptions import CustomException
from app.core.logger import logger
from app.utils.common_util import search_to_dict

from ..material.crud import MaterialCRUD
from .crud import ContentCRUD
from .schema import (
    ContentCreateSchema,
    ContentGenerateSchema,
    ContentOutSchema,
    ContentQueryParam,
    ContentUpdateSchema,
)

# 内容类型文案（用于 AI 提示词）
_CONTENT_TYPE_LABELS: dict[int, str] = {
    1: "图文文章（正文用 Markdown 格式，可含标题层级、列表、加粗）",
    2: "图片消息配文（一段简短说明文字）",
    3: "纯文本消息（一段连贯的文字，不含 Markdown 标记）",
}


class ContentService:
    """公众号成品内容管理服务"""

    def __init__(self, auth: AuthSchema, db: AsyncSession) -> None:
        self.auth = auth
        self.db = db

    # ───────────────────────── 标准 CRUD ─────────────────────────

    async def detail(self, id: int) -> ContentOutSchema:
        """获取成品详情"""
        obj = await ContentCRUD(self.auth, self.db).get_or_404(id=id)
        return ContentOutSchema.model_validate(obj)

    async def get_list(
        self,
        search: ContentQueryParam | None = None,
        order_by: list[dict] | None = None,
    ) -> list[ContentOutSchema]:
        """获取成品列表"""
        obj_list = await ContentCRUD(self.auth, self.db).get_list(search=search_to_dict(search), order_by=order_by)
        return [ContentOutSchema.model_validate(obj) for obj in obj_list]

    async def page(
        self,
        page_no: int,
        page_size: int,
        search: ContentQueryParam | None = None,
        order_by: list[dict] | None = None,
    ) -> PageResultSchema[ContentOutSchema]:
        """分页查询成品"""
        offset = (page_no - 1) * page_size
        return await ContentCRUD(self.auth, self.db).page(
            offset=offset,
            limit=page_size,
            order_by=order_by or [{"id": "desc"}],
            search=search_to_dict(search),
            out_schema=ContentOutSchema,
        )

    async def create(self, data: ContentCreateSchema) -> ContentOutSchema:
        """手动创建成品"""
        obj = await ContentCRUD(self.auth, self.db).create(data=data)
        return ContentOutSchema.model_validate(obj)

    async def update(self, id: int, data: ContentUpdateSchema) -> ContentOutSchema:
        """更新成品"""
        await ContentCRUD(self.auth, self.db).get_or_404(id=id, msg="更新失败，该内容不存在")
        obj = await ContentCRUD(self.auth, self.db).update(id=id, data=data)
        return ContentOutSchema.model_validate(obj)

    async def delete(self, ids: list[int]) -> None:
        """删除成品"""
        if not ids:
            raise CustomException(msg="删除失败，删除对象不能为空")
        await ContentCRUD(self.auth, self.db).delete(ids=ids)

    # ───────────────────────── AI 生成 ─────────────────────────

    async def generate(self, data: ContentGenerateSchema) -> ContentOutSchema:
        """读取素材并调用 AI 生成成品，结果落库。

        参数:
        - data (ContentGenerateSchema): 生成请求（素材ID列表 + 主题 + 类型 + 标题方向）

        返回:
        - ContentOutSchema: 已入库的成品
        """
        material_crud = MaterialCRUD(self.auth, self.db)
        materials = []
        if data.material_ids:
            materials = await material_crud.get_list(search={"id": ("in", data.material_ids)})

        materials_text = self._assemble_materials(materials)
        messages = self._build_messages(materials_text, data)
        raw = await self._call_deepseek(messages)
        parsed = self._parse_ai_result(raw)

        obj = await ContentCRUD(self.auth, self.db).create(
            data={
                "title": parsed["title"],
                "type": data.type,
                "content": parsed["content"],
                "summary": parsed["summary"],
                "source_material_ids": data.material_ids or None,
            }
        )
        logger.info(f"AI 生成内容成功: id={obj.id} title={obj.title}")
        return ContentOutSchema.model_validate(obj)

    async def sync_to_wechat(self, redis: Redis, id: int) -> ContentOutSchema:
        """把成品同步到微信公众号草稿箱（尽力而为，失败记录原因）。

        未认证个人订阅号可能返回 48001（接口未授权），此时降级为标记同步失败，
        由前端提示用户手动复制内容去微信后台发布。
        """
        obj = await ContentCRUD(self.auth, self.db).get_or_404(id=id, msg="同步失败，该内容不存在")
        from app.modules.wxmp.wechat.service import WechatService

        try:
            wechat_service = WechatService(self.auth, self.db)
            result = await wechat_service.sync_content_to_draft(redis, obj)
            updated = await ContentCRUD(self.auth, self.db).update(
                id=id,
                data={
                    "wechat_media_id": result["draft_media_id"],
                    "cover_media_id": result["cover_media_id"],
                    "status": 1,
                    "sync_error": None,
                },
            )
            return ContentOutSchema.model_validate(updated)
        except CustomException as e:
            await ContentCRUD(self.auth, self.db).update(id=id, data={"status": 2, "sync_error": str(e)})
            raise

    # ───────────────────────── 内部工具 ─────────────────────────

    @staticmethod
    def _assemble_materials(materials) -> str:
        """把素材对象列表拼成 AI 可读的文本块。"""
        if not materials:
            return "（无素材，仅根据主题与标题方向创作）"
        parts: list[str] = []
        for i, m in enumerate(materials, 1):
            if m.type in (1, 2) and m.content:
                parts.append(f"[素材{i}] {m.name}\n{m.content}")
            elif m.type == 3 and m.file_url:
                parts.append(f"[素材{i}] {m.name}（图片地址：{m.file_url}）{m.description or ''}")
            else:
                parts.append(f"[素材{i}] {m.name}（文件地址：{m.file_url}）{m.description or ''}")
        return "\n\n---\n\n".join(parts)

    @staticmethod
    def _build_messages(materials_text: str, data: ContentGenerateSchema) -> list[dict]:
        """构造 DeepSeek 对话消息（要求严格输出 JSON）。"""
        system = (
            "你是一名资深的微信公众号内容创作者。根据提供的素材与主题创作内容。\n"
            '严格只输出一个 JSON 对象，格式：{"title":"标题","content":"正文","summary":"一句话摘要"}。\n'
            "不要输出 JSON 以外的任何文字、注释或代码块标记。"
        )
        user = (
            f"内容类型：{_CONTENT_TYPE_LABELS[data.type]}\n"
            f"主题：{data.topic}\n"
            f"标题方向：{data.title_hint or '自拟'}\n\n"
            f"素材内容：\n{materials_text}"
        )
        return [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ]

    @staticmethod
    async def _call_deepseek(messages: list[dict]) -> str:
        """调用 OpenAI 兼容接口（DeepSeek），返回模型原始输出文本。"""
        if not settings.OPENAI_API_KEY:
            raise CustomException(msg="未配置 OPENAI_API_KEY，请在 backend/env/.env 中配置 DeepSeek 密钥")
        url = f"{settings.OPENAI_BASE_URL.rstrip('/')}/chat/completions"
        body = {
            "model": settings.OPENAI_MODEL,
            "messages": messages,
            "temperature": 0.7,
            "max_tokens": 4096,
            "response_format": {"type": "json_object"},
        }
        headers = {"Authorization": f"Bearer {settings.OPENAI_API_KEY}", "Content-Type": "application/json"}
        try:
            async with httpx.AsyncClient(timeout=180.0) as client:
                response = await client.post(url, headers=headers, json=body)
        except httpx.HTTPError as e:
            raise CustomException(msg=f"调用 AI 失败: {type(e).__name__}") from e
        if response.status_code >= 400:
            raise CustomException(msg=f"调用 AI 失败: HTTP {response.status_code} {response.text[:300]}")
        payload = response.json()
        try:
            return payload["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as e:
            raise CustomException(msg="AI 返回格式异常，未取到内容") from e

    @staticmethod
    def _parse_ai_result(raw: str) -> dict[str, str]:
        """解析 AI 返回的 JSON 文本，容错剥离代码块标记。"""
        text = (raw or "").strip()
        if text.startswith("```"):
            text = text.strip("`")
            if text.lower().startswith("json"):
                text = text[4:]
            text = text.strip()
        try:
            data = json.loads(text)
        except json.JSONDecodeError as e:
            raise CustomException(msg="AI 返回内容无法解析为 JSON，请重试") from e
        title = str(data.get("title") or "").strip()
        content = str(data.get("content") or "").strip()
        if not title or not content:
            raise CustomException(msg="AI 返回缺少标题或正文，请重试")
        return {"title": title, "content": content, "summary": str(data.get("summary") or "").strip()}
