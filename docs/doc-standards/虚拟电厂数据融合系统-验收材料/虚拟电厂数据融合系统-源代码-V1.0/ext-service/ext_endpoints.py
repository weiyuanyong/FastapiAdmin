#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""可研3.2.1扩展 · 新增后端端点(挂进现有 sim_api.py)。

每个函数返回一个 dict/list,由 sim_api 的 do_GET 里加 elif 分支调用:
    elif p == "/api/ext/master":     self._send(ext_master())
    elif p == "/api/ext/resources":  self._send(ext_resources())
    ...
并把这些路径加进 _ANON_GET(只读、无 PII,与既有大屏/预测端点同级)。

依赖注入:本模块顶部的 ch_rows 由 sim_api 传入(bind(ch_rows_fn))——这样既能挂进生产
sim_api 复用其 ch_rows,也能在本地用真库隧道单测。不新建库、不改表,资源推导 SQL 内联。
"""

import os, threading, time
# 单一主数据源常量(口径见《需求规格与数据来源矩阵》§1)
# 可调总量/去重户数与 /api/capacity/summary 同源,数值随数仓变化,这里只作取数失败时的兜底。
ADJUSTABLE_WAN = 745.44
DEDUP_USERS = 2097

# 以下参数存在 zhejiang_vpp_data_extend.dim_meta_param,改库即生效,不必改代码。
# 兜底值仅在该表读不到时使用。碳因子曾长期写死为 0.5568(2021 年全国口径)——
# 正确值是浙江省 2023 年的 0.4974(公告2025年第47号 附件表3)。
_META_DEFAULT = {
    "gridCarbonFactor": "0.4974",
    "ceaCarbonPrice": "93.6",
    "realDataEnd": "2025-12-31",
    "extremeDayLimit": "17",
    "profileUsers": "3561",
}
_META_DB = os.environ.get("EXT_DB", "zhejiang_vpp_data_extend")

# 参数缓存只在【一次请求内】有效:ext_backend 每次进 do_GET 会调 reset_cache() 清掉。
# 这样改库一行 → 刷新页面立刻见新值(真正实时),而同一次请求里取 6 个参数仍只查一次库。
# TTL 只是兜底:万一哪个调用方没走 reset_cache,也不会拿着旧值不放。
_META_TTL = float(os.environ.get("EXT_META_TTL", "5"))
_meta_cache = {"ts": 0.0, "val": None, "full": None}


def reset_cache():
    """每次 HTTP 请求进来时清一次参数缓存,保证读到的是库里的当前值。"""
    _meta_cache["val"] = None
    _meta_cache["full"] = None
    _meta_cache["ts"] = 0.0


def _meta_col(key, col):
    """取元参数的单位/出处列(与 _meta 共用缓存)。"""
    import time
    now = time.time()
    if _meta_cache.get("full") is None or now - _meta_cache["ts"] > _META_TTL:
        d = {}
        try:
            for r in _rows("SELECT param_key, param_value, unit, note FROM %s.dim_meta_param FINAL" % _META_DB):
                d[r["param_key"]] = r
        except Exception:
            d = {}
        _meta_cache["full"] = d
    row = (_meta_cache.get("full") or {}).get(key) or {}
    return row.get(col, "")


def _meta_unit(key): return _meta_col(key, "unit")
def _meta_note(key): return _meta_col(key, "note")


def _meta(key, cast=str):
    """读元参数(整表缓存 5 分钟)。读不到走兜底,绝不因为参数表不可用而让端点报错。"""
    import time
    now = time.time()
    if _meta_cache["val"] is None or now - _meta_cache["ts"] > _META_TTL:
        d, full = {}, {}
        try:
            for r in _rows("SELECT param_key, param_value, unit, note FROM %s.dim_meta_param FINAL" % _META_DB):
                d[r["param_key"]] = r["param_value"]
                full[r["param_key"]] = r
        except Exception:
            d, full = {}, {}
        _meta_cache["val"] = d
        _meta_cache["full"] = full
        _meta_cache["ts"] = now
    v = _meta_cache["val"].get(key, _META_DEFAULT.get(key))
    try:
        return cast(v)
    except Exception:
        return cast(_META_DEFAULT.get(key))

# 五类资源推导 CASE(device_type 真标签优先,未命中按 industry1 推导)
RES_CASE = """multiIf(
  position(p.device_type,'光伏')>0,'分布式光伏',
  position(p.device_type,'储能')>0,'储能',
  p.industry1='二、工业','工业可调负荷',
  p.industry1 IN ('六、批发和零售业','十一、公共服务及管理组织','十、租赁和商务服务业','九、房地产业','七.住宿和餐饮业','八、金融业'),'中央空调',
  p.industry1='四、交通运输、仓储和邮政业','充电桩','未分类')"""

MINS = ["min%02d%02d" % (i//4, (i%4)*15) for i in range(96)]
TIMES = ["%02d:%02d" % (i//4, (i%4)*15) for i in range(96)]

_ch_rows = None
def bind(ch_rows_fn):
    """由 sim_api 注入其 ch_rows;本地单测注入隧道版。"""
    global _ch_rows
    _ch_rows = ch_rows_fn

def _rows(sql):
    if _ch_rows is None:
        raise RuntimeError("ext_endpoints 未 bind(ch_rows)")
    return _ch_rows(sql)


# ---- 重查询 TTL 缓存（P2 性能）----------------------------------------------
# 本模块几个最慢的端点取的都是【日粒度快照】(按 max(data_date) 聚合 96 点负荷)，
# 同一天内结果不变，却被 17 个页面 × 每次刷新反复重算：
#   load-by-type 604ms / province-load 662ms / master 424ms（实测单发）
# 且 ext 后端为多线程，并发下这些查询会相互挤占 ClickHouse。
# 这里只对这三个重查询按 SQL 文本做 TTL 缓存，_meta 参数读取仍保持每请求实时，
# 不影响"改 extend 库刷新页面即可见"的既有行为。
_HEAVY_TTL = float(os.environ.get("EXT_HEAVY_TTL", "300"))
_heavy_cache = {}
_heavy_lock = threading.Lock()


def _rows_cached(sql):
    """重查询专用：同一 SQL 在 _HEAVY_TTL 秒内复用结果。TTL<=0 时退化为不缓存。"""
    if _HEAVY_TTL <= 0:
        return _rows(sql)
    now = time.time()
    with _heavy_lock:
        hit = _heavy_cache.get(sql)
        if hit and now - hit[0] <= _HEAVY_TTL:
            return hit[1]
    rows = _rows(sql)          # 落在锁外执行，避免慢查询阻塞其它线程读缓存
    with _heavy_lock:
        _heavy_cache[sql] = (now, rows)
    return rows


def heavy_cache_stats():
    with _heavy_lock:
        return {"entries": len(_heavy_cache), "ttl_sec": _HEAVY_TTL}


def ext_master():
    """单一主数据源:全站跨页一致的口径。前端启动先取此,缓存 window.MD。"""
    # P4-FIX(M9, 2026-08-24): adjustableWan/dedupUsers 原为 Python 硬编码常量却在 _source 自述 "real"，
    # 数仓变化后不会同步。现改为按与 /api/capacity/summary 完全一致的去重优先级口径实时查库，
    # 查询失败才回退到常量(并在 _source 标注为 fallback)。
    _wan, _usr, _src = ADJUSTABLE_WAN, DEDUP_USERS, "fallback-const"
    try:
        _r = _rows_cached("SELECT count() u, round(sum(c)/10000,2) wan FROM ("
                   "SELECT multiIf(cap_base_maint>0,cap_base_maint, cap_base_dr>0,cap_base_dr,"
                   " cap_base_peak>0,cap_base_peak, 0) c FROM dws_adjustable_scenario_user FINAL) WHERE c>0")
        if _r and _r[0].get("wan") is not None:
            _wan, _usr, _src = float(_r[0]["wan"]), int(_r[0]["u"]), "real: dws_adjustable_scenario_user(去重优先级口径)"
    except Exception:
        pass
    return {
        "adjustableWan": _wan, "dedupUsers": _usr,
        "realDataEnd": _meta("realDataEnd"), "points": 96, "minutesPerPoint": 15,
        "profileUsers": _meta("profileUsers", int),
        "gridCarbonFactor": _meta("gridCarbonFactor", float),
        "gridCarbonFactorUnit": _meta_unit("gridCarbonFactor"),
        "gridCarbonFactorNote": _meta_note("gridCarbonFactor"),
        "ceaCarbonPrice": _meta("ceaCarbonPrice", float),
        "times": TIMES,
        # P2 性能：数据日期为日粒度，同样走重查询缓存
        "dataDate": (_rows_cached("SELECT max(data_date) d FROM ods_load_data WHERE etl_remark=''")[0]["d"]),
        "_source": {"adjustableWan": _src, "gridCarbonFactor": "public", "ceaCarbonPrice": "public",
                    "_params": "%s.dim_meta_param" % _META_DB},
    }


def ext_resources():
    """五类资源家底(p01/p04/p05/p13/p14)。"""
    rows = _rows_cached(f"""
WITH pool AS (SELECT user_no, max(actual_load_kw) AS mx FROM ods_adjustable_capacity
              WHERE actual_load_kw>0 AND toYear(data_date)<=2025 GROUP BY user_no)
SELECT {RES_CASE} AS name, toUInt32(uniqExact(pool.user_no)) AS users, round(sum(pool.mx)/1e4,2) AS cap_wan
FROM pool INNER JOIN ods_user_profile_data p ON pool.user_no=p.user_no
GROUP BY name ORDER BY cap_wan DESC""")
    return {"resources": rows, "_source": {"users": "real", "cap_wan": "real",
            "name": "derived: device_type 真标签 + industry1 行业推导"},
            "_note": "各类 cap_wan 为该类每户历史最大可调之和(物理量,合计约889.71万kW);"
                     "对外展示的\"可调总量\"用去重口径745.44万kW(见 /api/ext/master),二者口径不同,"
                     "勿把本列相加当作总量。"}


def ext_load_by_type():
    """分资源类型 96 点负荷(p01/p10)。"""
    # P4-FIX(M8, 2026-08-24): 原仅返回 3 类(光伏/储能/工业)，且工业条件写成 device_type='' AND industry1='二、工业'，
    # 与 ext_resources 的 RES_CASE 分类规则不一致 —— 同一用户在两个端点可能归到不同类，
    # 且页面上"资源类型"下拉有 6 类、曲线只有 3 类。现统一复用 RES_CASE，一次查询按类分组。
    sel = ",".join("round(sum(l.%s)/1e4,4) AS p%d" % (m, i) for i, m in enumerate(MINS))
    rows = _rows_cached(f"SELECT {RES_CASE} AS rt, {sel} FROM ods_load_data l "
                 f"INNER JOIN ods_user_profile_data p ON l.user_no=p.user_no "
                 f"WHERE l.data_date=(SELECT max(data_date) FROM ods_load_data WHERE etl_remark='') "
                 f"GROUP BY rt ORDER BY rt")
    out = {r["rt"]: [r["p%d" % i] for i in range(96)] for r in rows}
    return {"loadByType": out,
            "_source": {"*": "real: ods_load_data 按资源类型聚合(分类规则与 /api/ext/resources 同源 RES_CASE)"}}


def ext_province_load():
    """省级 96 点真实负荷断面(p09/p11/p12)。优先复用既有 ads_province_15min。"""
    sel = ",".join("round(sum(%s)/1e4,2) AS p%d" % (m, i) for i, m in enumerate(MINS))
    r = _rows_cached(f"SELECT {sel} FROM ods_load_data WHERE data_date=(SELECT max(data_date) FROM ods_load_data WHERE etl_remark='')")
    return {"provinceLoad": [r[0]["p%d" % i] for i in range(96)], "times": TIMES,
            "_source": {"provinceLoad": "real: ods_load_data 省级 96 点"}}


def ext_city_capacity():
    """地市可调分摊(p12/p16/p18)。"""
    # QA-FIX(2026-08-24): 原实现按「每户历史最大实绩」聚合(Σ=889.72万kW),与本模块声明的
    # 单一主数据源 ext_master(ADJUSTABLE_WAN=745.44) 相互矛盾。改为与 /api/capacity/summary、
    # /api/capacity/region 完全一致的去重优先级口径(集中检修>需求响应>移峰填谷,取首个正值),
    # 使 Σ地市 == ADJUSTABLE_WAN,全站同一口径。
    rows = _rows("""SELECT city AS name, toUInt32(count()) AS users, round(sum(cap)/1e4,2) AS cap_wan
      FROM (SELECT city, multiIf(cap_base_maint>0,cap_base_maint, cap_base_dr>0,cap_base_dr,
                                 cap_base_peak>0,cap_base_peak, 0) AS cap
            FROM dws_adjustable_scenario_user FINAL)
      WHERE cap>0 GROUP BY name ORDER BY cap_wan DESC""")
    return {"cityCapacity": rows, "_source": {"*": "real: 地市聚合可调池"}}


def ext_radar():
    """用户六维特征(p04)。复用 dws_user_feature_radar。"""
    rows = _rows("""SELECT round(avg(v1_daily_elec_kwh_lg10),3) AS v1, round(avg(v2_daily_max_load_lg10),3) AS v2,
      round(avg(v3_peak_period_elec_kwh_lg10),3) AS v3, round(avg(v4_daily_stability),3) AS v4,
      round(avg(v5_daily_stability),3) AS v5, round(avg(v6_weekly_periodicity),3) AS v6 FROM dws_user_feature_radar""")
    return {"radar": rows[0] if rows else {}, "_source": {"*": "real: dws_user_feature_radar"}}


def ext_plan_stats():
    """三方案可调分项(p13/p15)。"""
    # QA-FIX(2026-08-24): 原实现 sum(actual_load_kw) 是把每户每场历史事件的调节量全部累加,
    # 得到 Σ=11111.81 万kW(≈111GW),约为真实可调总量 745.44 万kW 的 14.9 倍,
    # 且 Σ户数 3480 > 资源池 2229(跨方案重复计数)。可调"能力"应为容量口径而非事件流水累加。
    # 改为与 /api/capacity/summary「方案分项」完全一致的去重优先级口径。
    rows = _rows("""SELECT plan AS name, toUInt32(count()) AS users, round(sum(cap)/1e4,2) AS wan
      FROM (SELECT multiIf(cap_base_maint>0,'集中检修', cap_base_dr>0,'需求响应',
                           cap_base_peak>0,'移峰填谷', '') AS plan,
                   multiIf(cap_base_maint>0,cap_base_maint, cap_base_dr>0,cap_base_dr,
                           cap_base_peak>0,cap_base_peak, 0) AS cap
            FROM dws_adjustable_scenario_user FINAL)
      WHERE cap>0 GROUP BY name ORDER BY wan DESC""")
    return {"planStats": rows, "_source": {"*": "real: dws_adjustable_scenario_user 三方案(去重优先级口径)"}}


def ext_external():
    """外部关联数据(p03):气象极端日 + 碳/价公开常量。"""
    # WB-FIX(2026-08-24): 原写法在【逐小时行级】先过滤 temperature>=38 OR <=0 再 GROUP BY，
    # 于是 tmin/rain 只在"极端温度那几个小时"内聚合——高温日的"日最低温"被算成 39℃(物理荒谬)，
    # "日降水"也只统计了高温时段。改为先按天聚合出真实的日最高/最低温与日累计降水，再筛极端日。
    ext = _rows("""SELECT d, city, tmax, tmin, rain FROM (
        SELECT toString(toDate(data_date_time)) AS d, city,
               round(max(temperature),1) AS tmax, round(min(temperature),1) AS tmin,
               round(sum(precipitation),1) AS rain
        FROM ods_weather_data GROUP BY d, city)
      WHERE tmax>=38 OR tmin<=0 ORDER BY tmax DESC
      LIMIT %d""" % _meta("extremeDayLimit", int))
    cities = _rows("SELECT DISTINCT city FROM ods_weather_data ORDER BY city")
    return {"extremeDays": ext, "weatherCities": [c["city"] for c in cities],
            "gridCarbonFactor": _meta("gridCarbonFactor", float), "ceaCarbonPrice": _meta("ceaCarbonPrice", float),
            "_source": {"extremeDays": "real: ods_weather_data", "weatherCities": "real",
                        "gridCarbonFactor": "public", "ceaCarbonPrice": "public"}}


def ext_protocol():
    """协议转换页(p06)的三组数据:通信规约目录(含报文样例)、设备-协议映射、标准数据模型。
    源:zhejiang_vpp_data_extend —— 属推演/编造数据,与真实数仓物理隔离。
    改库即生效,不必改代码(ext_backend 每次请求会清缓存)。"""
    proto = _rows("SELECT sort_no, proto_name, proto_class, success_rate, delay_ms, raw_sample, std_sample "
                  "FROM %s.s2_protocol FINAL ORDER BY sort_no" % _META_DB)
    devmap = _rows("SELECT sort_no, device_type, proto_name, data_format, convert_note "
                   "FROM %s.s2_device_protocol_map FINAL ORDER BY sort_no" % _META_DB)
    stdm = _rows("SELECT sort_no, model_type, description, color_key "
                 "FROM %s.s2_std_model FINAL ORDER BY sort_no" % _META_DB)
    return {
        # 键名与页面原常量一致,前端换源即可,渲染逻辑不动
        "protocols": [{"name": r["proto_name"], "cls": r["proto_class"],
                       "rate": float(r["success_rate"]), "delay": int(r["delay_ms"]),
                       "raw": r["raw_sample"], "std": r["std_sample"]} for r in proto],
        "devMap": [{"dev": r["device_type"], "proto": r["proto_name"],
                    "fmt": r["data_format"], "note": r["convert_note"]} for r in devmap],
        "stdModel": [{"t": r["model_type"], "desc": r["description"],
                      "colorKey": r["color_key"]} for r in stdm],
        "_source": {"*": "extend: %s.s2_protocol / s2_device_protocol_map / s2_std_model" % _META_DB},
    }


def ext_price_tou():
    """分时电价(p03):分季节的四档电价 + 24 小时时段划分。源:extend 库。"""
    rows = _rows("SELECT season_key, season_name, price_tip, price_peak, price_flat, price_valley, hour_levels "
                 "FROM %s.s1_price_tou FINAL ORDER BY sort_no" % _META_DB)
    out = {}
    for r in rows:
        out[r["season_key"]] = {
            "name": r["season_name"],
            # 键名用中文档位名,与页面原常量 PRICE[s]['尖'] 的取法一致
            "尖": r["price_tip"], "峰": r["price_peak"],
            "平": r["price_flat"], "谷": r["price_valley"],
            "seq": r["hour_levels"],
        }
    return {"price": out, "_source": {"*": "extend: %s.s1_price_tou" % _META_DB}}


def ext_device_collect():
    """采集监控页(p02):设备典型日曲线形状 + 设备实时参数。源:extend 库。
    只出数据(形状/类目/量纲/说明),构图逻辑仍在前端。"""
    cur = _rows("SELECT res_type, chart_title, chart_kind, unit, scale, normalize, categories, shape, note "
                "FROM %s.s1_device_curve FINAL ORDER BY sort_no" % _META_DB)
    par = _rows("SELECT res_type, sort_no, param_name, param_value, unit "
                "FROM %s.s1_device_param FINAL ORDER BY res_type, sort_no" % _META_DB)
    params = {}
    for r in par:
        params.setdefault(r["res_type"], []).append([r["param_name"], r["param_value"], r["unit"]])
    return {
        "curves": [{"res": r["res_type"], "title": r["chart_title"], "kind": r["chart_kind"],
                    "unit": r["unit"], "scale": float(r["scale"]), "normalize": int(r["normalize"]),
                    "cats": r["categories"], "shape": [float(v) for v in r["shape"]],
                    "note": r["note"]} for r in cur],
        "params": params,
        "_source": {"*": "extend: %s.s1_device_curve / s1_device_param" % _META_DB},
    }


def ext_resource_feature():
    """各类资源的调节速率/碳排特性/集群归属(p05 聚合总览)。源:extend 库。"""
    rows = _rows("SELECT res_type, rate, carbon, cluster FROM %s.s2_resource_feature FINAL ORDER BY sort_no" % _META_DB)
    return {"feat": {r["res_type"]: {"rate": int(r["rate"]), "carbon": int(r["carbon"]), "cluster": r["cluster"]}
                     for r in rows},
            "_source": {"*": "extend: %s.s2_resource_feature" % _META_DB}}


def ext_factor_scene():
    """多因子动态修正的场景系数(p11)。时段偏移形态仍由前端计算,这里只给系数。"""
    rows = _rows("SELECT scene_key, scene_name, scene_desc, factor_weather, factor_price, factor_carbon "
                 "FROM %s.s3_factor_scene FINAL ORDER BY sort_no" % _META_DB)
    return {"scenes": [{"key": r["scene_key"], "name": r["scene_name"], "desc": r["scene_desc"],
                        "factors": {"weather": float(r["factor_weather"]), "price": float(r["factor_price"]),
                                    "carbon": float(r["factor_carbon"])}} for r in rows],
            "_source": {"*": "extend: %s.s3_factor_scene" % _META_DB}}


def ext_industry_temp():
    """行业负荷-温度敏感度模型(p13 负荷外特性)。"""
    rows = _rows("SELECT industry, base_wan, cool_sens, heat_sens, ac_share_pct "
                 "FROM %s.s3_industry_temp_model FINAL ORDER BY sort_no" % _META_DB)
    return {"model": {r["industry"]: {"base": float(r["base_wan"]), "cool": float(r["cool_sens"]),
                                      "heat": float(r["heat_sens"]), "ac": float(r["ac_share_pct"])}
                      for r in rows},
            "_source": {"*": "extend: %s.s3_industry_temp_model" % _META_DB}}


def ext_adj_composition():
    """可调能力构成分项(p15 可调特性环形图)。"""
    rows = _rows("SELECT item_name, base_wan, shift_f, color_hex "
                 "FROM %s.s4_adj_composition FINAL ORDER BY sort_no" % _META_DB)
    return {"items": [{"name": r["item_name"], "base": float(r["base_wan"]),
                       "f": float(r["shift_f"]), "col": r["color_hex"]} for r in rows],
            "_source": {"*": "extend: %s.s4_adj_composition" % _META_DB}}


def ext_sim_history():
    """仿真历史记录(p19 历史 + p17 配置回填)。
    原先列表与配置详情分散在两个页面各存一份、按 id 关联,现同源于一张表。"""
    rows = _rows("SELECT sim_id, sim_name, scene, region, coverage_pct, gap_wan, cap_wan, users, "
                 "run_time, ts, starred, strategy, plans, plan_ratios, conds "
                 "FROM %s.s5_sim_history FINAL ORDER BY sort_no" % _META_DB)
    lst, cfg = [], {}
    for r in rows:
        lst.append({"id": r["sim_id"], "nm": r["sim_name"], "sce": r["scene"], "reg": r["region"],
                    "cov": float(r["coverage_pct"]), "gap": float(r["gap_wan"]), "cap": float(r["cap_wan"]),
                    "usr": int(r["users"]), "time": r["run_time"], "ts": int(r["ts"]), "star": int(r["starred"])})
        plans = r["plans"] or []
        ratios = r["plan_ratios"] or []
        c = {"region": r["region"], "scene": r["scene"], "plans": plans,
             "gap": float(r["gap_wan"]), "strategy": r["strategy"],
             "ratios": {p: int(ratios[i]) for i, p in enumerate(plans) if i < len(ratios)}}
        if r["conds"]:
            c["conds"] = r["conds"]
        cfg[r["sim_id"]] = c
    return {"list": lst, "config": cfg,
            "_source": {"*": "extend: %s.s5_sim_history" % _META_DB}}


# 路由表(供 sim_api do_GET 参照;也可 for 循环批量挂)
# 注:调用方应在每次请求前调 reset_cache(),否则参数最多滞后 EXT_META_TTL 秒。
ROUTES = {
    "/api/ext/master": ext_master,
    "/api/ext/resources": ext_resources,
    "/api/ext/load-by-type": ext_load_by_type,
    "/api/ext/province-load": ext_province_load,
    "/api/ext/city-capacity": ext_city_capacity,
    "/api/ext/radar": ext_radar,
    "/api/ext/plan-stats": ext_plan_stats,
    "/api/ext/external": ext_external,
    "/api/ext/protocol": ext_protocol,
    "/api/ext/price-tou": ext_price_tou,
    "/api/ext/device-collect": ext_device_collect,
    "/api/ext/resource-feature": ext_resource_feature,
    "/api/ext/factor-scene": ext_factor_scene,
    "/api/ext/industry-temp": ext_industry_temp,
    "/api/ext/adj-composition": ext_adj_composition,
    "/api/ext/sim-history": ext_sim_history,
}


if __name__ == "__main__":
    # 本地单测:走 SSH 隧道连真库
    import os, json, urllib.request, urllib.parse
    CH = os.environ.get("CH_URL", "http://127.0.0.1:8124"); DB = "zhejiang_vpp_data"
    # 口令从环境变量读:本文件权限 644,不能把凭据写进源码
    HDR = {"X-ClickHouse-User": os.environ.get("CH_USER", "vpp_ro"),
           "X-ClickHouse-Key": os.environ.get("CH_PASS", "")}
    def _tunnel_rows(sql):
        req = urllib.request.Request("%s/?database=%s&default_format=JSONEachRow" % (CH, DB),
                                     data=sql.encode(), headers=HDR)
        txt = urllib.request.urlopen(req, timeout=40).read().decode()
        return [json.loads(l) for l in txt.splitlines() if l.strip()]
    bind(_tunnel_rows)
    for path, fn in ROUTES.items():
        try:
            r = fn()
            k = list(r.keys())[0]
            v = r[k]
            summ = (v if isinstance(v, (int, float, str)) else
                    ("%d 项" % len(v) if isinstance(v, (list, dict)) else type(v).__name__))
            print("✓ %-28s %s = %s" % (path, k, summ))
        except Exception as e:
            print("✗ %-28s %s" % (path, str(e)[:80]))
