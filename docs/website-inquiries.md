# 官网咨询接入与运维

OPC 联系弹窗只需填写「需求」「联系方式」。公开接口 `POST /api/v1/public/inquiries` 保存到 `sys_inquiry` 后返回随机咨询编号；随后尝试发送固定收件人邮件。失败和未配置均保留记录，管理后台「系统管理 → 官网咨询」（`#/system/inquiries`）中可查看、跟进及重试。

## 部署

1. 备份现有明佳数据库，使用既有部署流程更新后端。新增迁移 `c6d1206inq001`（前序 `1b4c16f142a9`），创建咨询表、菜单并授予现有 ADMIN / SUPER_ADMIN 角色。首次初始化通过模型和菜单种子创建。已有数据库必须应用迁移；只更新前端不会出现菜单。按实际环境使用 `python main.py upgrade --env=prod`，不要对业务库运行测试初始化脚本。
2. 构建明佳 web，将产物同步到部署方式对应的 `backend/dist` 或 `docker/nginx/web/dist`。用户重新登录获取菜单与权限；其他角色按需授予 `module_system:inquiry:query/update/notify`。
3. 发布 OPC 构建，并在 OPC nginx 配置精确路径同源反代。示例在 `apps/opc/deploy/inquiries.nginx.conf.example`。替换为服务器实际可访问的可信明佳后端地址，核对后执行 `nginx -t` 再 reload。前后端跨机器时使用可信私网或 TLS 连接。不要把其他明佳管理接口整段公开代理到门户。
4. 确保生产 Redis 可用。代理必须覆盖客户端传入的 IP 请求头，按真实代理层数设置 `TRUSTED_PROXY_HOPS`。默认每 IP 每 10 分钟 5 次，全站每小时 100 次；未配置/断连 Redis 时拒绝新提交并展示直接联系入口。

## 在后台配置邮件（推荐）

通过 HTTPS 登录 `https://mingjia.youzhi.tech/web/#/system/inquiries`，在「系统管理 → 官网咨询」点击「邮件配置」。填写 SMTP 主机、端口、SSL/TLS 或 STARTTLS、发件邮箱、邮箱提供的 SMTP 授权码和收件邮箱，开启通知后保存。收件邮箱默认 `weiyuanyong@126.com`。

保存后立即生效，无需修改服务器文件或重启。授权码加密存储，不会回显，编辑时留空保留；可先关闭邮件通知，再明确勾选清除授权码。配置权限为 `module_system:inquiry:config`，默认授予 ADMIN / SUPER_ADMIN；已有登录用户重新登录刷新权限。

「测试连接」验证已保存配置的 TLS 连接和 SMTP 登录，不发送邮件，也不证明邮件一定送达。配置有效后，可在历史咨询详情点击「重试邮件通知」。普通跟进人员没有配置权限。配置接口、校验错误和日志均不包含授权码。

新增表 `sys_inquiry_mail_config` 使用系统既有数据加密密钥保护配置；迁移版本 `c6d1206smtp01`。备份数据库时也需要保留当前加密密钥，不能任意替换密钥。

## 邮件环境变量（兼容）

未保存过后台配置时仍兼容下列环境变量。一旦在后台保存，以数据库配置为准（包括明确关闭通知），不再回退到环境配置。

配置到明佳后端实际使用的环境文件或进程环境中，不写到前端、仓库或截图中：

```dotenv
INQUIRY_SMTP_HOST=填写邮箱服务商的SMTP主机
INQUIRY_SMTP_PORT=465
INQUIRY_SMTP_SSL=true
INQUIRY_SMTP_USER=填写发件邮箱
INQUIRY_SMTP_PASSWORD=填写SMTP授权码
INQUIRY_MAIL_TO=weiyuanyong@126.com
INQUIRY_RATE_LIMIT=5
INQUIRY_GLOBAL_RATE_LIMIT=100
```

`SSL=false` 时使用 STARTTLS，仍要求 TLS。修改后重启后端。未配置 SMTP 时页面明确显示未配置，咨询仍可查询；配置后在详情点击「重试邮件通知」。已成功发送的咨询不会主动重复发送。发送中断超过 5 分钟可手动重试，暂不提供定时自动重试。SMTP 接收成功但进程未记下结果的极端情况可能造成重试重复邮件，邮件携带固定咨询编号便于识别。

## 数据与验证

公开接口只有提交能力，无查询与更新能力。UUID 请求号加唯一约束避免网络重试重复入库；相同请求号不同内容返回 409。需求、联系方式和跟进备注不复制到通用操作日志，只有咨询模块授权人员能访问；目前没有独立的跟进历史审计表。

专项测试：`python -m pytest tests/test_inquiry.py -q`。覆盖参数校验、权限、限流、Redis 失败、重复请求、通知成功/失败/未配置及迁移一致性。OPC 的 `scripts/inquiry-e2e.mjs` 使用真实 Chromium 与隔离后端，测试前台提交、失败保留、同号重试、手机弹窗和后台状态/备注保存。测试替身仅限 Redis、SMTP 和无关登录审计写入（避免 SQLite 双写事务阻塞），咨询 API、数据库读写和鉴权均为实际实现。临时 E2E 服务退出时删除临时数据库；不要连接业务库运行。

本地测试不向真实邮箱发信。上线后实际收信验收需要由负责人配置 SMTP，并使用获准的测试咨询核对邮件和后台记录。
