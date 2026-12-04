# -*- coding: utf-8 -*-
"""B/S 端算法曲线模块:负荷预测增强曲线 / 可调走廊 / 算法注册表。
与桌面端 vpp-core 同口径(读同一张 CH 表 vpp_algo_params,优化器每小时迭代),供 sim_api 路由调用。
自包含(自己连 CH),仅依赖标准库。"""
import os, json, re, time, urllib.request, urllib.parse, threading

CH_HOST = os.environ.get("CH_HOST", "100.116.130.126:8123")
CH_DB = os.environ.get("CH_DB", "vpp_data")
CH_USER = os.environ.get("CH_USER", "default")
CH_PASS = os.environ.get("CH_PASS", "")
_SAFE_RE = re.compile(r"[^0-9A-Za-z_一-鿿]")

def _ch(sql):
    q = sql + (" FORMAT JSONEachRow" if "FORMAT" not in sql.upper() else "")
    params = urllib.parse.urlencode({"database": CH_DB, "user": CH_USER, "password": CH_PASS})
    req = urllib.request.Request("http://%s/?%s" % (CH_HOST, params), data=q.encode("utf-8"))
    with urllib.request.urlopen(req, timeout=40) as r:
        return [json.loads(l) for l in r.read().decode("utf-8").splitlines() if l.strip()]

def _num(v):
    try: return float(v)
    except (TypeError, ValueError): return 0.0

def r2(x): return round(x, 2)
def _esc(s): return _SAFE_RE.sub("", str(s))[:40]
def _esc_lit(s):  # 行业名:仅去引号/反斜杠/分号,保留中文与「、」
    return "".join(c for c in str(s) if c not in "'\\;" and ord(c) >= 32)[:60]
def _county_stem(c):  # 区县去后缀(库里 county 脏:如「上城供电分公司」,用核心「上城」LIKE)
    c = (c or "").strip()
    return c[:-1] if (c and c[-1] in "区县市" and len(c) > 1) else c

PLAN_PEAK, PLAN_DR, PLAN_MAINT = "移峰填谷", "需求响应", "集中检修"
_ADS = {"province": "ads_province_15min", "city": "ads_province_city_15min", "county": "ads_province_city_county_15min"}
PEAK_W = [0.10,0.08,0.06,0.05,0.05,0.07,0.14,0.28,0.48,0.68,0.86,0.92,0.82,0.72,0.74,0.80,0.88,0.96,1.0,0.94,0.76,0.54,0.34,0.18]
VALLEY_W = [0.96,1.0,1.0,0.97,0.90,0.78,0.54,0.30,0.15,0.08,0.05,0.05,0.08,0.10,0.08,0.06,0.05,0.05,0.07,0.12,0.22,0.42,0.66,0.86]

# ---- 算法参数(CH 共享表,30s 缓存)----
_AP = {"ts": 0.0, "v": {}}
_AP_LOCK = threading.Lock()
def algo_params():
    with _AP_LOCK:
        if time.time() - _AP["ts"] < 30 and _AP["v"]:
            return _AP["v"]
    out = {}
    try:
        for r in _ch("SELECT module, params, metric, toString(version) version, toString(updated_at) updated_at FROM vpp_algo_params ORDER BY version DESC LIMIT 1 BY module"):
            try: p = json.loads(r["params"])
            except Exception: p = {}
            out[r["module"]] = {"params": p, "metric": _num(r["metric"]), "version": r["version"], "updated_at": r["updated_at"]}
    except Exception:
        out = {}
    with _AP_LOCK:
        _AP["ts"] = time.time(); _AP["v"] = out
    return out
def _apf(ap, m, k, d):
    try: return float(ap.get(m, {}).get("params", {}).get(k, d))
    except Exception: return d
def _apa(ap, m, k, d):
    v = ap.get(m, {}).get("params", {}).get(k)
    return v if (isinstance(v, list) and len(v) == len(d)) else d

def _scope_table_where(level, city, county, industry):
    if industry:
        return "ads_industry_province_15min", "industry='%s'" % _esc_lit(industry), False
    t = _ADS.get(level, _ADS["province"]); c = []
    if city: c.append("city='%s'" % _esc(city))
    if county: c.append("county LIKE '%%%s%%'" % _esc(_county_stem(county)))
    return t, (" AND ".join(c)), True

# ---- 负荷预测增强曲线 ----
def curve_rich(level="province", city=None, county=None, industry=None):
    t, w, ext_ok = _scope_table_where(level, city, county, industry)
    sub = (" WHERE " + w) if w else ""; out_w = (" AND " + w) if w else ""
    ext = ", today_predicted_load_diff, history_peak_max_load" if ext_ok else ""
    sql = ("SELECT time_str, current_load, prev_day_current_load, this_week_avg_load%s FROM %s "
           "WHERE data_date=(SELECT max(data_date) FROM %s%s)%s ORDER BY time_point" % (ext, t, t, sub, out_w))
    rows = _ch(sql)
    if not rows: return {"error": "无数据", "level": level}
    ap = algo_params()
    _sk = ("forecast@industry:" + str(industry)) if industry else (("forecast@county:" + str(county)) if (level == "county" and county) else (("forecast@city:" + str(city)) if (level == "city" and city) else None))
    fmod = _sk if (_sk and _sk in ap) else "forecast"   # 分层:优先 scope 专属参数,缺则回退全局
    w1, w2 = _apf(ap, fmod, "w_prevday", 0.6), _apf(ap, fmod, "w_weekavg", 0.4)
    bp, bd = _apf(ap, fmod, "band_pct", 0.025), _apf(ap, fmod, "band_div", 0.5)
    times, actual, predicted, blo, bhi, pv, wa_l = [], [], [], [], [], [], []
    asum, psum = 0.0, 0.0   # 聚合累加
    abs_sum = 0.0   # 逐点绝对误差累加(真 WAPE 分子)
    for r in rows:
        times.append(r.get("time_str", "")); cur = _num(r["current_load"])
        pd = _num(r.get("prev_day_current_load")); wa = _num(r.get("this_week_avg_load"))
        diff = _num(r.get("today_predicted_load_diff"))
        pred = (cur - diff) if abs(diff) > 1e-6 else (w1 * pd + w2 * wa if pd > 0 and wa > 0 else (pd or wa or cur))
        unc = max(pred * bp, abs(pd - wa) * bd)
        actual.append(r2(cur / 1e4)); predicted.append(r2(pred / 1e4))
        blo.append(r2(max(0, pred - unc) / 1e4)); bhi.append(r2((pred + unc) / 1e4))
        pv.append(r2(pd / 1e4)); wa_l.append(r2(wa / 1e4))
        asum += cur; psum += pred; abs_sum += abs(cur - pred)   # WAPE:逐点绝对误差(不抵消)
    # 28210 预测误差 MAPE = ABS(Σ实测 - Σ预测) / Σ实测 × 100(先汇总后相除,非逐点平均);Σ实测=0 → None(不可计算)
    mape = (abs_sum / asum * 100.0) if asum > 0 else None   # 真 WAPE=Σ|实测-预测|/Σ实测(逐点,不相消)
    af = actual; mxi = af.index(max(af)) if af else 0; mni = af.index(min(af)) if af else 0
    hist = _num(rows[0].get("history_peak_max_load")) / 1e4
    peak_ref = r2(hist) if hist > 0 else r2((af[mxi] if af else 0) * 1.08)
    return {"level": level, "city": city, "county": county, "industry": industry, "points": len(rows),
            "times": times, "actual": actual, "predicted": predicted, "band_low": blo, "band_high": bhi,
            "prev_day": pv, "week_avg": wa_l, "peak_ref": peak_ref,
            "peak": {"time": times[mxi] if times else "", "kw": af[mxi] if af else 0},
            "valley": {"time": times[mni] if times else "", "kw": af[mni] if af else 0},
            "accuracy_mape": (round(mape, 2) if mape is not None else None),
            "mape_method": "WAPE:Σ|实测-预测|/Σ实测×100(逐点绝对误差,不抵消)",
            "algo": {"name": "基线融合", "version": ap.get("forecast", {}).get("version"),
                     "w_prevday": w1, "w_weekavg": w2, "formula": "%.2f×昨日同刻 + %.2f×本周均值" % (w1, w2)},
            "note": "预测=基线模型(%.2f×昨日 + %.2f×本周均);置信带 ±max(%.1f%%,|昨日-周均|×%.1f);参数来自 CH 算法表(优化器每小时迭代)" % (w1, w2, bp * 100, bd)}

# ---- 可调走廊曲线 ----
def adjustable_curve(level="province", city=None, county=None, industry=None):
    t, w, _ = _scope_table_where(level, city, county, industry)
    sub = (" WHERE " + w) if w else ""; out_w = (" AND " + w) if w else ""
    lrows = _ch("SELECT time_str, current_load FROM %s WHERE data_date=(SELECT max(data_date) FROM %s%s)%s ORDER BY time_point" % (t, t, sub, out_w))
    if not lrows: return {"error": "无数据", "level": level}
    pool = _ch("SELECT plans, cap_base_peak, cap_base_dr, cap_base_maint, city, county, industry2 FROM dws_adjustable_scenario_user")
    cn = (city or "").strip(); cn = cn[:-1] if cn.endswith("市") else cn
    cty = _county_stem(county) if county else None
    ind = (industry or "").strip() or None
    pw_t = dw_t = mw_t = 0.0
    for u in pool:
        i2 = (u.get("industry2") or "")
        i1 = "其他" if any(k in i2 for k in ("总计", "合计", "全社会")) else i2
        if ind:
            if i1 != ind: continue
        elif cty:
            if cty not in (u.get("county") or ""): continue
        elif cn:
            if (u.get("city") or "") != cn: continue
        plans = u.get("plans") or []; cands = []
        if PLAN_MAINT in plans: cands.append((PLAN_MAINT, _num(u.get("cap_base_maint"))))
        if PLAN_DR in plans: cands.append((PLAN_DR, _num(u.get("cap_base_dr"))))
        if PLAN_PEAK in plans: cands.append((PLAN_PEAK, _num(u.get("cap_base_peak"))))
        if not cands: continue
        p, cap = max(cands, key=lambda x: x[1]); cw = cap / 1e4
        if p == PLAN_PEAK: pw_t += cw
        elif p == PLAN_DR: dw_t += cw
        else: mw_t += cw
    ap = algo_params()
    peakw = _apa(ap, "adjustable", "peak_w", PEAK_W); valw = _apa(ap, "adjustable", "valley_w", VALLEY_W)
    mf = _apf(ap, "adjustable", "maint_factor", 0.5)
    n = len(lrows)
    times, load, up, lo, sdr, spk, smt, fil = [], [], [], [], [], [], [], []
    for i, r in enumerate(lrows):
        h = int(i / n * 24) % 24
        l = _num(r["current_load"]) / 1e4; p_, v_ = peakw[h], valw[h]
        dr = dw_t * p_; pk = pw_t * p_; mt = mw_t * (1 - p_) * mf; fill = pw_t * v_; shave = dr + pk + mt
        times.append(r.get("time_str", "")); load.append(r2(l))
        lo.append(r2(max(0, l - shave))); up.append(r2(l + fill))
        sdr.append(r2(dr)); spk.append(r2(pk)); smt.append(r2(mt)); fil.append(r2(fill))
    return {"level": level, "city": city, "county": county, "industry": industry, "points": n, "times": times,
            "load": load, "corridor_upper": up, "corridor_lower": lo,
            "shave_dr": sdr, "shave_peak": spk, "shave_maint": smt, "fill": fil,
            "totals": {"peak": r2(pw_t), "dr": r2(dw_t), "maint": r2(mw_t), "adjustable": r2(pw_t + dw_t + mw_t)},
            "algo": {"name": "分时可调走廊", "version": ap.get("adjustable", {}).get("version"), "maint_factor": mf,
                     "formula": "走廊=负荷±(削峰/填谷×分时权重);取最大去重"},
            "note": "可调走廊=预测负荷±分时可调潜力;时段权重来自 CH 算法表(优化器每小时由真实负荷形态迭代)"}

# ---- 算法注册表 ----
def ultrashort(level="province", city=None, county=None, industry=None, cur=None):
    """A3 超短期 15min-4h 在线残差校正:超短预测=日前基线+phi^k*当前残差。"""
    t, w, ext_ok = _scope_table_where(level, city, county, industry)
    sub = (" WHERE " + w) if w else ""; out_w = (" AND " + w) if w else ""
    rws = _ch("SELECT time_str, current_load, prev_day_current_load, this_week_avg_load FROM %s WHERE data_date=(SELECT max(data_date) FROM %s%s)%s ORDER BY time_point" % (t, t, sub, out_w))
    if not rws: return {"error": "无数据", "level": level}
    ap = algo_params()
    _sk = ("forecast@industry:" + str(industry)) if industry else (("forecast@county:" + str(county)) if (level == "county" and county) else (("forecast@city:" + str(city)) if (level == "city" and city) else None))
    fmod = _sk if (_sk and _sk in ap) else "forecast"
    w1 = _apf(ap, fmod, "w_prevday", 0.4); w2 = _apf(ap, fmod, "w_weekavg", 0.6)
    phi = 0.0
    try:
        sp = ap.get("ultrashort", {}).get("params", {}).get("scope_phi", {})
        phi = float(sp.get(fmod, sp.get("forecast", 0.0)))
    except Exception:
        phi = 0.0
    times = []; actual = []; base = []
    for r in rws:
        times.append(r.get("time_str", "")); a = _num(r["current_load"]); pd = _num(r.get("prev_day_current_load")); wa = _num(r.get("this_week_avg_load"))
        actual.append(r2(a / 1e4)); base.append(r2((w1 * pd + w2 * wa) / 1e4))
    n = len(actual)
    cur = (n - 17) if (cur is None or cur == "") else int(cur)
    cur = max(0, min(n - 1, cur))
    rc = actual[cur] - base[cur]
    observed = [actual[i] if i <= cur else None for i in range(n)]
    corrected = [None] * n
    for k in range(1, 17):
        i = cur + k
        if i < n: corrected[i] = r2(base[i] + (phi ** k) * rc)
    return {"level": level, "city": city, "county": county, "industry": industry, "times": times,
            "base": base, "observed": observed, "corrected": corrected, "actual": actual,
            "cur": cur, "cur_time": (times[cur] if times else ""), "phi": round(phi, 4), "horizon": 16,
            "scope_param": fmod, "note": "超短期=日前基线+phi^k*当前残差;15min-4h(16步)滚动校正"}


def user_archetype(user_no):
    """单用户负荷形态原型归属(聚类接入,只读)。"""
    ap = algo_params()
    ua = (ap.get("user_archetype") or {}).get("params") or {}
    uc = (ap.get("user_clusters") or {}).get("params") or {}
    cid = None; lt = 0
    for row in (ua.get("assignment") or []):
        if str(row[0]) == str(user_no):
            cid = row[1]; lt = row[2] if len(row) > 2 else 0; break
    if cid is None:
        return {"userNo": user_no, "archetype": None}
    arch = {}
    for a in (uc.get("archetypes") or []):
        if a.get("id") == cid: arch = a; break
    co = arch.get("center_orig") or [0, 0, 0, 0, 0, 0]
    intra = co[3] if len(co) > 3 else 0; inter = co[4] if len(co) > 4 else 0
    shape = "高平稳·基荷型" if (intra > 0.7 and inter > 0.6) else ("波动型" if inter < 0.2 else "规律型")
    top = ((arch.get("top_industries") or [{}])[0]).get("name", "")
    return {"userNo": user_no, "archetype": {"id": cid, "name": "原型#%d·%s" % (cid, shape),
            "shape": shape, "is_longtail": bool(lt), "size": arch.get("size"), "top_industry": top}}


def algo_showcase():
    """算法引擎成效汇总(评审展示页用,只读)。把已存 vpp_algo_params 各模块要点回给前端。"""
    ap = algo_params()
    def P(m):
        e = ap.get(m); return (e.get("params") if e else None) or {}
    us = P("ultrashort"); cbl = P("adjustable_cbl"); gap = P("gap_allocation")
    cl = P("user_clusters"); shp = P("archetype_shapes"); ua = P("user_archetype")
    cities = {}
    for m, e in ap.items():
        if m.startswith("forecast@city:"):
            cities[m.split(":", 1)[1]] = {"w": e.get("params", {}).get("w_prevday"), "wape": e.get("metric")}
    prov = ap.get("forecast", {})
    return {
        "forecast": {"province": {"w": prov.get("params", {}).get("w_prevday"), "wape": prov.get("metric")},
                     "cities": cities},
        "ultrashort": {"horizons": us.get("horizons"), "province_phi": (us.get("scope_phi") or {}).get("forecast")},
        "adjustable": {"plan_summary": cbl.get("plan_summary"), "gross": cbl.get("gross_potential_wan"), "net": cbl.get("net_dedup_wan")},
        "gap_alloc": {"by_gap": gap.get("by_gap"), "total_nameplate": gap.get("total_nameplate_wan"), "total_firm": gap.get("total_firm_wan")},
        "clusters": {"archetypes": [{"id": a.get("id"), "size": a.get("size"),
                                     "top": (a.get("top_industries") or [{}])[0].get("name", "")} for a in (cl.get("archetypes") or [])],
                     "shapes": shp.get("shapes"), "downscale": shp.get("downscale_eval"),
                     "longtail": ua.get("longtail_users"), "n_users": cl.get("n_users")}}


def meta_algorithms():
    ap = algo_params()
    def pick(m, k): return ap.get(m, {}).get(k)
    return {"store": "ClickHouse vpp_algo_params(版本化;每小时优化器迭代写入)", "modules": [
        {"key": "forecast", "name": "负荷预测", "method": "基线融合(持续性 + 周季节)",
         "formula": "预测 = w₁×昨日同刻 + w₂×本周同刻均值;置信带 ±max(band_pct, |昨日−周均|×band_div)",
         "params": pick("forecast", "params"), "metric_name": "MAPE(%)", "metric": pick("forecast", "metric"),
         "version": pick("forecast", "version"), "updated_at": pick("forecast", "updated_at"),
         "iterate": "每小时优化器用近 N 天历史回测 w₁/w₂/band 最小化 MAPE 写回 CH;接入真实 ML 时写 today_predicted_load_diff 列即自动接管",
         "inputs": "ads_*_15min(实际/昨日/本周均)、ods_weather_data(可扩展)"},
        {"key": "adjustable", "name": "可调负荷预测", "method": "分时可调走廊(取最大去重 + 时段权重)",
         "formula": "走廊 = 预测负荷 ± 分时可调潜力;削峰=Σ(需求响应+移峰)×peak_w[h],填谷=移峰×valley_w[h],检修×(1−peak_w)×maint_factor",
         "params": pick("adjustable", "params"), "metric_name": "走廊一致性", "metric": pick("adjustable", "metric"),
         "version": pick("adjustable", "version"), "updated_at": pick("adjustable", "updated_at"),
         "iterate": "每小时优化器由真实负荷形态(归一化日负荷曲线)推导 peak_w/valley_w,使削峰窗口对齐实际高峰、填谷对齐低谷",
         "inputs": "dws_adjustable_scenario_user(各方案容量)、ads_*_15min(负荷形态)"},
        {"key": "simulation", "name": "缺口驱动仿真", "method": "FR-8 优先级分配 + 缺口调度",
         "formula": "方案优先级 检修>需求响应>移峰;调度 大用户优先/广度优先;集中度=top3/served",
         "params": {"priority": ["集中检修", "需求响应", "移峰填谷"], "tier_warn_valid": 2, "concentration_alert": 40, "output_ratio_default": 90},
         "metric_name": "—", "metric": None, "version": "规则固定", "updated_at": None,
         "iterate": "规则型算法,口径与桌面端真值锚定一致;参数(优先级/阈值)可后续外置到 CH 算法表",
         "inputs": "dws_adjustable_scenario_user(容量/有效户/场景实绩)"}]}
