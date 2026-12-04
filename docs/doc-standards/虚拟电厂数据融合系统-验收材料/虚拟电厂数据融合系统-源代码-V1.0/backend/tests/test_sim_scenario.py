#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""sim_api 场景归一化 norm_scenario 单测([68] sweep 全零根因:未知 scenario 裸 KeyError)。
纯逻辑,无 CH。需 AUTH_PASS 才能 import sim_api(其模块级 fail-closed 校验)。
运行:cd 05_仿真后端 && AUTH_PASS=x python3 -m pytest test_sim_scenario.py -q"""
import os
import sys

os.environ.setdefault("AUTH_PASS", "test-only")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sim_api  # noqa: E402


def test_valid_keys_passthrough():
    for k in ["base", "summer", "winter", "heat", "cold", "rainstorm", "freezerain", "gale5", "holiday"]:
        assert sim_api.norm_scenario(k) == k


def test_known_aliases_mapped():
    assert sim_api.norm_scenario("summer_peak") == "summer"
    assert sim_api.norm_scenario("winter_peak") == "winter"
    assert sim_api.norm_scenario("extreme_heat") == "heat"
    assert sim_api.norm_scenario("typhoon") == "gale5"


def test_unknown_falls_back_to_base_not_crash():
    # 核心:任何未知场景都不得抛 KeyError,统一回退 base
    for bad in ["nonsense", "summer_peak_2024", "", None, "  ", "🌪"]:
        assert sim_api.norm_scenario(bad) == "base"


def test_normalized_key_always_in_scene_name():
    # 归一化结果必须落在 SCENE_NAME,确保后续 SCENE_NAME[sc] 永不 KeyError
    for s in ["summer_peak", "x", None, "holiday", "gale"]:
        assert sim_api.norm_scenario(s) in sim_api.SCENE_NAME


if __name__ == "__main__":
    sys.exit(__import__("pytest").main([__file__, "-q"]))


# ---------------- 负荷外特性分析(新增功能)纯逻辑单测 ----------------
def test_wls_slope_exact_line():
    # 完美直线 y=2x+3,加权最小二乘斜率必为 2
    pts = [(0.0, 3.0, 1.0), (1.0, 5.0, 1.0), (2.0, 7.0, 1.0), (3.0, 9.0, 1.0)]
    assert abs(sim_api._wls_slope(pts) - 2.0) < 1e-6


def test_wls_slope_weighting_and_degenerate():
    # 权重为 0 的点被忽略;点不足/零方差返回 None
    assert sim_api._wls_slope([(0.0, 1.0, 0.0), (1.0, 9.0, 0.0)]) is None  # 全零权重
    assert sim_api._wls_slope([(5.0, 1.0, 1.0)]) is None                   # 单点
    assert sim_api._wls_slope([(5.0, 1.0, 1.0), (5.0, 9.0, 1.0)]) is None  # x 无方差


def test_esc_cn_keeps_cjk_punct_blocks_injection():
    # 行业名含「、」必须保留(否则筛选 industry='电力、热力…' 失配 → 样本不足)
    assert sim_api._esc_cn("电力、热力、燃气及水的生产和供应业") == "电力、热力、燃气及水的生产和供应业"
    # 注入字符(引号/反斜杠/分号/控制符)必须剔除
    assert "'" not in sim_api._esc_cn("制造业'; DROP TABLE x;--")
    assert ";" not in sim_api._esc_cn("a;b")
    assert "\\" not in sim_api._esc_cn("a\\b")
