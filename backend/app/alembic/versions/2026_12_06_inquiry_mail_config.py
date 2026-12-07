"""Encrypted website inquiry SMTP configuration."""

from datetime import UTC, datetime
from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision = "c6d1206smtp01"
down_revision = "c6d1206inq001"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "sys_inquiry_mail_config",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("encrypted_settings", sa.Text(), nullable=False),
        sa.Column("updated_time", sa.DateTime(timezone=True), nullable=False),
    )
    bind = op.get_bind()
    metadata = sa.MetaData()
    config = sa.Table("sys_inquiry_mail_config", metadata, autoload_with=bind)
    bind.execute(config.insert().values(id=1, encrypted_settings="", updated_time=datetime.now(UTC)))
    menu = sa.Table("sys_menu", metadata, autoload_with=bind)
    role = sa.Table("sys_role", metadata, autoload_with=bind)
    grants = sa.Table("sys_role_menus", metadata, autoload_with=bind)
    parent = bind.scalar(sa.select(menu.c.id).where(menu.c.route_name == "WebsiteInquiry"))
    if parent is None:
        raise RuntimeError("官网咨询菜单缺失，请先完成咨询模块迁移")
    permission = "module_system:inquiry:config"
    id = bind.scalar(sa.select(menu.c.id).where(menu.c.permission == permission))
    if not id:
        now = datetime.now(UTC)
        id = bind.execute(
            menu.insert().values(
                uuid=str(uuid4()),
                name="邮件配置",
                title="邮件配置",
                type=3,
                order=3,
                parent_id=parent,
                permission=permission,
                is_deleted=False,
                created_time=now,
                updated_time=now,
                hidden=False,
                keep_alive=False,
                always_show=False,
                affix=False,
                is_iframe=False,
                is_hide_tab=False,
                show_badge=False,
                scope="web",
                status=0,
            )
        ).inserted_primary_key[0]
    for role_id in bind.scalars(sa.select(role.c.id).where(role.c.code.in_(["ADMIN", "SUPER_ADMIN"]))):
        if not bind.scalar(sa.select(grants.c.menu_id).where(grants.c.role_id == role_id, grants.c.menu_id == id)):
            bind.execute(grants.insert().values(role_id=role_id, menu_id=id))


def downgrade():
    bind = op.get_bind()
    meta = sa.MetaData()
    menu = sa.Table("sys_menu", meta, autoload_with=bind)
    grants = sa.Table("sys_role_menus", meta, autoload_with=bind)
    ids = list(bind.scalars(sa.select(menu.c.id).where(menu.c.permission == "module_system:inquiry:config")))
    if ids:
        bind.execute(grants.delete().where(grants.c.menu_id.in_(ids)))
        bind.execute(menu.delete().where(menu.c.id.in_(ids)))
    op.drop_table("sys_inquiry_mail_config")
