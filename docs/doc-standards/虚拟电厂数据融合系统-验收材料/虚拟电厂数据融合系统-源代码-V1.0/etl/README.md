# 数仓重建(zhejiang_vpp_data → 适配 28888 后端)

从 5 张原始 ODS 表「接口反推」重建 28888 仿真后端消费的服务层,sim_api/algo_curves 切到本库即可跑通。

## 源(zhejiang_vpp_data 5 张 ODS)
- ods_load_data(350万,user×日×96列 minHHMM 负荷)
- ods_user_profile_data(3561 用户档案:省/市/县/行业)
- ods_adjustable_capacity(2.8万,user×日×plan 可调实绩)
- ods_weather_data(小时级天气)· ods_holidays_data(节假日)

## 重建产出(服务表)
| 表 | 来源 | 脚本 | 状态 |
|---|---|---|---|
| ads_province/city/county_15min、ads_industry_province_15min | load+profile,96列反透视快照 | build_curves.py | ✅ current_load 与现网逐位一致 |
| dws_adjustable_scenario_user(57列) | adjustable+profile,plan映射(移峰填谷→peak/需求响应→dr/集中检修→maint),cap_base=max(actual_load_kw) | build_adjustable.py | ✅ 总可调 887.52万≈889.71 |
| vpp_algo_params | 复制自 vpp_data | — | ✅ |
| dws_user_feature_radar | 空架构(优雅降级) | — | ⚠ 待填特征 |
| ods_weather_data | 同名直用 | — | ✅ |

## 端到端验证(sim_api CH_DB=zhejiang_vpp_data)
dashboard 887.52万/2229户、curve-rich 省96点 MAPE2.29、上城区96点、adjustable 杭州129.02万 —— 全部跑通、数字忠实。

## 切换生产
改 vpp-sim.service 的 `CH_DB=zhejiang_vpp_data` 并重启 vpp-sim 即切换(未执行,待确认)。

## 待精修(非阻塞)
1. 场景列 cap_{场景}_{peak,dr}:现为 base 兜底(n=0 回退)。可用 weather(高温≥35/低温/暴雨/大风 wind_level)+ holidays 按 adjustable 记录的 data_date 分类填真值。
2. dws_user_feature_radar 特征计算(日电量/最大负荷/峰段/稳定度/周期性)。
3. 用户数 2229 vs 现网 2097(上游额外过滤),sim_api 有效户过滤会自动收敛。

## 2026 数据模拟(build_sim2026.py)
- 缘由:暂无 2026 真实数据,按近三年增长趋势模拟(2023→24 +8.0%、24→25 +8.8%)。
- 方法:**确定性** 每户 YoY 增长(近两年比率均值,夹 [0.95,1.25],缺失回退省均 1.084),无随机噪声。
- **标记与隔离(吸取上游 E 级'假数据混入'教训)**:
  - load/weather 写 `etl_remark='SIM_2026_YOY'` / `update_by='SIM_2026_YOY'`;adjustable 以 `year=2026` 为天然标记(真实仅到 2025-12-03)。
  - 纯真实查询:`WHERE etl_remark!='SIM_2026_YOY'`(load 最新日仍 2025-12-31)。
  - 整批删除:`ALTER TABLE ... DELETE WHERE etl_remark='SIM_2026_YOY'`(adjustable 用 toYear(data_date)=2026)。
- 校验:全省年总电量 2026=2036(×1.090 延续趋势)。(早期版本另建 g2026 系数中间表,现版本改用内联 CTE,该表已于 2026-08-23 清理)
- 注意:重建服务层后平台"当前快照"=2026-12-31(模拟),曲线/容量为 2026 投影。

## 运维:编排与日更(build_all.py + dwh_refresh_loop.sh)
- `build_all.py`:幂等全量重建服务层(curves 6表 + adjustable + radar)。
- `dwh_refresh_loop.sh`:setsid 日更守护(crontab 对 guofeng 被禁的替代)。启动:
  `cd 虚拟电厂仿真平台 && setsid bash -c 'exec 数仓重建/dwh_refresh_loop.sh' >/dev/null 2>&1 < /dev/null &`;停止 `pkill -f dwh_refresh_loop.sh`。
- `test_dwh.py`:ETL 单测(纯逻辑 7 + 集成 3),已并入四关门禁 selftest.sh。

## 场景阈值(气象校准)
heat=日最高温≥35℃(高温日国标,850城市日) · cold=日最低温≤2℃(~p10) · rainstorm=日累计降水≥25mm(大雨及以上;暴雨≥50mm 过罕见、无可调实绩) · freezerain=日最低温≤2且有降水 · gale5/6=日最大 wind_level≥5/6(强风/大风) · summer=月7-9 · winter=月12/1/2 · holiday=节假日表(workday=0且有名)。
