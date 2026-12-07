# 2026-12-06 官网咨询上线记录

- 公网服务器：47.94.2.14；明佳目录 `/usr/local/mingjia`。
- 后端/前端镜像：`mingjia-backend:20261206.inquiry`、`mingjia-frontend:20261206.inquiry`，在本机 WSL Docker 构建。
- 后端基于线上 `20261205.3` 增量更新，保留微信接口等已有修复，未修改运行凭据。
- MySQL 迁移：`c6d1206inq001`；菜单入口「系统管理 → 官网咨询」。
- 门户静态目录：`/usr/local/youzhi-tech-prod/dist`；精确路径 `/api/v1/public/inquiries` 经宿主机 Nginx 转发至 `127.0.0.1:18080`，固定 Host 为 `mingjia.youzhi.tech`，覆盖真实 IP 请求头。
- 备份：`/usr/local/mingjia/backups/inquiry-20261206/`，包括 `database.sql`、`release.env`、`portal-before.tar.gz`、`portal-before-dist/`、`opc-nginx.conf`、原后端镜像和迁移文件。数据库备份仅服务器 root 可读。

## 验证

后端/前端容器健康检查通过，数据库迁移版本正确，健康接口 HTTP 200。真实 Chromium 从公网门户填写并提交咨询，返回回执；服务器查询确认真实入库及未配置邮件状态，然后仅删除该条明确标记的验收记录。匿名访问管理列表返回 401。未发送真实邮件；SMTP 仍需配置。

公网全站 Chromium 回归通过：1440、768、390、320 像素下各 16 个页面，菜单跳转、刷新、键盘交互、联系弹窗与“进入后台”新窗口均正常，无页面脚本错误。服务器门户 index.html 的 SHA-256 与本机构建一致。

## 发布期间的问题与回滚约束

首次切换因前端容器刚启动时连接重置触发回滚。旧版本启动器不认识新迁移号，会清除迁移版本记录并尝试重复初始化。已核实咨询表和菜单完整后恢复迁移标记，重新启动新版本；后续等待两个容器均健康才发布门户。

不要直接把后端 tag 切回 `20261205.3`。保留新表进行应用回滚时，必须使旧后端也能识别 `c6d1206inq001`：把备份中的 `2026_12_06_website_inquiry.py` 只读挂载到旧后端 `/home/app/alembic/versions/2026_12_06_website_inquiry.py`，保留当前迁移标记，再以旧镜像启动。不得自动恢复整库备份覆盖上线后的真实咨询。前端可单独切回旧镜像；门户可用 `portal-before-dist/` 与 `opc-nginx.conf` 恢复。

旧 `deploy.sh` 默认目标与当前公网部署不同，不能直接无参数运行；本次实际 compose 与 runtime.env 均保留在 `/usr/local/mingjia`。

## HTTPS 访问故障修复

首次交付只验证了 HTTP，遗漏了 HTTPS：用户打开 `https://www.youzhi.tech/` 时服务器未监听 443，连接被拒绝。已为 `www.youzhi.tech` 和 `youzhi.tech` 签发有效证书，启用 TLS 入口及 HTTP → HTTPS 跳转。完整配置纳入 `apps/opc/deploy/youzhi.nginx.conf`，旧配置备份为 `opc-before-https.conf`。

证书首期到期日为 2027-03-06；`certbot-renew.timer` 已启用，`/etc/letsencrypt/renewal-hooks/deploy/20-nginx-reload.sh` 在续期成功后测试并加载 Nginx。采用 [Certbot webroot 验证方式](https://eff-certbot.readthedocs.io/en/stable/using.html#webroot)，不停止正在运行的网站。

修复后使用真实 Chromium、未忽略证书错误，验证 www/根域名的 HTTP 与 HTTPS 四种入口均最终返回 HTTPS 200 且页面正常渲染；HTTPS 全站四种屏幕宽度、各 16 页的回归通过。HTTPS 咨询提交真实入库，验收记录已精确删除。

`certbot renew --cert-name youzhi.tech --dry-run --no-random-sleep-on-renew` 续期演练成功；Nginx 续期加载脚本单独执行通过。

## 后台 SMTP 配置发布

2026-12-06 发布后端、前端镜像 `20261206.smtp`，迁移至 `c6d1206smtp01`。管理员从“系统管理 → 官网咨询 → 邮件配置”设置邮件通知，保存即时生效。授权码加密落库、不回显，留空保留，提供显式清除与仅连接认证的测试功能。配置接口权限为 `module_system:inquiry:config`，已赋予管理员角色。

后台启用 `https://mingjia.youzhi.tech/web/`，有效证书及续期钩子已配置。HTTP 配置接口返回 308 跳转 HTTPS；其余原有 API 保留兼容入口。配置文件为 `deploy/mingjia/public-nginx.conf`。发布前数据库、版本信息、旧 Nginx 配置保存在 `/usr/local/mingjia/backups/smtp-20261206/`。

验证：后端回归 597 项通过（排除既有阻塞的 notice_read_state 模块与 health_stream 测试）；前端 44 项通过，类型检查与生产构建通过。真实 Chromium 在隔离测试后台验证保存、刷新、授权码不回显、留空保留、连接失败、停用和清除。线上验证迁移、管理员权限、配置读取、前后端健康、HTTPS 登录页面与匿名配置接口 401；公网咨询提交成功入库，验收记录已精确删除。三份本地 dist 已同步。

线上未写入测试 SMTP 凭据，未发送邮件；真实连接与投递待管理员配置授权码后确认。应用回滚需让旧后端同时识别两份咨询迁移，禁止直接切换到不含新迁移的旧镜像，避免启动器重新初始化数据库。
