#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""数仓重建 · 天气敏感预测增强(已标定:当前禁用 K=0)。
模型:天气修正预测 = 基线×(1 + k×(当日均温−近7日均温)×制冷时段权重);
     today_predicted_load_diff = current_load − 天气修正预测(curve_rich 还原 predicted=cur−diff)。

⚠️ 标定结论(2024-2025 省级 7 万样本网格搜索 k):
   纯基线(昨日+周均)MAPE=2.860%,最优 k=0.001 MAPE=2.855% —— 改善仅 0.005 点,无意义。
   原因:持续性基线已隐含天气(昨日负荷本就含昨日天气),再加温度修正不改善、k 偏大反而变差。
   故 **K=0(禁用)**,today_predicted_load_diff 保持 0,负荷预测仍为纯基线外推。
   本脚本保留为:① 标定方法留档 ② 未来接入真实天气驱动 ML 模型时的写入钩子(把模型残差写该列即自动接管)。

从既有曲线表 + 天气 join 重算该列(不重算 unpivot),_new→EXCHANGE 原子切换。"""
import os, sys, urllib.request
CH=os.environ.get("CH_URL","http://100.116.130.126:8123"); DB="zhejiang_vpp_data"
_HDR={"X-ClickHouse-User":os.environ.get("CH_USER","default"),"X-ClickHouse-Key":os.environ.get("CH_PASS","")}
def x(sql,t=300):
    r=urllib.request.Request(CH+"/?database=%s&max_execution_time=%d"%(DB,t),data=sql.encode(),headers=_HDR)
    try: return urllib.request.urlopen(r,timeout=t+20).read().decode()
    except urllib.error.HTTPError as e: print("CH ERR:",e.read().decode()[:400]); raise
K=0.0  # 温度敏感系数(每℃);标定证明无增益,禁用(=0)。真要试可调大并复核 MAPE。
# 制冷时段权重:11-21 时午后峰=1.0,其余=0.4
SHAPE="if((time_point >= 44) AND (time_point <= 84), 1.0, 0.4)"  # tp44=11:00, tp84=21:00
W1,W2=0.6,0.4  # 基线权重(与 forecast 算法默认一致)

# 各表:维度列 / 温度按城市 join(province 用全省均温)
TABLES={
"ads_province_15min": dict(cols_pass="province",
   wt="(SELECT toDate(data_date_time) dd, avg(temperature) t, "
      "avg(avg(temperature)) OVER (ORDER BY toDate(data_date_time) ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) t7 "
      "FROM ods_weather_data GROUP BY dd)",
   join_on="p.data_date=wt.dd"),
"ads_province_city_15min": dict(cols_pass="province, city",
   wt="(SELECT city AS wcity, toDate(data_date_time) dd, avg(temperature) t, "
      "avg(avg(temperature)) OVER (PARTITION BY city ORDER BY toDate(data_date_time) ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) t7 "
      "FROM ods_weather_data GROUP BY city, dd)",
   join_on="p.data_date=wt.dd AND p.city=wt.wcity"),
}
ALLCOLS=("data_date,%s,time_point,time_str,current_load,prev_day_current_load,this_week_avg_load,"
         "today_predicted_load_diff,history_peak_max_load,today_max_load,today_max_time,today_min_load,"
         "today_peak_valley_max_diff,last_3month_avg_daily_power,day_on_day_ratio,mom_ratio,user_count,real_user_count")

def build(tbl):
    d=TABLES[tbl]; cp=d["cols_pass"]; nt=tbl+"_new"
    print("== %s 天气修正 =="%tbl)
    x("DROP TABLE IF EXISTS %s"%nt)
    x("CREATE TABLE %s AS %s"%(nt,tbl))  # 同构
    # baseline = w1*prev_day + w2*week_avg;天气修正预测 = baseline*(1+k*(t-t7)*shape);diff = current - 修正预测
    x("""INSERT INTO %s (%s)
      SELECT p.data_date, %s, p.time_point, p.time_str, p.current_load, p.prev_day_current_load, p.this_week_avg_load,
        multiIf(
          (toFloat64(p.prev_day_current_load)*%f + toFloat64(p.this_week_avg_load)*%f) <= 0, toDecimal64(0,4),
          isNull(wt.t) OR isNull(wt.t7), toDecimal64(0,4),
          toDecimal64( toFloat64(p.current_load) -
            (toFloat64(p.prev_day_current_load)*%f + toFloat64(p.this_week_avg_load)*%f)
            * (1 + %f * (wt.t - wt.t7) * (%s)), 4)
        ) AS today_predicted_load_diff,
        p.history_peak_max_load, p.today_max_load, p.today_max_time, p.today_min_load,
        p.today_peak_valley_max_diff, p.last_3month_avg_daily_power, p.day_on_day_ratio, p.mom_ratio,
        p.user_count, p.real_user_count
      FROM %s p LEFT JOIN %s wt ON %s"""
      %(nt, ALLCOLS%cp, cp, W1,W2, W1,W2, K, SHAPE, tbl, d["wt"], d["join_on"]), t=400)
    x("EXCHANGE TABLES %s AND %s"%(tbl,nt)); x("DROP TABLE IF EXISTS %s"%nt)
    x("OPTIMIZE TABLE %s FINAL"%tbl)
    nz=x("SELECT countIf(today_predicted_load_diff!=0) FROM %s"%tbl).strip()
    print("  非零 diff 行数:",nz)

if __name__=="__main__":
    for t in (sys.argv[1:] or list(TABLES)): build(t)
