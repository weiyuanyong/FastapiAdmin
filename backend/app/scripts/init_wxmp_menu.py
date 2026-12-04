"""一次性初始化脚本：为「自媒体管理 → 公众号运营」三级菜单写入种子与数据库（幂等）。

用法（在 backend 目录下）：
    uv run python -m app.scripts.init_wxmp_menu

功能：
1. 若 sql/sys_menu.json 尚无 /wxmp 菜单，则追加（供全新库种子导入）；
2. 若数据库 sys_menu 尚无 /wxmp 菜单，则插入（供已初始化库）。
   super 账号登录后自动全量可见，无需额外角色授权。
"""

import asyncio
import json
import os
from copy import deepcopy

os.environ.setdefault("ENVIRONMENT", "dev")

from sqlalchemy import select

from app.config.path_conf import SCRIPT_DIR
from app.core.base_model import MappedBase
from app.core.database import async_db_session
from app.core.logger import logger
from app.modules.system.menu.model import MenuModel
from app.utils.import_util import ImportUtil

# 导入全部模型：确保 MenuModel 的 roles 关联表 sys_role_menus 在 mapper 初始化前已注册
ImportUtil.find_models(MappedBase)

# 按钮（type=3）公共默认字段，与现有 sys_menu.json 种子保持一致
_BTN_BASE: dict = {
    "type": 3,
    "icon": None,
    "route_name": None,
    "route_path": None,
    "component_path": None,
    "status": 0,
    "keep_alive": True,
    "hidden": False,
    "always_show": False,
    "params": None,
    "affix": False,
    "redirect": None,
    "description": "wxmp",
    "link": None,
    "is_iframe": False,
    "is_hide_tab": False,
    "active_path": None,
    "show_badge": False,
    "show_text_badge": None,
}


def _btn(name: str, permission: str, order: int) -> dict:
    """构造一个按钮（type=3）菜单节点。"""
    return {**_BTN_BASE, "name": name, "title": name, "permission": permission, "order": order}


def _menu(name: str, route_name: str, route_path: str, component_path: str, permission: str, icon: str, order: int, buttons: list[dict]) -> dict:
    """构造一个三级菜单（type=2）节点，含按钮 children。"""
    return {
        "name": name,
        "type": 2,
        "icon": icon,
        "order": order,
        "permission": permission,
        "route_name": route_name,
        "route_path": route_path,
        "component_path": component_path,
        "status": 0,
        "keep_alive": True,
        "hidden": False,
        "always_show": False,
        "title": name,
        "params": None,
        "affix": False,
        "redirect": None,
        "description": "wxmp",
        "children": buttons,
    }


MENU_TREE: list[dict] = [
    {
        "name": "自媒体管理",
        "type": 1,
        "icon": "ri:newspaper-line",
        "order": 7,
        "permission": None,
        "route_name": "Wxmp",
        "route_path": "/wxmp",
        "component_path": None,
        "status": 0,
        "keep_alive": True,
        "hidden": False,
        "always_show": False,
        "title": "自媒体管理",
        "params": None,
        "affix": False,
        "redirect": "/wxmp/mp/material",
        "description": "自媒体管理",
        "children": [
            {
                "name": "公众号运营",
                "type": 1,
                "icon": "ri:wechat-line",
                "order": 1,
                "permission": None,
                "route_name": "WxmpMp",
                "route_path": "mp",
                "component_path": None,
                "status": 0,
                "keep_alive": True,
                "hidden": False,
                "always_show": True,
                "title": "公众号运营",
                "params": None,
                "affix": False,
                "redirect": "/wxmp/mp/material",
                "description": "微信公众号运营",
                "children": [
                    _menu(
                        "素材管理", "WxmpMaterial", "material", "wxmp/material/index",
                        "module_wxmp:material:query", "ri:archive-line", 1,
                        [
                            _btn("新增", "module_wxmp:material:create", 1),
                            _btn("编辑", "module_wxmp:material:update", 2),
                            _btn("删除", "module_wxmp:material:delete", 3),
                        ],
                    ),
                    _menu(
                        "内容创作", "WxmpContent", "content", "wxmp/content/index",
                        "module_wxmp:content:query", "ri:quill-pen-line", 2,
                        [
                            _btn("查询", "module_wxmp:content:query", 1),
                            _btn("新增", "module_wxmp:content:create", 2),
                            _btn("AI生成", "module_wxmp:content:create", 3),
                            _btn("编辑", "module_wxmp:content:update", 4),
                            _btn("同步微信", "module_wxmp:content:update", 5),
                            _btn("删除", "module_wxmp:content:delete", 6),
                        ],
                    ),
                    _menu(
                        "公众号配置", "WxmpAccount", "account", "wxmp/account/index",
                        "module_wxmp:wechat:query", "ri:settings-3-line", 3,
                        [_btn("查询", "module_wxmp:wechat:query", 1)],
                    ),
                ],
            },
        ],
    },
]


def _build(data: dict, parent: MenuModel | None = None) -> MenuModel:
    """递归构造 MenuModel 树（children relationship 自动维护 parent_id）。"""
    children = data.pop("children", [])
    obj = MenuModel(**data)
    if parent is not None:
        obj.parent = parent
    if children:
        obj.children = [_build(deepcopy(child), obj) for child in children]
    return obj


def sync_seed_json() -> bool:
    """若 sys_menu.json 尚无 /wxmp 菜单则追加，返回是否发生写入。"""
    json_path = SCRIPT_DIR / "sys_menu.json"
    with open(json_path, encoding="utf-8") as f:
        seed = json.load(f)
    for item in seed:
        if item.get("route_path") == "/wxmp":
            logger.info("sys_menu.json 已包含 wxmp 菜单，跳过种子更新")
            return False
    seed.extend(deepcopy(MENU_TREE))
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(seed, f, ensure_ascii=False, indent="\t")
    logger.info("已向 sys_menu.json 追加 wxmp 菜单")
    return True


async def insert_db() -> bool:
    """若数据库 sys_menu 尚无 /wxmp 菜单则插入，返回是否发生写入。"""
    async with async_db_session() as session, session.begin():
        existing = (await session.execute(select(MenuModel).where(MenuModel.route_path == "/wxmp"))).scalars().first()
        if existing:
            logger.info("数据库 sys_menu 已包含 wxmp 菜单，跳过插入")
            return False
        for item in deepcopy(MENU_TREE):
            session.add(_build(item))
        await session.flush()
        logger.info("已向数据库插入 wxmp 三级菜单（super 账号登录后可见）")
        return True


async def main() -> None:
    sync_seed_json()
    await insert_db()


if __name__ == "__main__":
    asyncio.run(main())
