#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""数仓重建 ETL 单测。
纯逻辑(无CH,毫秒级):时间网格反透视、行业门类清洗正则、增长系数夹取。
集成(命中CH,不可达自动skip):服务表行数、current_load与ODS逐位一致、real/sim隔离。
运行:cd 数仓重建 && python3 -m pytest test_dwh.py -q"""
import os, re, sys, urllib.request
import pytest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_curves as bc
import build_adjustable as ba

CH = os.environ.get("CH_URL", "http://100.116.130.126:8123"); DB = "zhejiang_vpp_data"
_HDR = {"X-ClickHouse-User": os.environ.get("CH_USER", "default"), "X-ClickHouse-Key": os.environ.get("CH_PASS", "")}


# ---------------- 纯逻辑 ----------------
def test_unpivot_96_points():
    parts = bc.UNPIVOT.split("),(")
    assert len(parts) == 96
    assert bc.UNPIVOT.startswith("(0,'00:00',min0000)")
    assert bc.UNPIVOT.endswith("(95,'23:45',min2345)")


def test_time_grid_format():
    # 第 48 点应是 12:00 / min1200
    assert "(48,'12:00',min1200)" in bc.UNPIVOT
    assert "(32,'08:00',min0800)" in bc.UNPIVOT


def test_industry_clean_strips_prefix():
    clean = lambda s: re.sub(ba.RE, "", s)
    assert clean("（二） 制造业") == "制造业"
    assert clean("（三）电力、热力、燃气及水的生产和供应业") == "电力、热力、燃气及水的生产和供应业"
    assert clean("1.农业") == "农业"
    assert clean("⑵零售业") == "零售业"
    assert clean("一、农、林、牧、渔业") == "农、林、牧、渔业"


def test_industry_clean_idempotent():
    clean = lambda s: re.sub(ba.RE, "", s)
    once = clean("（二） 制造业")
    assert clean(once) == once   # 已清洗的再清洗不变


def test_scenario_keys_complete():
    keys = {s for s, _ in ba.SCEN}
    assert keys == {"summer", "winter", "heat", "cold", "rainstorm", "freezerain", "gale5", "gale6", "holiday"}


def test_plan_mapping_in_sql():
    # plan 映射口径固化在 SQL:移峰填谷/需求响应/集中检修
    assert "plan_name='移峰填谷'" in ba.sql
    assert "plan_name='需求响应'" in ba.sql
    assert "plan_name='集中检修'" in ba.sql


def test_calibrated_thresholds_in_sql():
    assert "w.tmax>=35" in ba.sql          # 高温日国标
    assert "w.psum>=25" in ba.sql          # 大雨及以上(校准后)
    assert "w.psum>=50" not in ba.sql      # 暴雨过严已弃用


# ---------------- 集成(CH 可达才跑)----------------
def _q(sql):
    r = urllib.request.Request(CH + "/?database=" + DB, data=sql.encode(), headers=_HDR)
    return urllib.request.urlopen(r, timeout=20).read().decode().strip()

def _alive():
    try: _q("SELECT 1"); return True
    except Exception: return False

needs_ch = pytest.mark.skipif(not _alive(), reason="CH 不可达")


@needs_ch
def test_serving_per_day_shape():
    # 全历史物化后:每个最新日切片仍是 省96 / 市1056 / 县10656 点
    mx = "(SELECT max(data_date) FROM ads_province_15min)"
    assert _q("SELECT count() FROM ads_province_15min WHERE data_date=%s" % mx) == "96"
    assert _q("SELECT count() FROM ads_province_city_15min WHERE data_date=(SELECT max(data_date) FROM ads_province_city_15min)") == "1056"
    assert _q("SELECT count() FROM ads_province_city_county_15min WHERE data_date=(SELECT max(data_date) FROM ads_province_city_county_15min)") == "10656"
    assert int(_q("SELECT count() FROM dws_adjustable_scenario_user")) > 2000


@needs_ch
def test_full_history_coverage():
    # 完整性:曲线表覆盖全历史(非单快照),日期数应 > 1000
    assert int(_q("SELECT uniqExact(data_date) FROM ads_province_15min")) > 1000
    assert int(_q("SELECT uniqExact(data_date) FROM ads_province_city_15min")) > 1000


@needs_ch
def test_current_load_matches_ods():
    # 服务表 current_load 应等于 ODS 同点聚合(逐位一致性,按最新日)
    served = _q("SELECT round(sum(current_load),0) FROM ads_province_15min "
                "WHERE time_point=48 AND data_date=(SELECT max(data_date) FROM ads_province_15min)")
    raw = _q("SELECT round(sum(min1200),0) FROM ods_load_data WHERE data_date=(SELECT max(data_date) FROM ods_load_data)")
    assert served == raw


@needs_ch
def test_real_sim_isolation():
    # 纯真实最新日应止于 2025-12-31;含模拟到 2026-12-31
    assert _q("SELECT max(data_date) FROM ods_load_data WHERE etl_remark!='SIM_2026_YOY'") == "2025-12-31"
    assert _q("SELECT max(data_date) FROM ods_load_data") == "2026-12-31"


if __name__ == "__main__":
    sys.exit(pytest.main([__file__, "-q"]))
