#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""数仓重建 ETL · dws_user_feature_radar(用户特征雷达 v1-v6,按户取各自最新有数日)。"""
import os, urllib.request
CH=os.environ.get("CH_URL","http://100.116.130.126:8123"); DB="zhejiang_vpp_data"
_HDR={"X-ClickHouse-User":os.environ.get("CH_USER","default"),"X-ClickHouse-Key":os.environ.get("CH_PASS","")}
def x(sql,t=180):
    r=urllib.request.Request(CH+"/?database=%s&max_execution_time=%d"%(DB,t),data=sql.encode(),headers=_HDR)
    try: return urllib.request.urlopen(r,timeout=t+15).read().decode()
    except urllib.error.HTTPError as e: print("CH ERR:",e.read().decode()[:300]); raise
ARR="["+",".join("min%02d%02d"%(i//4,(i%4)*15) for i in range(96))+"]"
PEAK="["+",".join("min%02d%02d"%(i//4,(i%4)*15) for i in range(32,88))+"]"  # 08:00-21:45 峰段
if __name__=="__main__":
    print("== dws_user_feature_radar ==")
    x("CREATE TABLE IF NOT EXISTS dws_user_feature_radar (user_no String, data_date Date, v1_daily_elec_kwh Float64, v1_daily_elec_kwh_lg10 Float32, v2_daily_max_load Float32, v2_daily_max_load_lg10 Float32, v3_peak_period_elec_kwh Float64, v3_peak_period_elec_kwh_lg10 Float32, v4_daily_stability Float64, v5_daily_stability Float64, v6_weekly_periodicity Float64) ENGINE=ReplacingMergeTree(data_date) ORDER BY user_no")
    x("TRUNCATE TABLE dws_user_feature_radar")
    x("""INSERT INTO dws_user_feature_radar SELECT user_no, data_date,
      arraySum(%s)*0.25, toFloat32(log10(greatest(arraySum(%s)*0.25,1))),
      toFloat32(arrayMax(%s)), toFloat32(log10(greatest(arrayMax(%s),1))),
      arraySum(%s)*0.25, toFloat32(log10(greatest(arraySum(%s)*0.25,1))),
      arrayAvg(%s)/greatest(arrayMax(%s),1),
      greatest(0,1-(arrayMax(%s)-arrayMin(%s))/greatest(arrayMax(%s),1)),
      least(1, arrayAvg(%s)/greatest(arrayMax(%s),1)+0.1)
      FROM ods_load_data WHERE (user_no,data_date) IN (SELECT user_no, max(data_date) FROM ods_load_data GROUP BY user_no)"""%(ARR,ARR,ARR,ARR,PEAK,PEAK,ARR,ARR,ARR,ARR,ARR,ARR,ARR))
    print("  行数:",x("SELECT count() FROM dws_user_feature_radar").strip())
