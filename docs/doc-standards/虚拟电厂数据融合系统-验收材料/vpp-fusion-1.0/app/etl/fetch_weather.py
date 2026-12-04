#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""实时气象取数 —— 11 地市当前实况 + 当日汇总，写入 zhejiang_vpp_data.ods_weather_live。

为什么单独建表而不写 ods_weather_data：
  ods_weather_data 是历史实测导入 + 2026 全年一次性生成的序列，是场景表
  dws_adjustable_scenario_user 的判据依据。往里灌实时值会让历史口径漂移，
  已经跑过的场景标定结果就复现不出来了。实时值单独一张表，各取所需。

数据源 Open-Meteo（https://open-meteo.com）：
  免费、无需 API key、无需注册，current 粒度 15 分钟，时区直接要 Asia/Shanghai。
  一次调用可传多组经纬度，11 个地市合成一次请求，不做 11 次。
  出站只发经纬度，不携带平台任何数据。

幂等：ReplacingMergeTree(fetched_at) ORDER BY city，一市一行，重复执行只覆盖不堆积。
"""
import os, json, urllib.request, urllib.parse, datetime, sys

CH   = os.environ.get("CH_URL", "http://100.116.130.126:8123")
DB   = "zhejiang_vpp_data"
_HDR = {"X-ClickHouse-User": os.environ.get("CH_USER", "default"),
        "X-ClickHouse-Key":  os.environ.get("CH_PASS", "")}
API  = "https://api.open-meteo.com/v1/forecast"
TIMEOUT = int(os.environ.get("WX_TIMEOUT", "25"))

# 11 地市政府驻地经纬度
CITIES = [
    ("杭州", 30.2741, 120.1551), ("宁波", 29.8683, 121.5440),
    ("温州", 27.9938, 120.6994), ("嘉兴", 30.7522, 120.7500),
    ("湖州", 30.8703, 120.0933), ("绍兴", 30.0023, 120.5810),
    ("金华", 29.0784, 119.6474), ("衢州", 28.9700, 118.8593),
    ("舟山", 29.9853, 122.2072), ("台州", 28.6560, 121.4206),
    ("丽水", 28.4517, 119.9219),
]

# WMO 天气代码 → 中文（Open-Meteo 用的是世界气象组织标准码）
WMO = {
    0:"晴", 1:"晴间多云", 2:"多云", 3:"阴",
    45:"雾", 48:"霜雾",
    51:"毛毛雨·弱", 53:"毛毛雨", 55:"毛毛雨·强",
    56:"冻毛毛雨·弱", 57:"冻毛毛雨·强",
    61:"小雨", 63:"中雨", 65:"大雨",
    66:"冻雨·弱", 67:"冻雨·强",
    71:"小雪", 73:"中雪", 75:"大雪", 77:"雪粒",
    80:"阵雨·弱", 81:"阵雨", 82:"阵雨·强",
    85:"阵雪·弱", 86:"阵雪·强",
    95:"雷阵雨", 96:"雷阵雨伴冰雹·弱", 99:"雷阵雨伴冰雹·强",
}

# 蒲福风级：按 km/h 上界切档，与 ods_weather_data.wind_level 同口径
BEAUFORT = [1.0, 5.5, 11.9, 19.7, 28.4, 38.8, 49.9, 61.8, 74.6, 88.1, 102.4, 117.4]
def beaufort(kmh):
    for i, ub in enumerate(BEAUFORT):
        if kmh < ub:
            return i
    return 12

DDL = """CREATE TABLE IF NOT EXISTS %s.ods_weather_live(
  province String,
  city String,
  obs_time DateTime,          -- 数据源给出的观测时刻（Asia/Shanghai）
  temperature Decimal(18,4),  -- ℃
  apparent    Decimal(18,4),  -- 体感 ℃
  humidity    Decimal(18,4),  -- %%
  precipitation Decimal(18,4),-- 当前小时降水 mm
  wind_speed  Decimal(18,4),  -- km/h
  wind_level  UInt8,          -- 蒲福风级
  weather_code UInt16,        -- WMO 码
  weather_text String,
  tmax_today  Decimal(18,4),
  tmin_today  Decimal(18,4),
  prcp_today  Decimal(18,4),
  wind_max_today Decimal(18,4),
  source String,
  fetched_at DateTime
) ENGINE = ReplacingMergeTree(fetched_at) ORDER BY city""" % DB


def x(sql, t=90):
    r = urllib.request.Request(CH + "/?database=%s&max_execution_time=%d" % (DB, t),
                               data=sql.encode("utf-8"), headers=_HDR)
    try:
        return urllib.request.urlopen(r, timeout=t + 10).read().decode()
    except urllib.error.HTTPError as e:
        sys.stderr.write("CH ERR: %s\n" % e.read().decode()[:400]); raise


def esc(s):
    return str(s).replace("\\", "\\\\").replace("'", "\\'")


def fetch():
    q = urllib.parse.urlencode({
        "latitude":  ",".join("%.4f" % c[1] for c in CITIES),
        "longitude": ",".join("%.4f" % c[2] for c in CITIES),
        "current":   "temperature_2m,apparent_temperature,relative_humidity_2m,"
                     "precipitation,wind_speed_10m,weather_code",
        "daily":     "temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max",
        "timezone":  "Asia/Shanghai",
        "forecast_days": 1,
    })
    req = urllib.request.Request(API + "?" + q, headers={"User-Agent": "vpp-yc/1.0"})
    raw = urllib.request.urlopen(req, timeout=TIMEOUT).read().decode()
    d = json.loads(raw)
    return d if isinstance(d, list) else [d]      # 单点时返回对象，多点时返回数组


def main():
    js = fetch()
    if len(js) != len(CITIES):
        raise RuntimeError("返回条数 %d 与城市数 %d 不符" % (len(js), len(CITIES)))
    now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    vals = []
    for (name, _la, _lo), r in zip(CITIES, js):
        c = r.get("current") or {}
        dy = r.get("daily") or {}
        def d0(k, dv=0.0):
            v = dy.get(k)
            return (v[0] if isinstance(v, list) and v else dv)
        ws = float(c.get("wind_speed_10m") or 0)
        code = int(c.get("weather_code") or 0)
        obs = (c.get("time") or "").replace("T", " ")
        if len(obs) == 16:
            obs += ":00"
        vals.append(
            "('浙江','%s','%s',%.2f,%.2f,%.2f,%.2f,%.2f,%d,%d,'%s',%.2f,%.2f,%.2f,%.2f,'open-meteo','%s')"
            % (esc(name), obs or now,
               float(c.get("temperature_2m") or 0), float(c.get("apparent_temperature") or 0),
               float(c.get("relative_humidity_2m") or 0), float(c.get("precipitation") or 0),
               ws, beaufort(ws), code, esc(WMO.get(code, "未知")),
               float(d0("temperature_2m_max")), float(d0("temperature_2m_min")),
               float(d0("precipitation_sum")), float(d0("wind_speed_10m_max")), now))
    x(DDL)
    x("INSERT INTO ods_weather_live (province,city,obs_time,temperature,apparent,humidity,"
      "precipitation,wind_speed,wind_level,weather_code,weather_text,tmax_today,tmin_today,"
      "prcp_today,wind_max_today,source,fetched_at) VALUES " + ",".join(vals))
    x("OPTIMIZE TABLE ods_weather_live FINAL")
    n = x("SELECT count() FROM ods_weather_live").strip()
    print("[%s] 已更新 %d 个地市，表内 %s 行" % (now, len(vals), n))
    for (name, _a, _b), r in zip(CITIES, js):
        c = r.get("current") or {}
        print("   %-4s %5.1f℃  湿度 %3.0f%%  风 %4.1f km/h  %s"
              % (name, float(c.get("temperature_2m") or 0),
                 float(c.get("relative_humidity_2m") or 0),
                 float(c.get("wind_speed_10m") or 0),
                 WMO.get(int(c.get("weather_code") or 0), "未知")))


if __name__ == "__main__":
    main()
