#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""数仓重建 · 全量编排(幂等)。
默认:重建 DWD 可调实绩 + 服务层(curves 6表 + adjustable + radar)。
--if-changed:仅当 ODS 指纹(行数+最新 update_time)变化时才重建
            (静态数据日更直接跳过,杜绝无谓重建与 live 重建窗口 blip)。
用法:python3 build_all.py [--if-changed]"""
import subprocess, sys, os, datetime, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CH = os.environ.get("CH_URL", "http://100.116.130.126:8123"); DB = "zhejiang_vpp_data"
_HDR = {"X-ClickHouse-User": os.environ.get("CH_USER", "default"), "X-ClickHouse-Key": os.environ.get("CH_PASS", "")}
MARK = os.path.join(HERE, ".last_ods_fingerprint")


def q(sql):
    r = urllib.request.Request(CH + "/?database=%s" % DB, data=sql.encode(), headers=_HDR)
    return urllib.request.urlopen(r, timeout=30).read().decode().strip()


def fingerprint():
    return q("SELECT concat("
             "toString((SELECT count() FROM ods_load_data)),'|',"
             "toString((SELECT max(update_time) FROM ods_load_data)),'|',"
             "toString((SELECT count() FROM ods_adjustable_capacity)),'|',"
             "toString((SELECT count() FROM ods_user_profile_data)))")


def run(script, *a):
    print("[%s] >>> %s %s" % (datetime.datetime.now().strftime("%F %T"), script, " ".join(a)))
    r = subprocess.run([sys.executable, os.path.join(HERE, script), *a])
    if r.returncode != 0:
        print("  !! %s 失败 rc=%d" % (script, r.returncode)); sys.exit(r.returncode)


if __name__ == "__main__":
    if "--if-changed" in sys.argv:
        fp = fingerprint()
        last = open(MARK).read().strip() if os.path.exists(MARK) else ""
        if fp == last:
            print("[%s] ODS 无变化(指纹一致),跳过重建" % datetime.datetime.now().strftime("%F %T"))
            sys.exit(0)
        print("[%s] ODS 变化,触发重建" % datetime.datetime.now().strftime("%F %T"))
    run("build_dwd.py")           # DWD 可调实绩(ODS⋈档案,增量补齐;后端历史实绩类接口全部读它)
    run("build_curves.py")        # 6 张曲线表(省/市/县/行业 + 行业市/县)
    run("build_adjustable.py")    # 可调宽表(场景分类)
    run("build_radar.py")         # 雷达特征
    # 构建后 OPTIMIZE 合并分片(ReplacingMergeTree 去重 + 稳态查询性能,与旧库持平)
    for t in ("ads_province_15min", "ads_province_city_15min", "ads_province_city_county_15min",
              "ads_industry_province_15min", "ads_industry_province_city_15min",
              "ads_industry_province_city_county_15min", "dws_adjustable_scenario_user", "dws_user_feature_radar",
              "dwd_adjustable_capacity"):
        try:
            r = urllib.request.Request(CH + "/?database=%s" % DB, data=("OPTIMIZE TABLE %s FINAL" % t).encode(), headers=_HDR)
            urllib.request.urlopen(r, timeout=120).read()
        except Exception as e:
            print("  OPTIMIZE %s 跳过: %s" % (t, str(e)[:60]))
    print("[%s] OPTIMIZE 合并完成" % datetime.datetime.now().strftime("%F %T"))
    if "--if-changed" in sys.argv:
        open(MARK, "w").write(fingerprint())
    print("== 数仓服务层重建完成 ==")
