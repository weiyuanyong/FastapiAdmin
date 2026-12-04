-- 虚拟电厂数据融合系统 V1.0 · ClickHouse 22.3 建表脚本（导出自生产库结构）
-- 可重复执行：均为 IF NOT EXISTS。

-- zhejiang_vpp_data.ads_industry_province_15min
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ads_industry_province_15min
(
    `data_date` Date,
    `province` String,
    `industry` String,
    `time_point` UInt8,
    `time_str` String,
    `current_load` Decimal(18, 4),
    `prev_day_current_load` Nullable(Decimal(18, 4)),
    `this_week_avg_load` Nullable(Decimal(18, 4)),
    `today_predicted_load_diff` Nullable(Decimal(18, 4)),
    `history_peak_max_load` Nullable(Decimal(18, 4)),
    `today_max_load` Nullable(Decimal(18, 4)),
    `today_max_time` Nullable(String),
    `today_min_load` Nullable(Decimal(18, 4)),
    `today_peak_valley_max_diff` Nullable(Decimal(18, 4)),
    `last_3month_avg_daily_power` Nullable(Decimal(18, 4)),
    `day_on_day_ratio` Nullable(Decimal(18, 4)),
    `mom_ratio` Nullable(Decimal(18, 4)),
    `user_count` Nullable(UInt32),
    `real_user_count` Nullable(UInt32),
    `update_time` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(update_time)
PARTITION BY toYYYYMM(data_date)
ORDER BY (province, industry, data_date, time_point)
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.ads_industry_province_city_15min
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ads_industry_province_city_15min
(
    `data_date` Date,
    `province` String,
    `city` String,
    `industry` String,
    `time_point` UInt8,
    `time_str` String,
    `current_load` Decimal(18, 4),
    `prev_day_current_load` Nullable(Decimal(18, 4)),
    `this_week_avg_load` Nullable(Decimal(18, 4)),
    `today_predicted_load_diff` Nullable(Decimal(18, 4)),
    `history_peak_max_load` Nullable(Decimal(18, 4)),
    `today_max_load` Nullable(Decimal(18, 4)),
    `today_max_time` Nullable(String),
    `today_min_load` Nullable(Decimal(18, 4)),
    `today_peak_valley_max_diff` Nullable(Decimal(18, 4)),
    `last_3month_avg_daily_power` Nullable(Decimal(18, 4)),
    `day_on_day_ratio` Nullable(Decimal(18, 4)),
    `mom_ratio` Nullable(Decimal(18, 4)),
    `user_count` Nullable(UInt32),
    `real_user_count` Nullable(UInt32),
    `update_time` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(update_time)
PARTITION BY toYYYYMM(data_date)
ORDER BY (province, city, industry, data_date, time_point)
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.ads_industry_province_city_county_15min
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ads_industry_province_city_county_15min
(
    `data_date` Date,
    `province` String,
    `city` String,
    `county` String,
    `industry` String,
    `time_point` UInt8,
    `time_str` String,
    `current_load` Decimal(18, 4),
    `prev_day_current_load` Nullable(Decimal(18, 4)),
    `this_week_avg_load` Nullable(Decimal(18, 4)),
    `today_predicted_load_diff` Nullable(Decimal(18, 4)),
    `history_peak_max_load` Nullable(Decimal(18, 4)),
    `today_max_load` Nullable(Decimal(18, 4)),
    `today_max_time` Nullable(String),
    `today_min_load` Nullable(Decimal(18, 4)),
    `today_peak_valley_max_diff` Nullable(Decimal(18, 4)),
    `last_3month_avg_daily_power` Nullable(Decimal(18, 4)),
    `day_on_day_ratio` Nullable(Decimal(18, 4)),
    `mom_ratio` Nullable(Decimal(18, 4)),
    `user_count` Nullable(UInt32),
    `real_user_count` Nullable(UInt32),
    `update_time` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(update_time)
PARTITION BY toYYYYMM(data_date)
ORDER BY (province, city, county, industry, data_date, time_point)
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.ads_page_snapshot
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ads_page_snapshot
(
    `cache_key` String,
    `payload` String,
    `updated_at` DateTime
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY cache_key
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.ads_province_15min
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ads_province_15min
(
    `data_date` Date,
    `province` String,
    `time_point` UInt8,
    `time_str` String,
    `current_load` Decimal(18, 4),
    `prev_day_current_load` Nullable(Decimal(18, 4)),
    `this_week_avg_load` Nullable(Decimal(18, 4)),
    `today_predicted_load_diff` Nullable(Decimal(18, 4)),
    `history_peak_max_load` Nullable(Decimal(18, 4)),
    `today_max_load` Nullable(Decimal(18, 4)),
    `today_max_time` Nullable(String),
    `today_min_load` Nullable(Decimal(18, 4)),
    `today_peak_valley_max_diff` Nullable(Decimal(18, 4)),
    `last_3month_avg_daily_power` Nullable(Decimal(18, 4)),
    `day_on_day_ratio` Nullable(Decimal(18, 4)),
    `mom_ratio` Nullable(Decimal(18, 4)),
    `user_count` Nullable(UInt32),
    `real_user_count` Nullable(UInt32),
    `update_time` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(update_time)
PARTITION BY toYYYYMM(data_date)
ORDER BY (province, data_date, time_point)
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.ads_province_city_15min
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ads_province_city_15min
(
    `data_date` Date,
    `province` String,
    `city` String,
    `time_point` UInt8,
    `time_str` String,
    `current_load` Decimal(18, 4),
    `prev_day_current_load` Nullable(Decimal(18, 4)),
    `this_week_avg_load` Nullable(Decimal(18, 4)),
    `today_predicted_load_diff` Nullable(Decimal(18, 4)),
    `history_peak_max_load` Nullable(Decimal(18, 4)),
    `today_max_load` Nullable(Decimal(18, 4)),
    `today_max_time` Nullable(String),
    `today_min_load` Nullable(Decimal(18, 4)),
    `today_peak_valley_max_diff` Nullable(Decimal(18, 4)),
    `last_3month_avg_daily_power` Nullable(Decimal(18, 4)),
    `day_on_day_ratio` Nullable(Decimal(18, 4)),
    `mom_ratio` Nullable(Decimal(18, 4)),
    `user_count` Nullable(UInt32),
    `real_user_count` Nullable(UInt32),
    `update_time` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(update_time)
PARTITION BY toYYYYMM(data_date)
ORDER BY (province, city, data_date, time_point)
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.ads_province_city_county_15min
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ads_province_city_county_15min
(
    `data_date` Date,
    `province` String,
    `city` String,
    `county` String,
    `time_point` UInt8,
    `time_str` String,
    `current_load` Decimal(18, 4),
    `prev_day_current_load` Nullable(Decimal(18, 4)),
    `this_week_avg_load` Nullable(Decimal(18, 4)),
    `today_predicted_load_diff` Nullable(Decimal(18, 4)),
    `history_peak_max_load` Nullable(Decimal(18, 4)),
    `today_max_load` Nullable(Decimal(18, 4)),
    `today_max_time` Nullable(String),
    `today_min_load` Nullable(Decimal(18, 4)),
    `today_peak_valley_max_diff` Nullable(Decimal(18, 4)),
    `last_3month_avg_daily_power` Nullable(Decimal(18, 4)),
    `day_on_day_ratio` Nullable(Decimal(18, 4)),
    `mom_ratio` Nullable(Decimal(18, 4)),
    `user_count` Nullable(UInt32),
    `real_user_count` Nullable(UInt32),
    `update_time` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(update_time)
PARTITION BY toYYYYMM(data_date)
ORDER BY (province, city, county, data_date, time_point)
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.dwd_adjustable_capacity
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.dwd_adjustable_capacity
(
    `user_no` String COMMENT '户号，用户唯一标识，String类型',
    `user_name` String COMMENT '户名，用户名称',
    `data_date` Date COMMENT '数据所属业务日期，从方案开始时间截取年月日',
    `province` String DEFAULT '浙江' COMMENT '省份名称，默认浙江',
    `city` String DEFAULT '' COMMENT '地市名称，用于地市维度汇总、排行和质量定位',
    `county` String DEFAULT '' COMMENT '区县名称，用于区县维度汇总和用户筛选',
    `standard_county` String DEFAULT '' COMMENT '标准行政区划区县，由county匹配dim_city_county_standard.original_county映射得到',
    `station` String DEFAULT '' COMMENT '台区名称，保留为用户档案属性',
    `device_type` String DEFAULT '' COMMENT '用户设备类型，用于用户查询列表展示和筛选',
    `industry0` String DEFAULT '' COMMENT '源用户档案中的业态字段，保留原始层级',
    `industry1` String DEFAULT '' COMMENT '一级行业分类，用于行业汇总和查询筛选',
    `industry2` String DEFAULT '' COMMENT '二级行业分类，用于行业汇总和查询筛选',
    `industry3` String DEFAULT '' COMMENT '三级行业分类，当前保留在用户维度',
    `plan_name` String DEFAULT '其他' COMMENT '方案类型，一级类型，枚举：移峰填谷、需求响应和集中检修',
    `plan_type` String DEFAULT '其他' COMMENT '方案类型，二级类型',
    `plan_start_time` String COMMENT '方案开始时间 年月日时分表',
    `plan_end_time` String COMMENT '方案结束时间 年月日时分表',
    `actual_load_kw` Decimal(18, 4) COMMENT '实际调节负荷(kW)，正值为削峰，负值为填谷',
    `adjust_type` String COMMENT '调节类型：削峰/填谷，由actual_load_kw正负判断',
    `update_time` DateTime DEFAULT now() COMMENT '数据记录更新时间',
    `desensitized_user_name` String COMMENT '脱敏后的用户名'
)
ENGINE = ReplacingMergeTree(update_time)
PARTITION BY toYYYYMM(data_date)
ORDER BY (data_date, province, city, county, user_no, plan_start_time, plan_end_time, plan_name, plan_type)
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.dwd_user_load_15min
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.dwd_user_load_15min
(
    `user_no` String COMMENT '用户户号，用户粒度数据的主业务键',
    `user_name` String COMMENT '用户名，用户粒度数据的主业务键',
    `data_date` Date COMMENT '数据所属业务日期，也是日分区和日汇总核心日期',
    `time_point` UInt8 COMMENT '15分钟采样点序号，取值0到95',
    `time_str` String COMMENT '15分钟采样点对应时间字符串，格式HH:mm',
    `load_kw` Decimal(18, 4) COMMENT '用户单个15分钟采样点负荷，单位kW',
    `province` String DEFAULT '浙江省' COMMENT '省份名称，默认浙江省',
    `city` String DEFAULT '' COMMENT '地市名称，用于地市维度汇总、排行和质量定位',
    `county` String DEFAULT '' COMMENT '区县名称，用于区县维度汇总和用户筛选',
    `station` String DEFAULT '' COMMENT '台区名称，保留为用户档案属性',
    `device_type` String DEFAULT '' COMMENT '用户设备类型，用于用户查询列表展示和筛选',
    `industry0` String DEFAULT '' COMMENT '源用户档案中的业态字段，保留原始层级',
    `industry1` String DEFAULT '' COMMENT '一级行业分类，用于行业汇总和查询筛选',
    `industry2` String DEFAULT '' COMMENT '二级行业分类，用于行业汇总和查询筛选',
    `industry3` String DEFAULT '' COMMENT '三级行业分类，当前保留在用户维度',
    `update_time` DateTime DEFAULT now() COMMENT '记录创建或本层数据生成时间'
)
ENGINE = ReplacingMergeTree(update_time)
PARTITION BY toYYYYMM(data_date)
ORDER BY (data_date, province, city, county, industry1, industry2, user_no, time_point)
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.dwd_user_load_predicted_15min
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.dwd_user_load_predicted_15min
(
    `user_no` String COMMENT '用户户号，用户粒度数据的主业务键',
    `user_name` String COMMENT '用户名，用户粒度数据的主业务键',
    `data_date` Date COMMENT '数据所属业务日期，也是日分区和日汇总核心日期',
    `time_point` UInt8 COMMENT '15分钟采样点序号，取值0到95',
    `time_str` String COMMENT '15分钟采样点对应时间字符串，格式HH:mm',
    `load_kw` Decimal(18, 4) COMMENT '用户单个15分钟采样点负荷，单位kW',
    `province` String DEFAULT '浙江省' COMMENT '省份名称，默认浙江省',
    `city` String DEFAULT '' COMMENT '地市名称，用于地市维度汇总、排行和质量定位',
    `county` String DEFAULT '' COMMENT '区县名称，用于区县维度汇总和用户筛选',
    `station` String DEFAULT '' COMMENT '台区名称，保留为用户档案属性',
    `device_type` String DEFAULT '' COMMENT '用户设备类型，用于用户查询列表展示和筛选',
    `industry0` String DEFAULT '' COMMENT '源用户档案中的业态字段，保留原始层级',
    `industry1` String DEFAULT '' COMMENT '一级行业分类，用于行业汇总和查询筛选',
    `industry2` String DEFAULT '' COMMENT '二级行业分类，用于行业汇总和查询筛选',
    `industry3` String DEFAULT '' COMMENT '三级行业分类，当前保留在用户维度',
    `update_time` DateTime DEFAULT now() COMMENT '记录创建或本层数据生成时间'
)
ENGINE = ReplacingMergeTree(update_time)
PARTITION BY toYYYYMM(data_date)
ORDER BY (data_date, province, city, county, industry1, industry2, user_no, time_point)
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.dws_adjustable_scenario_user
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.dws_adjustable_scenario_user
(
    `user_no` String,
    `user_name` String,
    `province` String,
    `city` String,
    `county` String,
    `station` String,
    `industry1` String,
    `industry2` String,
    `device_type` String,
    `plans` Array(String),
    `cap_base_peak` Decimal(18, 4),
    `valid_peak` UInt32,
    `cap_base_dr` Decimal(18, 4),
    `valid_dr` UInt32,
    `cap_base_maint` Decimal(18, 4),
    `valid_maint` UInt32,
    `cap_summer_peak` Decimal(18, 4),
    `n_summer_peak` UInt32,
    `cap_summer_dr` Decimal(18, 4),
    `n_summer_dr` UInt32,
    `cap_winter_peak` Decimal(18, 4),
    `n_winter_peak` UInt32,
    `cap_winter_dr` Decimal(18, 4),
    `n_winter_dr` UInt32,
    `cap_heat_peak` Decimal(18, 4),
    `n_heat_peak` UInt32,
    `cap_heat_dr` Decimal(18, 4),
    `n_heat_dr` UInt32,
    `cap_cold_peak` Decimal(18, 4),
    `n_cold_peak` UInt32,
    `cap_cold_dr` Decimal(18, 4),
    `n_cold_dr` UInt32,
    `cap_rainstorm_peak` Decimal(18, 4),
    `n_rainstorm_peak` UInt32,
    `cap_rainstorm_dr` Decimal(18, 4),
    `n_rainstorm_dr` UInt32,
    `cap_freezerain_peak` Decimal(18, 4),
    `n_freezerain_peak` UInt32,
    `cap_freezerain_dr` Decimal(18, 4),
    `n_freezerain_dr` UInt32,
    `cap_gale5_peak` Decimal(18, 4),
    `n_gale5_peak` UInt32,
    `cap_gale5_dr` Decimal(18, 4),
    `n_gale5_dr` UInt32,
    `cap_gale6_peak` Decimal(18, 4),
    `n_gale6_peak` UInt32,
    `cap_gale6_dr` Decimal(18, 4),
    `n_gale6_dr` UInt32,
    `cap_holiday_peak` Decimal(18, 4),
    `n_holiday_peak` UInt32,
    `cap_holiday_dr` Decimal(18, 4),
    `n_holiday_dr` UInt32,
    `suggest_period_peak` String,
    `suggest_period_dr` String,
    `suggest_period_maint` String,
    `data_version` String,
    `update_time` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(update_time)
ORDER BY user_no
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.dws_user_feature_radar
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.dws_user_feature_radar
(
    `user_no` String,
    `data_date` Date,
    `v1_daily_elec_kwh` Float64,
    `v1_daily_elec_kwh_lg10` Float32,
    `v2_daily_max_load` Float32,
    `v2_daily_max_load_lg10` Float32,
    `v3_peak_period_elec_kwh` Float64,
    `v3_peak_period_elec_kwh_lg10` Float32,
    `v4_daily_stability` Float64,
    `v5_daily_stability` Float64,
    `v6_weekly_periodicity` Float64
)
ENGINE = MergeTree
ORDER BY user_no
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.ods_adjustable_capacity
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ods_adjustable_capacity
(
    `user_no` String COMMENT '户号，用户唯一标识，String类型',
    `data_date` Date COMMENT '数据所属业务日期',
    `user_name` String COMMENT '户名，用户名称',
    `plan_name` String DEFAULT '其他' COMMENT '方案类型，一级类型，枚举：移峰填谷、需求响应和集中检修',
    `plan_type` String DEFAULT '其他' COMMENT '方案类型，二级类型',
    `plan_start_time` String COMMENT '方案开始时间 年月日时分表',
    `plan_end_time` String COMMENT '方案结束时间 年月日时分表',
    `actual_load_kw` Decimal(18, 4) COMMENT '实际调节负荷(kW)，正值为削峰，负值为填谷',
    `adjust_type` String COMMENT '调节类型：削峰/填谷，由actual_load_kw正负判断',
    `update_time` DateTime DEFAULT now() COMMENT '数据记录更新时间'
)
ENGINE = ReplacingMergeTree(update_time)
PARTITION BY toYYYYMM(data_date)
ORDER BY (user_no, data_date, plan_start_time, plan_end_time, plan_name, plan_type)
SETTINGS index_granularity = 8192
COMMENT '可调负荷原始表';

-- zhejiang_vpp_data.ods_holidays_data
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ods_holidays_data
(
    `data_date` Date COMMENT '日期',
    `name` String COMMENT '节假日，为空代表不是节假日',
    `workday` Int32 DEFAULT 0 COMMENT '0-非工作日，1-工作日',
    `create_by` String COMMENT '创建人',
    `update_by` String COMMENT '修改人',
    `create_time` DateTime COMMENT '创建时间',
    `update_time` DateTime COMMENT '修改时间'
)
ENGINE = MergeTree
PARTITION BY data_date
PRIMARY KEY data_date
ORDER BY data_date
TTL data_date + toIntervalYear(5)
SETTINGS index_granularity = 8192
COMMENT 'ODS层节假日数据（每天）';

-- zhejiang_vpp_data.ods_load_data
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ods_load_data
(
    `user_no` String,
    `annual_max_load` Decimal(18, 4),
    `annual_power_consumption` Decimal(18, 4),
    `data_date` Date,
    `min0000` Decimal(18, 4),
    `min0015` Decimal(18, 4),
    `min0030` Decimal(18, 4),
    `min0045` Decimal(18, 4),
    `min0100` Decimal(18, 4),
    `min0115` Decimal(18, 4),
    `min0130` Decimal(18, 4),
    `min0145` Decimal(18, 4),
    `min0200` Decimal(18, 4),
    `min0215` Decimal(18, 4),
    `min0230` Decimal(18, 4),
    `min0245` Decimal(18, 4),
    `min0300` Decimal(18, 4),
    `min0315` Decimal(18, 4),
    `min0330` Decimal(18, 4),
    `min0345` Decimal(18, 4),
    `min0400` Decimal(18, 4),
    `min0415` Decimal(18, 4),
    `min0430` Decimal(18, 4),
    `min0445` Decimal(18, 4),
    `min0500` Decimal(18, 4),
    `min0515` Decimal(18, 4),
    `min0530` Decimal(18, 4),
    `min0545` Decimal(18, 4),
    `min0600` Decimal(18, 4),
    `min0615` Decimal(18, 4),
    `min0630` Decimal(18, 4),
    `min0645` Decimal(18, 4),
    `min0700` Decimal(18, 4),
    `min0715` Decimal(18, 4),
    `min0730` Decimal(18, 4),
    `min0745` Decimal(18, 4),
    `min0800` Decimal(18, 4),
    `min0815` Decimal(18, 4),
    `min0830` Decimal(18, 4),
    `min0845` Decimal(18, 4),
    `min0900` Decimal(18, 4),
    `min0915` Decimal(18, 4),
    `min0930` Decimal(18, 4),
    `min0945` Decimal(18, 4),
    `min1000` Decimal(18, 4),
    `min1015` Decimal(18, 4),
    `min1030` Decimal(18, 4),
    `min1045` Decimal(18, 4),
    `min1100` Decimal(18, 4),
    `min1115` Decimal(18, 4),
    `min1130` Decimal(18, 4),
    `min1145` Decimal(18, 4),
    `min1200` Decimal(18, 4),
    `min1215` Decimal(18, 4),
    `min1230` Decimal(18, 4),
    `min1245` Decimal(18, 4),
    `min1300` Decimal(18, 4),
    `min1315` Decimal(18, 4),
    `min1330` Decimal(18, 4),
    `min1345` Decimal(18, 4),
    `min1400` Decimal(18, 4),
    `min1415` Decimal(18, 4),
    `min1430` Decimal(18, 4),
    `min1445` Decimal(18, 4),
    `min1500` Decimal(18, 4),
    `min1515` Decimal(18, 4),
    `min1530` Decimal(18, 4),
    `min1545` Decimal(18, 4),
    `min1600` Decimal(18, 4),
    `min1615` Decimal(18, 4),
    `min1630` Decimal(18, 4),
    `min1645` Decimal(18, 4),
    `min1700` Decimal(18, 4),
    `min1715` Decimal(18, 4),
    `min1730` Decimal(18, 4),
    `min1745` Decimal(18, 4),
    `min1800` Decimal(18, 4),
    `min1815` Decimal(18, 4),
    `min1830` Decimal(18, 4),
    `min1845` Decimal(18, 4),
    `min1900` Decimal(18, 4),
    `min1915` Decimal(18, 4),
    `min1930` Decimal(18, 4),
    `min1945` Decimal(18, 4),
    `min2000` Decimal(18, 4),
    `min2015` Decimal(18, 4),
    `min2030` Decimal(18, 4),
    `min2045` Decimal(18, 4),
    `min2100` Decimal(18, 4),
    `min2115` Decimal(18, 4),
    `min2130` Decimal(18, 4),
    `min2145` Decimal(18, 4),
    `min2200` Decimal(18, 4),
    `min2215` Decimal(18, 4),
    `min2230` Decimal(18, 4),
    `min2245` Decimal(18, 4),
    `min2300` Decimal(18, 4),
    `min2315` Decimal(18, 4),
    `min2330` Decimal(18, 4),
    `min2345` Decimal(18, 4),
    `etl_flag` UInt8,
    `etl_remark` String,
    `create_by` String,
    `update_by` String,
    `create_time` DateTime,
    `update_time` DateTime,
    `del_flag` LowCardinality(String)
)
ENGINE = ReplacingMergeTree(update_time)
PARTITION BY toYYYYMM(data_date)
PRIMARY KEY (user_no, data_date)
ORDER BY (user_no, data_date)
TTL data_date + toIntervalYear(5)
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.ods_user_profile_data
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ods_user_profile_data
(
    `index_no` Int32 COMMENT '序号',
    `user_no` String COMMENT '户号',
    `user_name` String COMMENT '户名',
    `data_date` Date COMMENT '日期',
    `industry0` String COMMENT '业态',
    `province` String COMMENT '省',
    `city` String COMMENT '市',
    `county` String COMMENT '区县',
    `station` String COMMENT '台区',
    `device_type` String COMMENT '设备类型',
    `industry1` String COMMENT '行业1',
    `industry2` String COMMENT '行业2',
    `industry3` String COMMENT '行业3',
    `industry4` String COMMENT '行业4',
    `create_by` String COMMENT '创建人',
    `update_by` String COMMENT '修改人',
    `create_time` DateTime COMMENT '创建时间',
    `update_time` DateTime COMMENT '修改时间',
    `del_flag` LowCardinality(String) DEFAULT '0' COMMENT '删除标记,1:已删除,0:正常'
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(data_date)
PRIMARY KEY (user_no, province, city, county)
ORDER BY (user_no, province, city, county)
TTL data_date + toIntervalYear(5)
SETTINGS index_granularity = 8192
COMMENT '原始用户档案数据表';

-- zhejiang_vpp_data.ods_weather_data
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ods_weather_data
(
    `province` String COMMENT '省份',
    `city` String COMMENT '市',
    `data_date_time` DateTime COMMENT '时间',
    `temperature` Decimal(18, 4) DEFAULT 0 COMMENT '温度，单位：摄氏度',
    `humidity` Decimal(18, 4) DEFAULT 0 COMMENT '湿度，单位：%',
    `wind_speed` Decimal(18, 4) DEFAULT 0 COMMENT '风速，单位：km/h',
    `weather_status` Decimal(18, 4) DEFAULT 1 COMMENT '天气状况，取值1-7',
    `create_by` String COMMENT '创建人',
    `update_by` String COMMENT '修改人',
    `create_time` DateTime COMMENT '创建时间',
    `update_time` DateTime COMMENT '修改时间',
    `precipitation` Decimal(18, 4) DEFAULT 0 COMMENT '降水量(mm)，小时值，open-meteo历史回刷',
    `wind_level` UInt8 DEFAULT 0 COMMENT '蒲福风级(0-12)，由wind_speed(km/h)换算'
)
ENGINE = MergeTree
PARTITION BY province
PRIMARY KEY (province, city, data_date_time)
ORDER BY (province, city, data_date_time)
TTL data_date_time + toIntervalYear(5)
SETTINGS index_granularity = 8192
COMMENT 'ODS层天气数据（小时维度）';

-- zhejiang_vpp_data.ods_weather_live
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.ods_weather_live
(
    `province` String,
    `city` String,
    `obs_time` DateTime,
    `temperature` Decimal(18, 4),
    `apparent` Decimal(18, 4),
    `humidity` Decimal(18, 4),
    `precipitation` Decimal(18, 4),
    `wind_speed` Decimal(18, 4),
    `wind_level` UInt8,
    `weather_code` UInt16,
    `weather_text` String,
    `tmax_today` Decimal(18, 4),
    `tmin_today` Decimal(18, 4),
    `prcp_today` Decimal(18, 4),
    `wind_max_today` Decimal(18, 4),
    `source` String,
    `fetched_at` DateTime
)
ENGINE = ReplacingMergeTree(fetched_at)
ORDER BY city
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.vpp_algo_params
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.vpp_algo_params
(
    `module` String,
    `params` String,
    `metric` Float64,
    `version` UInt32,
    `updated_at` DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (module, version)
SETTINGS index_granularity = 8192;

-- zhejiang_vpp_data.vpp_health_log（平台自治健康自检日志）
CREATE TABLE IF NOT EXISTS zhejiang_vpp_data.vpp_health_log
(
    `ts` DateTime DEFAULT now(),
    `cycle_id` String,
    `phase` String,
    `check_name` String,
    `target` String,
    `status` String,
    `metric` Float64,
    `detail` String,
    `action` String,
    `applied` UInt8,
    `autonomy` String
)
ENGINE = MergeTree
ORDER BY (ts, check_name)
SETTINGS index_granularity = 8192;
