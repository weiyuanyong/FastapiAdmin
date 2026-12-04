# -*- coding: utf-8 -*-
"""
28210(pig-data)后端仿真引擎 SimValuationEngine 的忠实 Python 移植。

源：/data/openclaw/docker/vpp-server/pig-data/.../service/SimValuationEngine.java
口径：严格遵循该引擎注释的「8 条算法铁律」。纯计算、无 DB；
输入 load_pool() 装载的用户行(dict 列表) + 七维参数(dict)，输出聚合结果(dict)。
用 Decimal 对齐 Java BigDecimal 的 HALF_UP 取整（cap 2 位、rate 1 位）。

七维参数 param:
  city          城市；空/"全省"/"全部"/"ALL" = 省级全量
  plans         调节方案列表(至少 1)：移峰填谷 / 需求响应 / 集中检修
  season        季节段：summer / winter / transition
  tempLow       温度下限(℃)，≤0 隐式激活 cold
  tempHigh      温度上限(℃)，≥35 隐式激活 heat
  weathers      极端天气场景列表：rainstorm/freezerain/gale5/gale6/holiday...；空=平时
  dispatchMode  ALL / BIG_USER_ONLY / MAX_COUNT / HIGH_CONF / BALANCED
  powerRatio    期望出力百分比(1~100)
"""
import math
from decimal import Decimal, ROUND_HALF_UP

PLAN_MAINT, PLAN_DR, PLAN_PEAK = "集中检修", "需求响应", "移峰填谷"
SOURCE_MAINT_BASE, SOURCE_SCENE, SOURCE_BASE = "MAINT_BASE", "SCENE", "BASE"

CONCENTRATION_THRESHOLD = Decimal("40")
HUNDRED = Decimal("100")
CAP_Q = Decimal("0.01")   # 万 kW 保留 2 位
RATE_Q = Decimal("0.1")   # 百分比保留 1 位
ZERO = Decimal("0")

_PROVINCE_ALL = {None, "", "全省", "全部", "ALL", "all"}


# ---------------- Decimal 工具 ----------------
def _dec(v):
    if v is None:
        return None
    try:
        return Decimal(str(v))
    except Exception:
        return None


def _scale_cap(v):
    return (v if v is not None else ZERO).quantize(CAP_Q, ROUND_HALF_UP)


def _calc_rate(numerator, denominator):
    if denominator <= 0:
        return ZERO.quantize(RATE_Q, ROUND_HALF_UP)
    return (Decimal(numerator) * HUNDRED / Decimal(denominator)).quantize(RATE_Q, ROUND_HALF_UP)


# ---------------- 字段取值映射（DO 列 → 方案/场景）----------------
def _dim(plan):
    return "dr" if plan == PLAN_DR else "peak"


def _base_cap(u, plan):
    key = "maint" if plan == PLAN_MAINT else _dim(plan)
    return _dec(u.get("cap_base_%s" % key))


def _scene_cap(u, plan, scene):
    """cap_<scene>_<dim>；None=该场景列缺失（如未加载的 gale6）。集中检修不调用。"""
    return _dec(u.get("cap_%s_%s" % (scene, _dim(plan))))


def _scene_count(u, plan, scene):
    """n_<scene>_<dim>；None=该场景列缺失。"""
    v = u.get("n_%s_%s" % (scene, _dim(plan)))
    if v is None:
        return None
    try:
        return int(float(v))
    except Exception:
        return None


def _valid(u, plan):
    key = "maint" if plan == PLAN_MAINT else _dim(plan)
    v = u.get("valid_%s" % key)
    if v is None:
        return None
    try:
        return int(float(v))
    except Exception:
        return None


def _suggest(u, plan):
    key = "maint" if plan == PLAN_MAINT else _dim(plan)
    return u.get("suggest_period_%s" % key, "") or ""


def _user_plans(u):
    p = u.get("plans")
    return p if isinstance(p, list) else []


# ---------------- 铁律 F1：激活场景解析 ----------------
def resolve_active_scenes(param):
    """season + 温度阈值 + weathers → 激活场景集合(保序去重)。平时返回空集。"""
    scenes = []
    if not param:
        return scenes
    season = (param.get("season") or "").lower()
    if season == "summer":
        scenes.append("summer")
    elif season == "winter":
        scenes.append("winter")
    th, tl = param.get("tempHigh"), param.get("tempLow")
    if th is not None and th >= 35 and "heat" not in scenes:
        scenes.append("heat")
    if tl is not None and tl <= 0 and "cold" not in scenes:
        scenes.append("cold")
    for w in (param.get("weathers") or []):
        if not w:
            continue
        s = str(w).strip().lower()
        if s == "normal" or not s:
            continue
        if s not in scenes:
            scenes.append(s)
    return scenes


# ---------------- 归类 / 参与 ----------------
def _user_participates(u, plan):
    """档案 plans 含该方案 且 对应基准能力>0（F2-05：cap=0 视为未参与）。"""
    if plan not in _user_plans(u):
        return False
    base = _base_cap(u, plan)
    return base is not None and base > ZERO


def _classify_plan(u, selected_plans):
    """铁律 2：一户按优先级(集中检修>需求响应>移峰填谷)唯一归一；须本次选中且参与。"""
    if not selected_plans:
        return None
    if PLAN_MAINT in selected_plans and _user_participates(u, PLAN_MAINT):
        return PLAN_MAINT
    if PLAN_DR in selected_plans and _user_participates(u, PLAN_DR):
        return PLAN_DR
    if PLAN_PEAK in selected_plans and _user_participates(u, PLAN_PEAK):
        return PLAN_PEAK
    return None


# ---------------- 铁律 3：多激活场景取最小值 ----------------
def _pick_min_scene(u, plan, active_scenes):
    """返回 (scene, value) 最小者；无激活场景或列全缺失返回 None。"""
    if not active_scenes:
        return None
    best = None
    for scene in active_scenes:
        val = _scene_cap(u, plan, scene)
        if val is None:      # 场景列缺失跳过
            continue
        if best is None or val < best[1]:
            best = (scene, val)
    return best


def _pick_value(u, plan, active_scenes):
    """排序用取值（不含出力折算）：检修恒基准；其余取最小场景值(>0)否则基准。"""
    base = _base_cap(u, plan) or ZERO
    if plan == PLAN_MAINT:
        return base
    hit = _pick_min_scene(u, plan, active_scenes)
    if hit and hit[1] is not None and hit[1] > ZERO:
        return hit[1]
    return base


# ---------------- 铁律 4：数据不足判定 ----------------
def _insufficient_count(count):
    return count is None or count <= 2


def _is_insufficient(u, plan, active_scenes):
    if plan == PLAN_MAINT:
        return _insufficient_count(_valid(u, PLAN_MAINT))
    base_valid = _valid(u, plan)
    if not active_scenes:
        return _insufficient_count(base_valid)
    any_scene_col = False
    for scene in active_scenes:
        n = _scene_count(u, plan, scene)
        if n is not None:
            any_scene_col = True
            if n <= 2:
                return True
    if not any_scene_col:     # 场景列全缺失 → 看基准计数
        return _insufficient_count(base_valid)
    return False


# ---------------- 铁律 8：dispatchMode 人群筛选 ----------------
def _high_confidence(u, active_scenes, selected_plans):
    plan = _classify_plan(u, selected_plans)
    if plan is None:
        return False
    return not _is_insufficient(u, plan, active_scenes)


def _top_portion_by_value(users, active_scenes, selected_plans, desc, portion):
    cands = []
    vmap = {}
    for u in users:
        plan = _classify_plan(u, selected_plans)
        if plan is None:
            continue
        cands.append(u)
        vmap[id(u)] = _pick_value(u, plan, active_scenes)
    cands.sort(key=lambda x: vmap.get(id(x), ZERO), reverse=desc)
    take = int(math.ceil(len(cands) * portion))
    if take < 1 and cands:
        take = 1
    return cands[:min(take, len(cands))]


def _balanced_select(users, active_scenes, selected_plans):
    by_city = {}
    for u in users:
        if _classify_plan(u, selected_plans) is None:
            continue
        by_city.setdefault(u.get("city") or "", []).append(u)
    out = []
    for group in by_city.values():
        out.extend(_top_portion_by_value(group, active_scenes, selected_plans, True, 0.70))
    return out


def _apply_dispatch_mode(users, param, active_scenes, selected_plans):
    mode = (param.get("dispatchMode") or "ALL").upper()
    if mode == "HIGH_CONF":
        return [u for u in users if _high_confidence(u, active_scenes, selected_plans)]
    if mode == "BIG_USER_ONLY":
        return _top_portion_by_value(users, active_scenes, selected_plans, True, 0.30)
    if mode == "MAX_COUNT":
        return _top_portion_by_value(users, active_scenes, selected_plans, False, 0.70)
    if mode == "BALANCED":
        return _balanced_select(users, active_scenes, selected_plans)
    return list(users)   # ALL


# ---------------- 单户取值 + 出力折算 ----------------
def _eval_user(u, assigned_plan, active_scenes, power_ratio):
    uv = {
        "userNo": u.get("user_no"),
        "userName": u.get("user_name"),
        "city": u.get("city"),
        "industry": u.get("industry1"),
        "assignedPlan": assigned_plan,
        "suggestPeriod": _suggest(u, assigned_plan),
    }
    base = _base_cap(u, assigned_plan) or ZERO
    uv["baseValue"] = base

    if assigned_plan == PLAN_MAINT:
        # 铁律 1：集中检修恒基准，绝不读 scene 列
        picked = base
        uv["sceneValue"] = None
        uv["valueSource"] = SOURCE_MAINT_BASE
        uv["hitScene"] = None
    else:
        # 铁律 3 & 6：多激活场景取最小值；场景 0/缺失 → 兜底基准 BASE
        hit = _pick_min_scene(u, assigned_plan, active_scenes)
        if hit and hit[1] is not None and hit[1] > ZERO:
            picked = hit[1]
            uv["sceneValue"] = hit[1]
            uv["valueSource"] = SOURCE_SCENE
            uv["hitScene"] = hit[0]
        else:
            picked = base
            uv["sceneValue"] = None
            uv["valueSource"] = SOURCE_BASE
            uv["hitScene"] = None

    # 铁律 5：finalValue = 取值 × powerRatio / 100（单户不预先取整）
    uv["finalValue"] = picked * Decimal(power_ratio) / HUNDRED
    # 铁律 4：数据不足标记
    uv["insufficientFlag"] = 1 if _is_insufficient(u, assigned_plan, active_scenes) else 0
    return uv


# ---------------- 铁律 7：资源集中度 ----------------
def _calc_concentration(details, total_capacity):
    if total_capacity is None or total_capacity <= ZERO:
        return ZERO.quantize(RATE_Q, ROUND_HALF_UP)
    values = sorted((uv["finalValue"] or ZERO for uv in details), reverse=True)
    top3 = sum(values[:3], ZERO)
    return (top3 * HUNDRED / total_capacity).quantize(RATE_Q, ROUND_HALF_UP)


def _build_concentration_alert(details, rate):
    sorted_d = sorted(details, key=lambda uv: uv["finalValue"] or ZERO, reverse=True)
    top3 = [d.get("userName") for d in sorted_d[:3]]
    return {
        "alertType": "CONCENTRATION",
        "alertLevel": "WARN",
        "alertText": "Top3用户贡献占比达%s%%，资源集中度较高" % rate,
        "top3Users": top3,
        "top3Ratio": float(rate),
    }


def _empty_result():
    return {
        "totalUsers": 0,
        "totalCapacity": _scale_cap(ZERO),
        "peakCapacity": _scale_cap(ZERO),
        "drCapacity": _scale_cap(ZERO),
        "maintCapacity": _scale_cap(ZERO),
        "confidenceRate": ZERO.quantize(RATE_Q, ROUND_HALF_UP),
        "insufficientCount": 0,
        "concentrationRate": ZERO.quantize(RATE_Q, ROUND_HALF_UP),
        "details": [],
        "alerts": [],
        "activeScenes": [],
    }


# ---------------- 评估入口 ----------------
def evaluate(pool, param):
    """忠实复刻 SimValuationEngine.evaluate：先 city 过滤(等价 readFullByCity)→
    dispatchMode 筛选 → 去重归类 → 取值 → 折算 → 求和 → 集中度。"""
    active_scenes = resolve_active_scenes(param)
    selected_plans = param.get("plans") or []
    power_ratio = int(param.get("powerRatio") or 0)

    city = param.get("city")
    if city in _PROVINCE_ALL:
        users = list(pool)
    else:
        users = [u for u in pool if u.get("city") == city]

    if not users:
        return _empty_result()

    filtered = _apply_dispatch_mode(users, param, active_scenes, selected_plans)
    if not filtered:
        return _empty_result()

    peak_sum = dr_sum = maint_sum = ZERO
    details = []
    insufficient = 0
    for u in filtered:
        assigned = _classify_plan(u, selected_plans)
        if assigned is None:
            continue
        uv = _eval_user(u, assigned, active_scenes, power_ratio)
        details.append(uv)
        fv = uv["finalValue"]
        if assigned == PLAN_MAINT:
            maint_sum += fv
        elif assigned == PLAN_DR:
            dr_sum += fv
        else:
            peak_sum += fv
        if uv["insufficientFlag"] == 1:
            insufficient += 1

    total_users = len(details)
    if total_users == 0:
        return _empty_result()

    total_capacity = peak_sum + dr_sum + maint_sum
    concentration = _calc_concentration(details, total_capacity)

    result = {
        "totalUsers": total_users,
        "totalCapacity": _scale_cap(total_capacity),
        "peakCapacity": _scale_cap(peak_sum),
        "drCapacity": _scale_cap(dr_sum),
        "maintCapacity": _scale_cap(maint_sum),
        "confidenceRate": _calc_rate(total_users - insufficient, total_users),
        "insufficientCount": insufficient,
        "concentrationRate": concentration,
        "details": details,
        "alerts": [],
        "activeScenes": active_scenes,
    }
    if concentration >= CONCENTRATION_THRESHOLD:
        result["alerts"].append(_build_concentration_alert(details, concentration))
    return result
