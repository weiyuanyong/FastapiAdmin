#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""数仓重建 ETL · dws_adjustable_scenario_user(57列,含真实场景分类)。
plan: 移峰填谷→peak / 需求响应→dr / 集中检修→maint。cap_base=max(actual_load_kw),valid=去重日期。
suggest_period_* 取该方案【最近一次】的实际时段(argMaxIf by data_date):
  后端「总可调电量 = 容量 × 该时段时长」直接吃这个字段,用 anyIf 会让同一份输入两次重建给出不同电量。
场景按 adjustable 记录 data_date + 该市天气/节假日分类:
  summer=月7-9  winter=月12/1/2  heat=日最高温≥35  cold=日最低温≤2
  rainstorm(强降雨)=日累计降水≥10mm  —— 中雨及以上(GB/T 28592)。≥50(暴雨)/≥25(大雨) 在全部 33 个
      业务日里分别命中 0 天 / 1 天,判据恒空,故按标准相邻档下调一级,名称同步改为「强降雨」。
  freezerain(雨雪冰冻)=最低温≤2 且 日降水≥0.5mm —— 判据不下调,再放宽就不是冰冻。
  gale5(大风Ⅰ级)=wind_level≥4  gale6(大风Ⅱ级)=wind_level≥5
      —— 原 ≥5/≥6。全省四年只有 25 个「城·日」达 6 级且无一撞上业务日,原 gale6 判据恒空;各下调一级。
  holiday=节假日(workday=0且有名)
  天气判据一律前置 wn>0:LEFT JOIN 关不上时 ClickHouse(join_use_nulls=0) 补的是类型默认值 0 而非 NULL,
      `tmin<=2` 会因 0<=2 恒成立 —— 无气象的丽水 599/599 条实绩全部被判成「低温」。加 wn>0 后,
      无气象的市天气类场景一律判假,走基准值参与,不再产生假实绩。
  幂等 ReplacingMergeTree。"""
import os, urllib.request
CH=os.environ.get("CH_URL","http://100.116.130.126:8123"); DB="zhejiang_vpp_data"
_HDR={"X-ClickHouse-User":os.environ.get("CH_USER","default"),"X-ClickHouse-Key":os.environ.get("CH_PASS","")}
def x(sql,t=240):
    r=urllib.request.Request(CH+"/?database=%s&max_execution_time=%d"%(DB,t),data=sql.encode(),headers=_HDR)
    try: return urllib.request.urlopen(r,timeout=t+15).read().decode()
    except urllib.error.HTTPError as e: print("CH ERR:",e.read().decode()[:400]); raise
RE=r"^([（(][一二三四五六七八九十0-9]+[）)]|[0-9]+\.|[一二三四五六七八九十]+、|[⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽⑾⑿①②③④⑤⑥⑦⑧⑨⑩]+)\s*"  # 行业门类前缀清洗
SCEN=[("summer","is_summer"),("winter","is_winter"),("heat","is_heat"),("cold","is_cold"),
      ("rainstorm","is_rain"),("freezerain","is_frz"),("gale5","is_g5"),("gale6","is_g6"),("holiday","is_hol")]
# 场景列 SELECT(peak=移峰填谷, dr=需求响应)
scen_sel=[]
for s,cond in SCEN:
    scen_sel.append("maxIf(kw, plan_name='移峰填谷' AND %s) AS cap_%s_peak"%(cond,s))
    scen_sel.append("uniqExactIf(dd, plan_name='移峰填谷' AND %s) AS n_%s_peak"%(cond,s))
    scen_sel.append("maxIf(kw, plan_name='需求响应' AND %s) AS cap_%s_dr"%(cond,s))
    scen_sel.append("uniqExactIf(dd, plan_name='需求响应' AND %s) AS n_%s_dr"%(cond,s))
scen_out=",".join("cap_%s_peak,n_%s_peak,cap_%s_dr,n_%s_dr"%(s,s,s,s) for s,_ in SCEN)
sql="""INSERT INTO dws_adjustable_scenario_user
 (user_no,user_name,province,city,county,station,industry1,industry2,device_type,plans,
  cap_base_peak,valid_peak,cap_base_dr,valid_dr,cap_base_maint,valid_maint,%s,
  suggest_period_peak,suggest_period_dr,suggest_period_maint,data_version)
WITH wd AS (
  SELECT city, toDate(data_date_time) dd, max(temperature) tmax, min(temperature) tmin,
         sum(precipitation) psum, max(wind_level) wmax, count() wn FROM ods_weather_data GROUP BY city, dd ),
 rec AS (
  SELECT a.user_no AS user_no, a.plan_name AS plan_name, a.actual_load_kw AS kw, a.data_date AS dd,
    a.plan_start_time AS st, a.plan_end_time AS et,
    p.user_name AS user_name, p.province AS province, p.city AS city, p.county AS county, p.station AS station,
    replaceRegexpOne(p.industry1,'^([（(][一二三四五六七八九十0-9]+[）)]|[0-9]+\.|[一二三四五六七八九十]+、|[⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽⑾⑿①②③④⑤⑥⑦⑧⑨⑩]+)\s*','') AS industry1, if(p.industry2!='',replaceRegexpOne(p.industry2,'^([（(][一二三四五六七八九十0-9]+[）)]|[0-9]+\.|[一二三四五六七八九十]+、|[⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽⑾⑿①②③④⑤⑥⑦⑧⑨⑩]+)\s*',''),replaceRegexpOne(p.industry1,'^([（(][一二三四五六七八九十0-9]+[）)]|[0-9]+\.|[一二三四五六七八九十]+、|[⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽⑾⑿①②③④⑤⑥⑦⑧⑨⑩]+)\s*','')) AS industry2, p.device_type AS device_type,
    toMonth(a.data_date) IN (7,8,9) AS is_summer, toMonth(a.data_date) IN (12,1,2) AS is_winter,
    (w.wn>0 AND w.tmax>=35) AS is_heat, (w.wn>0 AND w.tmin<=2) AS is_cold,
    (w.wn>0 AND w.psum>=10) AS is_rain, (w.wn>0 AND w.tmin<=2 AND w.psum>=0.5) AS is_frz,
    (w.wn>0 AND w.wmax>=4) AS is_g5, (w.wn>0 AND w.wmax>=5) AS is_g6,
    a.data_date IN (SELECT data_date FROM ods_holidays_data WHERE workday=0 AND name!='') AS is_hol
  FROM ods_adjustable_capacity a
  INNER JOIN ods_user_profile_data p ON a.user_no=p.user_no
  LEFT JOIN wd w ON p.city=w.city AND a.data_date=w.dd )
SELECT user_no, any(user_name), any(province), any(city), any(county), any(station),
  any(industry1), any(industry2), any(device_type), groupUniqArray(plan_name),
  maxIf(kw,plan_name='移峰填谷'), uniqExactIf(dd,plan_name='移峰填谷'),
  maxIf(kw,plan_name='需求响应'), uniqExactIf(dd,plan_name='需求响应'),
  maxIf(kw,plan_name='集中检修'), uniqExactIf(dd,plan_name='集中检修'),
  %s,
  argMaxIf(concat(st,'-',et),dd,plan_name='移峰填谷'), argMaxIf(concat(st,'-',et),dd,plan_name='需求响应'),
  argMaxIf(concat(st,'-',et),dd,plan_name='集中检修'), 'v4-scene-recalib'
FROM rec GROUP BY user_no"""%(scen_out, ",".join(scen_sel))
if __name__ == "__main__":
    print("== 重建 dws_adjustable_scenario_user(场景分类)==")
    x("TRUNCATE TABLE dws_adjustable_scenario_user"); x(sql)
    n=x("SELECT count() FROM dws_adjustable_scenario_user").strip()
    print("  用户数",n)
    print("  场景覆盖(有实绩用户数):")
    for s,_ in SCEN:
        c=x("SELECT countIf(n_%s_peak>0 OR n_%s_dr>0) FROM dws_adjustable_scenario_user"%(s,s)).strip()
        print("    %-10s %s 户"%(s,c))
