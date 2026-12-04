import httpx
from datetime import UTC, datetime

from redis.asyncio.client import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.setting import settings
from app.core.base_schema import AuthSchema
from app.core.exceptions import CustomException
from app.core.redis_crud import RedisCURD

_WECHAT_API = "https://api.weixin.qq.com"
_TOKEN_KEY = "wxmp:wechat_access_token"
_TOKEN_TTL = 7000  # 略小于微信 7200s 有效期，提前刷新


class WechatService:
    """微信公众号 API 接入服务（单账号，AppID/Secret 走 .env）

    能力边界（个人未认证订阅号）：
    - access_token：stable_token 接口，缓存到 Redis
    - 图片素材上传：material/add_material（未认证可用）
    - 草稿箱：draft/add（可能 48001，降级由调用方处理）
    - 发布：不接入（官方已回收个人主体发布权限）
    """

    def __init__(self, auth: AuthSchema | None = None, db: AsyncSession | None = None) -> None:
        self.auth = auth
        self.db = db

    @staticmethod
    def _wx_client(timeout: float) -> httpx.AsyncClient:
        """构造微信 API 客户端：配置 WECHAT_PROXY_URL 时经代理出口（固定 IP 配白名单），否则直连。"""
        return httpx.AsyncClient(timeout=timeout, proxy=settings.WECHAT_PROXY_URL or None)

    async def get_access_token(self, redis: Redis) -> str:
        """获取 access_token（优先 Redis 缓存，未命中则调 stable_token）。"""
        cached = await RedisCURD(redis).get(_TOKEN_KEY)
        if cached:
            return cached
        if not settings.WECHAT_APP_ID or not settings.WECHAT_APP_SECRET:
            raise CustomException(msg="未配置 WECHAT_APP_ID / WECHAT_APP_SECRET，请在 .env 中配置公众号凭证")
        token = await self._fetch_stable_token()
        await RedisCURD(redis).set(key=_TOKEN_KEY, value=token, expire=_TOKEN_TTL)
        return token

    async def _fetch_stable_token(self) -> str:
        """调用 stable_token 接口换取 access_token。"""
        url = f"{_WECHAT_API}/cgi-bin/stable_token"
        body = {
            "grant_type": "client_credential",
            "appid": settings.WECHAT_APP_ID,
            "secret": settings.WECHAT_APP_SECRET,
        }
        try:
            async with self._wx_client(30.0) as client:
                response = await client.post(url, json=body)
        except httpx.HTTPError as e:
            raise CustomException(msg=f"获取微信 token 网络失败: {type(e).__name__}") from e
        payload = response.json()
        if "access_token" not in payload:
            raise CustomException(msg=f"获取微信 access_token 失败: errcode={payload.get('errcode')} {payload.get('errmsg')}")
        return payload["access_token"]

    async def upload_image(self, redis: Redis, image_url: str) -> str:
        """下载图片并上传微信永久素材库，返回 media_id。"""
        access_token = await self.get_access_token(redis)
        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.get(image_url)
                resp.raise_for_status()
                image_bytes = resp.content
        except httpx.HTTPError as e:
            raise CustomException(msg=f"下载图片失败: {type(e).__name__}") from e

        url = f"{_WECHAT_API}/cgi-bin/material/add_material?access_token={access_token}&type=image"
        files = {"media": ("cover.jpg", image_bytes, "image/jpeg")}
        try:
            async with self._wx_client(60.0) as client:
                response = await client.post(url, files=files)
        except httpx.HTTPError as e:
            raise CustomException(msg=f"上传微信素材失败: {type(e).__name__}") from e
        payload = response.json()
        if "media_id" not in payload:
            raise CustomException(msg=f"上传微信素材失败: errcode={payload.get('errcode')} {payload.get('errmsg')}")
        return payload["media_id"]

    async def sync_content_to_draft(self, redis: Redis, content_obj) -> dict[str, str]:
        """把成品内容写入微信草稿箱，返回草稿 media_id 与封面 media_id。

        图文消息必须带封面，若成品无 cover_media_id 但有 cover_url，则自动下载并上传。
        """
        access_token = await self.get_access_token(redis)
        thumb_media_id = content_obj.cover_media_id
        if not thumb_media_id:
            if not content_obj.cover_url:
                raise CustomException(msg="该内容未设置封面图，图文消息必须带封面才能写入草稿箱")
            thumb_media_id = await self.upload_image(redis, content_obj.cover_url)

        html = content_obj.html_content or self._markdown_to_html(content_obj.content or "")
        articles = [
            {
                "title": content_obj.title,
                "content": html,
                "thumb_media_id": thumb_media_id,
                "digest": content_obj.summary or "",
            }
        ]
        url = f"{_WECHAT_API}/cgi-bin/draft/add?access_token={access_token}"
        body = {"articles": articles}
        try:
            async with self._wx_client(60.0) as client:
                response = await client.post(url, json=body)
        except httpx.HTTPError as e:
            raise CustomException(msg=f"写入草稿箱网络失败: {type(e).__name__}") from e
        payload = response.json()
        if "media_id" not in payload:
            raise CustomException(msg=f"写入草稿箱失败: errcode={payload.get('errcode')} {payload.get('errmsg')}")
        return {"draft_media_id": payload["media_id"], "cover_media_id": thumb_media_id}

    async def add_draft(self, redis: Redis, title: str, content: str, cover_media_id: str = "") -> dict[str, str]:
        """把标题+正文写入微信草稿箱（简单入口，供外部数字员工工具调用）。

        content 为 Markdown，服务端转 HTML；cover_media_id 为空时用 settings.WECHAT_DEFAULT_COVER_MEDIA_ID。
        """
        access_token = await self.get_access_token(redis)
        thumb_media_id = cover_media_id or settings.WECHAT_DEFAULT_COVER_MEDIA_ID
        if not thumb_media_id:
            raise CustomException(msg="未配置默认封面 WECHAT_DEFAULT_COVER_MEDIA_ID，请在 .env 中配置")
        html = self._markdown_to_html(content or "")
        articles = [
            {
                "title": title,
                "content": html,
                "thumb_media_id": thumb_media_id,
                "digest": "",
            }
        ]
        url = f"{_WECHAT_API}/cgi-bin/draft/add?access_token={access_token}"
        body = {"articles": articles}
        try:
            async with self._wx_client(60.0) as client:
                response = await client.post(url, json=body)
        except httpx.HTTPError as e:
            raise CustomException(msg=f"写入草稿箱网络失败: {type(e).__name__}") from e
        payload = response.json()
        if "media_id" not in payload:
            raise CustomException(msg=f"写入草稿箱失败: errcode={payload.get('errcode')} {payload.get('errmsg')}")
        return {"media_id": payload["media_id"]}

    async def precheck(self, redis: Redis) -> dict:
        """连接预检：凭证配置 → access_token → 草稿箱权限探测。"""
        result = {
            "app_id_configured": bool(settings.WECHAT_APP_ID),
            "secret_configured": bool(settings.WECHAT_APP_SECRET),
            "token_ok": False,
            "draft_available": False,
            "message": "",
        }
        if not result["app_id_configured"] or not result["secret_configured"]:
            result["message"] = "未配置 AppID/AppSecret"
            return result
        try:
            access_token = await self.get_access_token(redis)
            result["token_ok"] = True
        except CustomException as e:
            result["message"] = str(e)
            return result

        url = f"{_WECHAT_API}/cgi-bin/draft/count?access_token={access_token}"
        try:
            async with self._wx_client(30.0) as client:
                response = await client.get(url)
        except httpx.HTTPError as e:
            result["message"] = f"探测草稿箱网络失败: {type(e).__name__}"
            return result
        payload = response.json()
        if payload.get("errcode") == 48001:
            result["message"] = "草稿箱接口未授权(48001)：个人未认证订阅号不可用，将降级为手动复制发布"
        elif "total_count" in payload:
            result["draft_available"] = True
            result["message"] = f"草稿箱可用，当前草稿数 {payload.get('total_count')}"
        else:
            result["message"] = f"草稿箱探测异常: {payload}"
        return result

    async def list_drafts(self, redis: Redis, offset: int = 0, count: int = 20) -> dict:
        """拉取微信草稿箱列表（draft/batchget），返回 {total_count, items:[{media_id,title,update_time}]}。"""
        access_token = await self.get_access_token(redis)
        url = f"{_WECHAT_API}/cgi-bin/draft/batchget?access_token={access_token}"
        body = {"offset": offset, "count": count, "no_content": 0}
        try:
            async with self._wx_client(30.0) as client:
                response = await client.post(url, json=body)
        except httpx.HTTPError as e:
            raise CustomException(msg=f"获取草稿列表网络失败: {type(e).__name__}") from e
        payload = response.json()
        if payload.get("errcode", 0) != 0:
            raise CustomException(msg=f"获取草稿列表失败: errcode={payload.get('errcode')} {payload.get('errmsg')}")

        items: list[dict] = []
        for item in payload.get("item", []):
            news = (item.get("content") or {}).get("news_item") or []
            title = news[0].get("title") if news else ""
            ts = item.get("update_time")
            update_time = datetime.fromtimestamp(ts, tz=UTC).isoformat() if ts else None
            items.append({"media_id": item.get("media_id"), "title": title, "update_time": update_time})
        return {"total_count": payload.get("total_count", 0), "items": items}

    async def get_draft(self, redis: Redis, media_id: str) -> dict:
        """获取草稿详情（draft/get），返回标题/作者/摘要/正文HTML/封面。"""
        access_token = await self.get_access_token(redis)
        url = f"{_WECHAT_API}/cgi-bin/draft/get?access_token={access_token}"
        body = {"media_id": media_id}
        try:
            async with self._wx_client(30.0) as client:
                response = await client.post(url, json=body)
        except httpx.HTTPError as e:
            raise CustomException(msg=f"获取草稿详情网络失败: {type(e).__name__}") from e
        payload = response.json()
        if payload.get("errcode", 0) != 0:
            raise CustomException(msg=f"获取草稿详情失败: errcode={payload.get('errcode')} {payload.get('errmsg')}")
        news = payload.get("news_item") or []
        if not news:
            return {"title": "", "author": "", "digest": "", "content": "", "thumb_url": ""}
        n = news[0]
        return {
            "title": n.get("title", ""),
            "author": n.get("author", ""),
            "digest": n.get("digest", ""),
            "content": n.get("content", ""),
            "thumb_url": n.get("thumb_url", ""),
            "thumb_media_id": n.get("thumb_media_id", ""),
        }

    async def delete_draft(self, redis: Redis, media_id: str) -> None:
        """删除草稿（draft/delete）。"""
        access_token = await self.get_access_token(redis)
        url = f"{_WECHAT_API}/cgi-bin/draft/delete?access_token={access_token}"
        body = {"media_id": media_id}
        try:
            async with self._wx_client(30.0) as client:
                response = await client.post(url, json=body)
        except httpx.HTTPError as e:
            raise CustomException(msg=f"删除草稿网络失败: {type(e).__name__}") from e
        payload = response.json()
        if payload.get("errcode", 0) != 0:
            raise CustomException(msg=f"删除草稿失败: errcode={payload.get('errcode')} {payload.get('errmsg')}")

    async def update_draft(
        self,
        redis: Redis,
        media_id: str,
        title: str,
        content: str,
        thumb_media_id: str = "",
        digest: str = "",
        author: str = "",
    ) -> None:
        """修改草稿（draft/update）。content 为 HTML，thumb_media_id 为封面 media_id（不改封面需传原值）。"""
        access_token = await self.get_access_token(redis)
        url = f"{_WECHAT_API}/cgi-bin/draft/update?access_token={access_token}"
        article: dict = {"title": title, "content": content, "thumb_media_id": thumb_media_id}
        if digest:
            article["digest"] = digest
        if author:
            article["author"] = author
        # 注意：draft/update 的 articles 是单个对象（非 draft/add 的数组），index 指定多图文中的位置
        body = {"media_id": media_id, "index": 0, "articles": article}
        try:
            async with self._wx_client(30.0) as client:
                response = await client.post(url, json=body)
        except httpx.HTTPError as e:
            raise CustomException(msg=f"修改草稿网络失败: {type(e).__name__}") from e
        payload = response.json()
        if payload.get("errcode", 0) != 0:
            raise CustomException(msg=f"修改草稿失败: errcode={payload.get('errcode')} {payload.get('errmsg')}")

    @staticmethod
    def _markdown_to_html(md_text: str) -> str:
        """把 Markdown 正文转为 HTML（微信草稿箱 content 字段需要 HTML）。"""
        from markdown_it import MarkdownIt

        return MarkdownIt().render(md_text)
