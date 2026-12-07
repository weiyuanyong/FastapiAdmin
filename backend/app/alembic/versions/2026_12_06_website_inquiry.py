"""Website inquiries and administrator menu."""

from datetime import UTC, datetime
from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision = "c6d1206inq001"
down_revision = "1b4c16f142a9"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "sys_inquiry",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("uuid", sa.String(64), nullable=False),
        sa.Column("is_deleted", sa.Boolean(), nullable=False),
        sa.Column("created_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_time", sa.DateTime(timezone=True), nullable=True),
        sa.Column("request_id", sa.String(36), nullable=False, unique=True),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("contact", sa.String(200), nullable=False),
        sa.Column("source_path", sa.String(300), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("notification_status", sa.String(20), nullable=False),
        sa.Column("notification_error", sa.String(200), nullable=False),
        sa.Column("notification_attempts", sa.Integer(), nullable=False),
    )
    for name in ["id", "uuid", "is_deleted", "created_time"]:
        op.create_index("ix_sys_inquiry_" + name, "sys_inquiry", [name], unique=name == "uuid")
    op.create_index("ix_sys_inquiry_status_deleted", "sys_inquiry", ["status", "is_deleted"])
    op.create_index("ix_sys_inquiry_created_deleted", "sys_inquiry", ["created_time", "is_deleted"])
    # Existing databases skip seed imports; add only this menu and explicit ADMIN grants.
    bind = op.get_bind()
    metadata = sa.MetaData()
    menu = sa.Table("sys_menu", metadata, autoload_with=bind)
    role = sa.Table("sys_role", metadata, autoload_with=bind)
    grants = sa.Table("sys_role_menus", metadata, autoload_with=bind)
    now = datetime.now(UTC)
    defaults = {
        "is_deleted": False,
        "created_time": now,
        "updated_time": now,
        "hidden": False,
        "keep_alive": False,
        "always_show": False,
        "affix": False,
        "is_iframe": False,
        "is_hide_tab": False,
        "show_badge": False,
        "scope": "web",
        "status": 0,
    }
    parent_id = bind.scalar(sa.select(menu.c.id).where(menu.c.route_name == "System"))
    if not parent_id:
        parent_id = bind.execute(menu.insert().values(**defaults, uuid=str(uuid4()), name="系统管理", title="系统管理", type=1, order=1, route_name="System", route_path="/system")).inserted_primary_key[0]
    menu_id = bind.scalar(sa.select(menu.c.id).where(menu.c.route_name == "WebsiteInquiry"))
    if not menu_id:
        menu_id = bind.execute(
            menu.insert().values(
                **defaults,
                uuid=str(uuid4()),
                name="官网咨询",
                title="官网咨询",
                type=2,
                order=80,
                icon="ri:chat-3-line",
                route_name="WebsiteInquiry",
                route_path="inquiries",
                parent_id=parent_id,
                component_path="module_system/inquiry/index",
                permission="module_system:inquiry:query",
            )
        ).inserted_primary_key[0]
    ids = [parent_id, menu_id]
    for action, title in [("update", "跟进"), ("notify", "邮件重试")]:
        permission = "module_system:inquiry:" + action
        child = bind.scalar(sa.select(menu.c.id).where(menu.c.permission == permission))
        if not child:
            child = bind.execute(menu.insert().values(**defaults, uuid=str(uuid4()), name=title, title=title, type=3, order=1, parent_id=menu_id, permission=permission)).inserted_primary_key[0]
        ids.append(child)
    for role_id in bind.scalars(sa.select(role.c.id).where(role.c.code.in_(["ADMIN", "SUPER_ADMIN"]))):
        for id in ids:
            if not bind.scalar(sa.select(grants.c.menu_id).where(grants.c.role_id == role_id, grants.c.menu_id == id)):
                bind.execute(grants.insert().values(role_id=role_id, menu_id=id))


def downgrade():
    bind = op.get_bind()
    meta = sa.MetaData()
    menu = sa.Table("sys_menu", meta, autoload_with=bind)
    grants = sa.Table("sys_role_menus", meta, autoload_with=bind)
    ids = list(bind.scalars(sa.select(menu.c.id).where(menu.c.permission.like("module_system:inquiry:%"))))
    if ids:
        bind.execute(grants.delete().where(grants.c.menu_id.in_(ids)))
        bind.execute(menu.update().where(menu.c.id.in_(ids)).values(parent_id=None))
        bind.execute(menu.delete().where(menu.c.id.in_(ids)))
    op.drop_table("sys_inquiry")
