#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""数仓重建 · 2026 数据模拟(确定性 YoY,显式标记,可隔离/可删)。
吸取上游 E 级'假数据混入'教训:① 确定性(每户YoY均值夹[0.95,1.25],无随机);
② 标记:load/weather 写 SIM_2026_YOY;adjustable 无标记列→以 year=2026 为天然标记(真实仅到2025);
③ 可溯可删:DELETE 见 cleanup。"""
import os, urllib.request
CH=os.environ.get("CH_URL","http://100.116.130.126:8123"); DB="zhejiang_vpp_data"
_HDR={"X-ClickHouse-User":os.environ.get("CH_USER","default"),"X-ClickHouse-Key":os.environ.get("CH_PASS","")}
def x(sql,t=600):
    r=urllib.request.Request(CH+"/?database=%s&max_execution_time=%d"%(DB,t),data=sql.encode(),headers=_HDR)
    try: return urllib.request.urlopen(r,timeout=t+20).read().decode()
    except urllib.error.HTTPError as e: print("CH ERR:",e.read().decode()[:400]); raise
MINS=["min%02d%02d"%(i//4,(i%4)*15) for i in range(96)]; ARR="["+",".join(MINS)+"]"
# 幂等清理旧模拟
x("ALTER TABLE ods_load_data DELETE WHERE etl_remark='SIM_2026_YOY'",t=180)
x("ALTER TABLE ods_adjustable_capacity DELETE WHERE toYear(data_date)=2026",t=120)
x("ALTER TABLE ods_weather_data DELETE WHERE update_by='SIM_2026_YOY'",t=120)
print("== 2026 负荷(2025×每户YoY)==")
mins_scaled=",".join("toDecimal64(%s*g.gf,4)"%m for m in MINS)
x("""INSERT INTO ods_load_data (user_no,annual_max_load,annual_power_consumption,data_date,%s,etl_flag,etl_remark)
WITH ue AS (SELECT user_no, toYear(data_date) y, sum(arraySum(%s)) e FROM ods_load_data WHERE etl_remark!='SIM_2026_YOY' GROUP BY user_no,y),
 g AS (SELECT user_no, greatest(0.95, least(1.25, ifNull(
   (toFloat64(anyIf(e,y=2025))/nullIf(toFloat64(anyIf(e,y=2024)),0)+toFloat64(anyIf(e,y=2024))/nullIf(toFloat64(anyIf(e,y=2023)),0))/2
   , 1.0))) gf
   FROM ue GROUP BY user_no HAVING anyIf(e,y=2025)>0)
SELECT l.user_no, toDecimal64(l.annual_max_load*g.gf,4), toDecimal64(l.annual_power_consumption*g.gf,4),
  addYears(l.data_date,1), %s, 9, 'SIM_2026_YOY'
FROM ods_load_data l INNER JOIN g ON l.user_no=g.user_no
WHERE toYear(l.data_date)=2025 AND l.etl_remark!='SIM_2026_YOY'"""%(",".join(MINS),ARR,mins_scaled))
print("  2026 load 行:",x("SELECT count() FROM ods_load_data WHERE etl_remark='SIM_2026_YOY'").strip())
print("== 2026 可调实绩(2025×1.084,year=2026 为标记)==")
x("""INSERT INTO ods_adjustable_capacity (user_no,data_date,user_name,plan_name,plan_type,plan_start_time,plan_end_time,actual_load_kw,adjust_type,update_time)
SELECT user_no, addYears(data_date,1), user_name, plan_name, plan_type, toString(addYears(parseDateTimeBestEffort(plan_start_time),1)), toString(addYears(parseDateTimeBestEffort(plan_end_time),1)),
  toDecimal64(actual_load_kw*1.084,4), adjust_type, now()
FROM ods_adjustable_capacity WHERE toYear(data_date)=2025""")
print("  2026 adj 行:",x("SELECT count() FROM ods_adjustable_capacity WHERE toYear(data_date)=2026").strip())
print("== 2026 天气(复制2025气候)==")
x("""INSERT INTO ods_weather_data (province,city,data_date_time,temperature,humidity,wind_speed,weather_status,update_by,precipitation,wind_level)
SELECT province,city,addYears(data_date_time,1),temperature,humidity,wind_speed,weather_status,'SIM_2026_YOY',precipitation,wind_level
FROM ods_weather_data WHERE toYear(data_date_time)=2025 AND update_by!='SIM_2026_YOY'""")
print("  2026 weather 行:",x("SELECT count() FROM ods_weather_data WHERE update_by='SIM_2026_YOY'").strip())
print("== 校验:全省年总电量(2026应≈2025×1.08)==")
print("  ",x("SELECT toYear(data_date) y, round(sum(arraySum(%s))*0.25/1e8,2) twh, uniqExact(user_no) u FROM ods_load_data WHERE toYear(data_date)>=2024 GROUP BY y ORDER BY y FORMAT TSV"%ARR).replace("\n"," | "))
