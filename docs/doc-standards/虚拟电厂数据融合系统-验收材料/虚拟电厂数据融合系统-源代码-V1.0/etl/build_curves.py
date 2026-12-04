#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""数仓重建 ETL · ADS 15min 曲线层(全历史物化,提升完整性)。
省/市/区县/行业(省级)= 全历史(所有日期);行业市/县级 = 快照(全历史不可行:数千组合×千日×96)。
两阶段:① base(各日各点 current_load+user_count,按年分批)② 窗口派生(prev_day/week_avg/today_max/history_peak…)。
mom_ratio=用电量环比:近30日日用电量之和 vs 前30日之和,按 (维度,data_date) 计一个标量写入当日全部96点;
前30日窗口不足 30 天时置 0(否则分母只含一两天会算出数百倍虚高),故各维度前 59 天恒为 0。
原子切换:建 _new → EXCHANGE TABLES → drop。幂等。"""
import os, sys, urllib.request
CH=os.environ.get("CH_URL","http://100.116.130.126:8123"); DB="zhejiang_vpp_data"
_HDR={"X-ClickHouse-User":os.environ.get("CH_USER","default"),"X-ClickHouse-Key":os.environ.get("CH_PASS","")}
def x(sql,t=600):
    r=urllib.request.Request(CH+"/?database=%s&max_execution_time=%d"%(DB,t),data=sql.encode(),headers=_HDR)
    try: return urllib.request.urlopen(r,timeout=t+20).read().decode()
    except urllib.error.HTTPError as e: print("CH ERR:",e.read().decode()[:400]); raise
UNPIVOT=",".join("(%d,'%02d:%02d',min%02d%02d)"%(i,i//4,(i%4)*15,i//4,(i%4)*15) for i in range(96))
MX="(SELECT max(data_date) FROM ods_load_data)"  # 快照表用
IND="if(p.industry2!='',replaceRegexpOne(p.industry2,'^([（(][一二三四五六七八九十0-9]+[）)]|[0-9]+\\.|[一二三四五六七八九十]+、|[⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽⑾⑿①②③④⑤⑥⑦⑧⑨⑩]+)\\s*',''),replaceRegexpOne(p.industry1,'^([（(][一二三四五六七八九十0-9]+[）)]|[0-9]+\\.|[一二三四五六七八九十]+、|[⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽⑾⑿①②③④⑤⑥⑦⑧⑨⑩]+)\\s*',''))"

COLS="""data_date Date, %s, time_point UInt8, time_str String,
  current_load Decimal(18,4), prev_day_current_load Nullable(Decimal(18,4)), this_week_avg_load Nullable(Decimal(18,4)),
  today_predicted_load_diff Nullable(Decimal(18,4)), history_peak_max_load Nullable(Decimal(18,4)),
  today_max_load Nullable(Decimal(18,4)), today_max_time Nullable(String), today_min_load Nullable(Decimal(18,4)),
  today_peak_valley_max_diff Nullable(Decimal(18,4)), last_3month_avg_daily_power Nullable(Decimal(18,4)),
  day_on_day_ratio Nullable(Decimal(18,4)), mom_ratio Nullable(Decimal(18,4)),
  user_count Nullable(UInt32), real_user_count Nullable(UInt32), update_time DateTime DEFAULT now()"""
INSCOLS="data_date,%s,time_point,time_str,current_load,prev_day_current_load,this_week_avg_load,today_predicted_load_diff,history_peak_max_load,today_max_load,today_max_time,today_min_load,today_peak_valley_max_diff,last_3month_avg_daily_power,day_on_day_ratio,mom_ratio,user_count,real_user_count"

FULL={
"ads_province_15min":dict(cols="province String",sel="'浙江' AS province",join="",keys="province"),
"ads_province_city_15min":dict(cols="province String, city String",sel="'浙江' AS province, p.city AS city",
   join="INNER JOIN (SELECT user_no,city FROM ods_user_profile_data) p USING(user_no)",keys="province,city"),
"ads_province_city_county_15min":dict(cols="province String, city String, county String",
   sel="'浙江' AS province, p.city AS city, p.county AS county",
   join="INNER JOIN (SELECT user_no,city,county FROM ods_user_profile_data) p USING(user_no)",keys="province,city,county"),
"ads_industry_province_15min":dict(cols="province String, industry String",sel="'浙江' AS province, %s AS industry"%IND,
   join="INNER JOIN (SELECT user_no,industry1,industry2 FROM ods_user_profile_data) p USING(user_no)",keys="province,industry"),
}
SNAP={
"ads_industry_province_city_15min":dict(cols="province String, city String, industry String",sel="'浙江' AS province, p.city AS city, %s AS industry"%IND,
   join="INNER JOIN (SELECT user_no,city,industry1,industry2 FROM ods_user_profile_data) p USING(user_no)",keys="province,city,industry"),
"ads_industry_province_city_county_15min":dict(cols="province String, city String, county String, industry String",sel="'浙江' AS province, p.city AS city, p.county AS county, %s AS industry"%IND,
   join="INNER JOIN (SELECT user_no,city,county,industry1,industry2 FROM ods_user_profile_data) p USING(user_no)",keys="province,city,county,industry"),
}

def build_full(tbl):
    d=FULL[tbl]; keys=d["keys"]; nt=tbl+"_new"; bt=tbl+"_base"
    print("== %s (全历史)=="%tbl)
    x("DROP TABLE IF EXISTS %s"%nt); x("DROP TABLE IF EXISTS %s"%bt)
    x("""CREATE TABLE %s (%s, data_date Date, time_point UInt8, time_str String, current_load Decimal(18,4), user_count UInt32)
      ENGINE=MergeTree PARTITION BY toYYYYMM(data_date) ORDER BY (%s,data_date,time_point)"""%(bt,d["cols"],keys))
    months=[y*100+m for y in (2023,2024,2025,2026) for m in range(1,13)]
    for ym in months:  # 按月分批,避免全年 unpivot 上亿虚拟行超时
        x("""INSERT INTO %s SELECT %s, data_date, g.1, g.2, round(sum(g.3),4), uniqExact(l.user_no)
          FROM ods_load_data l %s ARRAY JOIN [%s] AS g WHERE toYYYYMM(data_date)=%d GROUP BY %s, data_date, g.1, g.2"""
          %(bt,d["sel"],d["join"],UNPIVOT,ym,keys),t=300)
    x("""CREATE TABLE %s (%s) ENGINE=ReplacingMergeTree(update_time) PARTITION BY toYYYYMM(data_date) ORDER BY (%s,data_date,time_point)"""%(nt,COLS%d["cols"],keys))
    x("""INSERT INTO %s (%s)
      SELECT w.data_date, %s, w.time_point, w.time_str, w.current_load,
        w.prev_day, round(w.week_avg,4), toDecimal64(0,4), round(w.hist,4),
        dm.tmax, dm.tmt, dm.tmin, round(dm.tmax-dm.tmin,4),
        round(w.l3m*96*0.25,4),
        if(w.prev_day>0, round((w.current_load-w.prev_day)/w.prev_day*100,4), toDecimal64(0,4)),
        if(dm.n30=30 AND dm.p30>0, toDecimal64(round((dm.m30-dm.p30)/dm.p30*100,4),4), toDecimal64(0,4)), w.user_count, w.user_count
      FROM (
        SELECT %s, data_date, time_point, time_str, current_load, user_count,
          anyOrNull(current_load) OVER w_lag AS prev_day,
          avg(current_load) OVER w_week AS week_avg,
          max(current_load) OVER w_hist AS hist,
          avg(current_load) OVER w_l3m AS l3m
        FROM %s
        WINDOW
          w_lag  AS (PARTITION BY %s, time_point ORDER BY data_date ROWS BETWEEN 1 PRECEDING AND 1 PRECEDING),
          w_week AS (PARTITION BY %s, time_point ORDER BY data_date ROWS BETWEEN 6 PRECEDING AND CURRENT ROW),
          w_l3m  AS (PARTITION BY %s, time_point ORDER BY data_date ROWS BETWEEN 89 PRECEDING AND CURRENT ROW),
          w_hist AS (PARTITION BY %s ORDER BY data_date ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
      ) w
      INNER JOIN (
        SELECT %s, data_date, tmax, tmin, tmt,
          sum(day_kwh) OVER (PARTITION BY %s ORDER BY data_date ROWS BETWEEN 29 PRECEDING AND CURRENT ROW) AS m30,
          sum(day_kwh) OVER (PARTITION BY %s ORDER BY data_date ROWS BETWEEN 59 PRECEDING AND 30 PRECEDING) AS p30,
          count() OVER (PARTITION BY %s ORDER BY data_date ROWS BETWEEN 59 PRECEDING AND 30 PRECEDING) AS n30
        FROM (SELECT %s, data_date, max(current_load) tmax, min(current_load) tmin,
                argMax(time_str,current_load) tmt, toFloat64(sum(current_load))*0.25 AS day_kwh
              FROM %s GROUP BY %s, data_date)
      ) dm
        USING(%s, data_date)
    """%(nt,INSCOLS%keys, keys, keys, bt, keys, keys, keys, keys, keys, keys, keys, keys, keys, bt, keys, keys),t=600)
    x("EXCHANGE TABLES %s AND %s"%(tbl,nt))
    x("DROP TABLE IF EXISTS %s"%nt); x("DROP TABLE IF EXISTS %s"%bt)
    print("  行数",x("SELECT count() FROM %s"%tbl).strip(),"| 日期数",x("SELECT uniqExact(data_date) FROM %s"%tbl).strip())

def build_snap(tbl):
    d=SNAP[tbl]; keys=d["keys"]; nt=tbl+"_new"
    print("== %s (快照)=="%tbl); x("DROP TABLE IF EXISTS %s"%nt)
    x("""CREATE TABLE %s (%s) ENGINE=ReplacingMergeTree(update_time) PARTITION BY toYYYYMM(data_date) ORDER BY (%s,data_date,time_point)"""%(nt,COLS%d["cols"],keys))
    x("""INSERT INTO %s (%s)
    WITH base AS (SELECT %s, data_date AS dd, g.1 AS tp, g.2 AS ts, sum(g.3) AS load, uniqExact(l.user_no) AS uc
      FROM ods_load_data l %s ARRAY JOIN [%s] AS g WHERE data_date >= %s-7 GROUP BY %s, dd, tp, ts),
     day AS (SELECT %s, tp, any(ts) ts, round(sumIf(load,dd=%s),4) cl, round(sumIf(load,dd=%s-1),4) prv,
        round(avg(load),4) wavg, round(max(load),4) hist, maxIf(uc,dd=%s) uc FROM base GROUP BY %s, tp),
     ds AS (SELECT %s, max(cl) tmax, min(cl) tmin, argMax(ts,cl) tmt, round(sum(cl)*0.25,4) den FROM day GROUP BY %s)
    SELECT %s AS data_date, %s, day.tp, day.ts, day.cl, day.prv, day.wavg, toDecimal64(0,4), day.hist,
      ds.tmax, ds.tmt, ds.tmin, round(ds.tmax-ds.tmin,4), ds.den,
      if(day.prv>0, round((day.cl-day.prv)/day.prv*100,4), toDecimal64(0,4)), toDecimal64(0,4), day.uc, day.uc
    FROM day INNER JOIN ds USING(%s)"""%(nt,INSCOLS%keys,d["sel"],d["join"],UNPIVOT,MX,keys,keys,MX,MX,MX,keys,keys,keys,MX,keys,keys),t=400)
    x("EXCHANGE TABLES %s AND %s"%(tbl,nt)); x("DROP TABLE IF EXISTS %s"%nt)
    print("  行数",x("SELECT count() FROM %s"%tbl).strip())

if __name__=="__main__":
    args=sys.argv[1:]
    for t in (args or list(FULL)+list(SNAP)):
        (build_full if t in FULL else build_snap)(t)
