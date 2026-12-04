#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""algo_curves(B/S 算法口径)测试。
分两类:
  · 纯单测(_county_stem / _esc_lit):毫秒级,无外部依赖,CI 必跑。
  · 集成测(curve_rich / adjustable_curve / meta_algorithms):命中共享 CH(只读);
    CH 不可达时自动 skip,不阻塞纯单测。
运行:cd 05_仿真后端 && python3 -m pytest test_algo_curves.py -q"""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import algo_curves as ac  # noqa: E402


# ---------------- 纯单测:county_stem(脏数据修复的核心)----------------
def test_county_stem_strips_suffix():
    assert ac._county_stem("上城区") == "上城"
    assert ac._county_stem("余杭区") == "余杭"
    assert ac._county_stem("德清县") == "德清"
    assert ac._county_stem("义乌市") == "义乌"


def test_county_stem_keeps_bare_and_handles_empty():
    assert ac._county_stem("上城") == "上城"   # 已是词干,不再削
    assert ac._county_stem("") == ""
    assert ac._county_stem(None) == ""
    assert ac._county_stem("区") == "区"        # 单字不削,避免削空


# ---------------- 纯单测:_esc_lit(注入防护,保留中文与「、」)----------------
def test_esc_lit_removes_quotes_and_semicolons():
    assert "'" not in ac._esc_lit("a'b")
    assert "\\" not in ac._esc_lit("a\\b")
    assert ";" not in ac._esc_lit("a;b")


def test_esc_lit_keeps_cjk_and_dunhao():
    # 行业名如「批发、零售业」的「、」必须保留(此前被误删导致匹配失败)
    out = ac._esc_lit("批发、零售业")
    assert "、" in out
    assert "批发" in out and "零售业" in out


def test_esc_lit_strips_control_chars():
    out = ac._esc_lit("a\x01\x02b")
    assert out == "ab"


# ---------------- 集成测:CH 可达才跑 ----------------
def _ch_alive():
    try:
        ac._ch("SELECT 1")
        return True
    except Exception:
        return False


needs_ch = pytest.mark.skipif(not _ch_alive(), reason="ClickHouse 不可达,跳过集成测")


@needs_ch
def test_curve_rich_province_96_points():
    d = ac.curve_rich(level="province")
    assert d["points"] == 96
    assert "accuracy_mape" in d
    assert d.get("algo", {}).get("version") is not None


@needs_ch
def test_curve_rich_county_stem_fix_live():
    # 区县脏数据修复回归:上城区 必须出 96 点(此前为 0)
    d = ac.curve_rich(level="county", county="上城区")
    assert d["points"] == 96


@needs_ch
def test_adjustable_curve_has_totals():
    d = ac.adjustable_curve(level="city", city="杭州")
    assert d["points"] == 96
    assert float(d.get("totals", {}).get("adjustable", 0)) > 0


@needs_ch
def test_meta_algorithms_structure():
    m = ac.meta_algorithms()
    keys = {x["key"] for x in m["modules"]}
    assert {"forecast", "adjustable"}.issubset(keys)
    for mod in m["modules"]:
        assert "version" in mod and "formula" in mod


if __name__ == "__main__":
    sys.exit(pytest.main([__file__, "-q"]))
