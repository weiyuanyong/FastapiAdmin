# 虚拟电厂数据融合系统 V1.0 源代码

委托方：中国电力科学研究院有限公司　受托方：北京机智视达科技有限公司
依据：《技术开发合同-虚拟电厂数据融合系统》6.1 条第 1 项「源代码（压缩包）」

## 1. 技术架构

内网离线轻量化分层架构：Nginx 托管 HTML5/JavaScript 多页面前端（ECharts 可视化）并反向代理业务请求；后端基于 Python 3.9 标准库实现业务服务与算法；数据存储采用 ClickHouse（时序数仓）与 SQLite（算例台账）；ETL 与算法参数作业由 systemd 定时调度。

## 2. 目录结构

| 目录 | 语言 | 文件数 | 代码行数 | 说明 |
|---|---|---|---|---|
| frontend/ | HTML / JavaScript / CSS | 76 | 约 32,000 | 前端多页面应用（46 个页面、公共外壳、接口封装、前端模型），assets/vendor 为第三方库（ECharts、字体） |
| backend/ | Python | 8 | 约 4,800 | 主业务服务：登录鉴权与角色化脱敏、多元数据感知、资源聚合、负荷预测、可调能力、仿真推演、解算工作台算例台账等接口与算法 |
| ext-service/ | Python | 2 | 约 500 | 外部关联数据服务：设备参数、通信协议、分时电价、因子场景等扩展数据接口 |
| etl/ | Python | 9 | 约 760 | 数据仓库加工（ODS→DWD→DWS→ADS）、负荷曲线构建、可调能力宽表、用户画像特征、实时气象获取 |
| algo-jobs/ | Python | 9 | 约 1,000 | 算法参数作业：分层负荷预测拟合、超短期残差 AR(1)、用户负荷形态聚类、原型形态合成、负荷-温度响应、可调响应基线（CBL）、缺口最优分配、日类型拟合、参数迭代优化 |
| deploy/ | Shell / SQL / 配置 | 8+ | 约 1,150 | 安装、自检、卸载脚本，systemd 与 Nginx 模板，ClickHouse 建表脚本与初始化数据，数据迁移工具 |

## 3. 主要源文件

| 文件 | 说明 |
|---|---|
| backend/sim_api.py | 主业务服务入口（HTTP 服务、路由、鉴权、快照预计算、仿真评估与报告导出） |
| backend/algo_curves.py | 负荷/可调能力曲线类算法（预测基线、超短期滚动校正、可调外特性等） |
| backend/sim_engine_v2.py | 仿真推演引擎（调度策略沙盘、缺口分配） |
| backend/lab_store.py | 解算工作台算例台账（SQLite） |
| backend/vpp_mask.py | 企业名称角色化脱敏 |
| backend/vpp_log.py | 结构化访问/审计/错误日志 |
| ext-service/ext_backend.py、ext_endpoints.py | 外部关联数据服务入口与端点 |
| etl/build_all.py | 数仓构建编排（ODS 指纹变化才重建） |
| etl/fetch_weather.py | 11 地市实时气象获取 |
| algo-jobs/forecast_hier.py | 省/市/县/行业分层负荷预测参数拟合 |
| algo-jobs/cluster_users.py | 用户 96 点负荷形态聚类 |
| frontend/vpp-shell.js | 前端统一外壳（导航、顶栏、仿真流程状态） |
| frontend/assets/vpp-api.js | 前端接口封装 |
| frontend/*-model.js | 聚合、碳排、可调包络等前端计算模型 |

## 4. 前端页面与合同技术开发内容对应

| 合同 1.2 条 | 功能模块 | 页面文件 |
|---|---|---|
| （1）多元数据感知 | 感知总览、多元数据采集与监控、外部关联数据实时获取、可调节资源画像、分区分月电碳因子测算 | sense__*.html |
| （2）异构资源聚合 | 聚合总览、多源设备通信协议转换、可调度资源池构建、边缘策略管理、网架约束资源池聚合解算 | aggregate__*.html |
| （3）负荷预测 | 省级/地市/区县/用户负荷、负荷外特性、负荷特征提取、多因子动态修正、区域负荷态势可视化、多因子修正权重解算 | forecast__*.html |
| （4）可调能力 | 可调能力总览、用户明细、潜力挖掘、行业维度、历史实绩、用户详情、可调外特性、调节边界识别、多约束条件整合、区域调节潜力可视化、多约束可调能力边界解算 | capacity__*.html |
| （5）仿真推演 | 调度策略沙盘推演、计算执行、结果总览、策略报告、历史记录、多目标调度优化、边缘策略本地推演、云边策略协调优化、多目标调度方案仿真 | simulator__*.html |
| 平台公共 | 登录、研判工作台、指挥大屏、平台门户、能力全景、平台自治、算法引擎成效 | login.html、home__workbench.html、dashboard-screen.html 等 |

## 5. 运行与配置

- 运行环境：Python 3.9+（业务服务仅用标准库；PDF 报告导出可选依赖 reportlab）、Nginx、ClickHouse 22.3+。
- 配置均经环境变量注入，口令经 `*_FILE` 指向权限 600/640 的口令文件，源代码中不含任何口令。主要变量：`CH_HOST`/`CH_URL`、`CH_DB`、`CH_USER`、`CH_PASS`、`PORT`、`AUTH_USER`、`AUTH_PASS_FILE`、`VIEW_USER`、`VIEW_PASS_FILE`、`VPP_TOKEN_SECRET_FILE`、`LAB_DB`、`SNAP_SEED`。
- 部署方式见 deploy/ 目录或《安装部署包》中的《安装部署说明》。

## 6. 知识产权

依据合同第 8 条，本源代码及相关技术成果的知识产权归委托方所有。
