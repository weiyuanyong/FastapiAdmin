-- 虚拟电厂数据融合系统 V1.0 · ClickHouse 22.3 建表脚本（导出自生产库结构）
-- 可重复执行：均为 IF NOT EXISTS。

-- zhejiang_vpp_data_extend.dim_meta_param
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data_extend.dim_meta_param
(
    `param_key` String COMMENT '参数键',
    `param_value` String COMMENT '参数值(统一存字符串,消费方按需转型)',
    `unit` String DEFAULT '' COMMENT '单位',
    `note` String DEFAULT '' COMMENT '口径与出处',
    `ver` DateTime DEFAULT now() COMMENT 'Replacing 版本列'
)
ENGINE = ReplacingMergeTree(ver)
ORDER BY param_key
SETTINGS index_granularity = 8192
COMMENT '平台元参数(键值对):碳因子、碳价、项目信息等全站共用常量';

-- zhejiang_vpp_data_extend.s1_device_curve
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data_extend.s1_device_curve
(
    `sort_no` UInt8 COMMENT '展示顺序',
    `res_type` String COMMENT '资源类型',
    `chart_title` String COMMENT '图表标题',
    `chart_kind` String COMMENT 'line/bar',
    `unit` String COMMENT '纵轴单位',
    `scale` Float32 COMMENT '量纲系数:实际值 = shape × scale;已是百分比的置 1',
    `normalize` UInt8 COMMENT '1=前端按 norm100 归一化到合计 100%(充电桩);0=直接用',
    `categories` Array(String) COMMENT '横轴类目;为空表示用 00:00~23:00 共 24 个整点',
    `shape` Array(Float32) COMMENT '形状序列(归一值或原始值,长度与 categories 或 24 对应)',
    `note` String COMMENT '该曲线的口径说明,展示在图下',
    `ver` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(ver)
ORDER BY res_type
SETTINGS index_granularity = 8192
COMMENT '设备典型日曲线/分布:形状与说明入库,构图逻辑仍在前端';

-- zhejiang_vpp_data_extend.s1_device_param
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data_extend.s1_device_param
(
    `res_type` String COMMENT '资源类型',
    `sort_no` UInt8 COMMENT '该资源下的参数顺序',
    `param_name` String COMMENT '参数名',
    `param_value` String COMMENT '参数值(含非数值,如"运行""放电",统一存字符串)',
    `unit` String COMMENT '单位;无单位用 —',
    `ver` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(ver)
ORDER BY (res_type, sort_no)
SETTINGS index_granularity = 8192
COMMENT '设备实时参数面板';

-- zhejiang_vpp_data_extend.s1_price_tou
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data_extend.s1_price_tou
(
    `sort_no` UInt8 COMMENT '展示顺序',
    `season_key` String COMMENT 'summer/winter/normal',
    `season_name` String COMMENT '夏季/冬季/平季',
    `price_tip` Nullable(Float32) COMMENT '尖峰电价(元/kWh);平季无尖峰,为 NULL',
    `price_peak` Nullable(Float32) COMMENT '峰电价',
    `price_flat` Nullable(Float32) COMMENT '平电价',
    `price_valley` Nullable(Float32) COMMENT '谷电价',
    `hour_levels` Array(String) COMMENT '24 个整点各自的档位名(尖/峰/平/谷)',
    `ver` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(ver)
ORDER BY season_key
SETTINGS index_granularity = 8192
COMMENT '分时电价:分季节的四档电价与 24 小时时段划分';

-- zhejiang_vpp_data_extend.s2_device_protocol_map
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data_extend.s2_device_protocol_map
(
    `sort_no` UInt8 COMMENT '展示顺序',
    `device_type` String COMMENT '设备/接入对象类型',
    `proto_name` String COMMENT '所用通信规约(对应 s2_protocol.proto_name)',
    `data_format` String COMMENT '原生数据格式',
    `convert_note` String COMMENT '转换说明',
    `ver` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(ver)
ORDER BY device_type
SETTINGS index_granularity = 8192
COMMENT '设备-协议对应关系';

-- zhejiang_vpp_data_extend.s2_protocol
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data_extend.s2_protocol
(
    `sort_no` UInt8 COMMENT '展示顺序(页签顺序)',
    `proto_name` String COMMENT '通信规约名',
    `proto_class` String COMMENT '规约分类:工业总线/电力规约/物联协议',
    `success_rate` Float32 COMMENT '转换成功率(%)',
    `delay_ms` UInt32 COMMENT '平均转换时延(ms)',
    `raw_sample` String COMMENT '原始报文样例(含 <span class=k> 注释标记,换行用 \n)',
    `std_sample` String COMMENT '转换后标准模型样例',
    `ver` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(ver)
ORDER BY proto_name
SETTINGS index_granularity = 8192
COMMENT '通信规约目录 + 报文对照样例。原先 PROTO 与 RAW/STD 三个数组靠下标对应,合表消除该耦合';

-- zhejiang_vpp_data_extend.s2_resource_feature
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data_extend.s2_resource_feature
(
    `sort_no` UInt8 COMMENT '展示顺序',
    `res_type` String COMMENT '资源类型',
    `rate` UInt8 COMMENT '调节速率评分(0-100);≥80 视为具备秒级响应能力',
    `carbon` UInt8 COMMENT '碳排特性评分(0-100)',
    `cluster` String COMMENT '所属集群名',
    `ver` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(ver)
ORDER BY res_type
SETTINGS index_granularity = 8192
COMMENT '各类资源的调节速率/碳排特性/集群归属(聚合总览页)';

-- zhejiang_vpp_data_extend.s2_std_model
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data_extend.s2_std_model
(
    `sort_no` UInt8 COMMENT '展示顺序',
    `model_type` String COMMENT '标准数据模型类别:可量测/状态/设定/累计电量',
    `description` String COMMENT '该类别的中立命名说明',
    `color_key` String COMMENT '配色键名(cyan/teal/violet/amber),色值仍由前端 EXT.C 决定,库里不存色值',
    `ver` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(ver)
ORDER BY sort_no
SETTINGS index_granularity = 8192
COMMENT '标准数据模型四类中立命名';

-- zhejiang_vpp_data_extend.s3_factor_scene
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data_extend.s3_factor_scene
(
    `sort_no` UInt8 COMMENT '展示顺序',
    `scene_key` String COMMENT 'normal/heat/cold/pricehigh',
    `scene_name` String COMMENT '常态日/高温/低温/高电价',
    `scene_desc` String COMMENT '场景说明',
    `factor_weather` Float32 COMMENT '气象因子对负荷的相对影响',
    `factor_price` Float32 COMMENT '电价因子(负值表示抑制负荷)',
    `factor_carbon` Float32 COMMENT '碳价因子',
    `ver` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(ver)
ORDER BY scene_key
SETTINGS index_granularity = 8192
COMMENT '多因子动态修正的场景系数(时段偏移形态仍由前端 offsetCurve 计算)';

-- zhejiang_vpp_data_extend.s3_industry_temp_model
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data_extend.s3_industry_temp_model
(
    `sort_no` UInt8 COMMENT '展示顺序',
    `industry` String COMMENT '行业',
    `base_wan` Float32 COMMENT '基荷(万kW)',
    `cool_sens` Float32 COMMENT '制冷敏感度(万kW/℃)',
    `heat_sens` Float32 COMMENT '采暖敏感度(万kW/℃)',
    `ac_share_pct` Float32 COMMENT '温控负荷占比(%)',
    `ver` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(ver)
ORDER BY industry
SETTINGS index_granularity = 8192
COMMENT '行业负荷-温度敏感度模型(负荷外特性页)';

-- zhejiang_vpp_data_extend.s4_adj_composition
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data_extend.s4_adj_composition
(
    `sort_no` UInt8 COMMENT '展示顺序',
    `item_name` String COMMENT '可调构成分项',
    `base_wan` Float32 COMMENT '基准可调量(万kW)',
    `shift_f` Float32 COMMENT '随工况平移的灵敏系数;实际值 = base × (1 + f × shift)',
    `color_hex` String COMMENT '饼图分片色(该图用固定色板,不随主题走)',
    `ver` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(ver)
ORDER BY sort_no
SETTINGS index_granularity = 8192
COMMENT '可调能力构成分项(可调特性页环形图)';

-- zhejiang_vpp_data_extend.s5_sim_history
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data_extend.s5_sim_history
(
    `sort_no` UInt8 COMMENT '展示顺序(默认按时间倒序)',
    `sim_id` String COMMENT '仿真编号',
    `sim_name` String COMMENT '仿真名称',
    `scene` String COMMENT '场景',
    `region` String COMMENT '范围',
    `coverage_pct` Float32 COMMENT '缺口覆盖率(%)',
    `gap_wan` Float32 COMMENT '缺口(万kW)',
    `cap_wan` Float32 COMMENT '调用可调量(万kW)',
    `users` UInt32 COMMENT '参与户数',
    `run_time` String COMMENT '运行时刻',
    `ts` UInt32 COMMENT '日期数字(排序用)',
    `starred` UInt8 COMMENT '是否标星',
    `strategy` String COMMENT '策略',
    `plans` Array(String) COMMENT '参与方案',
    `plan_ratios` Array(UInt8) COMMENT '各方案调用比例(与 plans 同序)',
    `conds` Array(String) COMMENT '附加筛选条件',
    `ver` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(ver)
ORDER BY sim_id
SETTINGS index_granularity = 8192
COMMENT '仿真历史记录:原先「历史列表」与「配置详情」分散在两个页面各存一份,按 id 关联,现合为一张表';
