# 明佳 Docker 迁移 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将明佳全部数据与前后端迁至公网独立 Docker 部署。
**Architecture:** /usr/local/mingjia 下独立 Compose；宿主 Nginx 将原域名转发至回环 18080；数据服务仅容器内可达。
**Tech Stack:** Vue/Vite、FastAPI、MySQL 8、Redis 7、Docker Compose、Nginx。
**Spec:** ../specs/2026-12-05-mingjia-docker-migration-design.md

## Global Constraints
- 用户已确认执行；目录 /usr/local/mingjia，域名 http://mingjia.youzhi.tech。
- 全量保留业务数据与必要密钥，不实现回滚；保留迁移备份。
- 其他网站、数据库、WSL 服务不变；保留手册已有编辑。

## Review Focus
- HTTP 生产模式：显式关闭重定向仍保持 Host 校验；测试配置开关。
- 源数据一致性：冻结写入后备份，逐表计数和文件哈希核验。
- 共享服务冲突：仅回环 18080，独立项目及网络，检查已有服务。
- 秘密与持久化：镜像排除配置、挂载数据，重建应用后校验。
- 旧守护自动重启：停用明佳任务和路由后检查端口及公网独立访问。

## Task 1: 部署配置与构建
- [ ] 新增 deploy/mingjia/compose.yaml、frontend.Dockerfile、nginx.conf、.env.example。
- [ ] backend/app/config/setting.py 增加默认开启的 HTTPS_REDIRECT_ENABLE，测试显式 false 保持 TrustedHost。
- [ ] 配置生产域名、HTTP、同源 API；构建前后端，验证 Compose 和 Nginx 语法。

## Task 2: 全量迁移与切换
- [ ] 盘点真实数据、存储节点、计划任务及容量；生成受限运行配置。
- [ ] 冻结旧写入，导出 SQL、Redis 和文件，传输恢复，记录哈希与表行数。
- [ ] 启动新服务，核对数据与日志，再更改域名 upstream 并 reload。
- [ ] 验证登录、关键接口、静态资源与上传；停用旧明佳路由和自启。

## Task 3: 验收与手册
- [ ] 重建应用容器，验证持久化及公网不依赖本机。
- [ ] 更新《明佳后台管理系统-开发与运维手册.html》，写入实际配置与验证结果。
- [ ] 审查全部改动，运行 diff --check，按实际完成情况报告。

## Execution ledger
- Ruling: 用户多次 go 且要求简化，直接在当前独立明佳仓库 wyy-dev 实施部署文件，不额外建立工作树或审批阶段；避免运行源路径与部署源混淆。
- Ruling: 用户明确批准公网部署与停用旧链路，本计划涉及对应远端写操作已获授权。

- Task 1: complete — 后端镜像导入测试通过；HTTP 配置测试 2 passed；ruff targeted all checks passed；前端 build 成品生成、type-check exit 0、44 tests passed；远端 Compose config --quiet 通过。
- Review: 无阻断问题；绑定目录 chown 1000，保留宿主来源头覆盖；后端重建时一并重建 frontend，避免旧 DNS 缓存。

- Task 2: complete — 46 表完整哈希与行数一致，21 Redis 键一致/1自然过期，文件哈希一致；公网切换、FRP 路由移除、旧应用停用完成；其他站点仍 HTTP 307。
- Ruling: 验收发现 Starlette method 参数不兼容及审计覆盖后台清理任务，最小修复并逐项红绿测试；最终镜像 20261205.2。
- Task 3: complete — 公网验证码登录、用户权限列表、CRUD、上传下载、WebSocket、重建持久化、退出与测试文件实际删除验证通过；手册已更新。内置浏览器 ERR_BLOCKED_BY_CLIENT，未作视觉验收。
