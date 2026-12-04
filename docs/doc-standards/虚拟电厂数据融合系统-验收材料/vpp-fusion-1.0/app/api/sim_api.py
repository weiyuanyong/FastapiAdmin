#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
VPP 仿真推演真实计算后端 (sim-api) —— 零第三方依赖，仅用 Python 标准库。
· 经 ClickHouse HTTP 接口(8123) 只读查询 vpp_data，在真实数据上运行第 8 章 FR-8 算法。
· 实现：/meta /preview /evaluate /report /scan /sweep /compare /solve /dashboard /user/{no} /health
· 算法口径：去重归类(集中检修>需求响应>移峰填谷)、场景取值(检修/平时取 cap_base、其余取 cap_S 含回退)、
            出力折算 clamp(60,100)、缺口满足(大用户优先/广度优先)、数据质量三档、资源集中度、区域级提示。
· 单位：宽表 cap_* 为 kW，对外统一换算万千瓦(/10000)。
用法: CH_HOST=100.116.130.126:8123 python3 sim_api.py  [PORT 默认 8born→8060]
"""
import os, json, urllib.request, urllib.parse, http.server, socketserver, threading, re, mimetypes, hashlib, hmac, time
from collections import deque
import algo_curves  # B/S 算法曲线模块(curve-rich/adjustable/meta-algorithms,与桌面端同口径)
import vpp_log      # 统一结构化日志(访问/审计/错误)
import vpp_mask     # 企业名称脱敏(角色化):数仓底稿优先 + 行政区划归并
import lab_store    # 解算工作台的算例台账(算例/分组/参数/归档结果,独立 SQLite)


def _boot_mask():
    n, err = vpp_mask.bootstrap(CH_HOST, CH_DB, CH_USER, CH_PASS)
    print("[sim-api] 脱敏底稿载入 %d 条%s" % (n, ("  (数仓不可达,回退规则推断: %s)" % err) if err else ""), flush=True)

CH_HOST = os.environ.get("CH_HOST", "100.116.130.126:8123")
CH_DB   = os.environ.get("CH_DB", "vpp_data")
CH_USER = os.environ.get("CH_USER", "default")
CH_PASS = os.environ.get("CH_PASS", "")
PORT    = int(os.environ.get("PORT", "8060"))
FRONTEND_DIR = os.environ.get("FRONTEND_DIR", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "02_原型")))
AUTH_USER = os.environ.get("AUTH_USER", "admin")
# 只读演示账号:看到的企业名一律脱敏。未配置口令时不启用该账号。
VIEW_USER = os.environ.get("VIEW_USER", "user")
# 安全:管理口令不再硬编码于源码。优先 systemd LoadCredential(凭据文件,不入环境/不入 ps),
# 回退 AUTH_PASS 环境变量(本地开发/测试)。两者皆无即 fail-closed 拒绝启动。
def _read_secret(name, env_key):
    """口令优先级:① systemd LoadCredential=<name>(若可用)→ $CREDENTIALS_DIRECTORY/<name>;
    ② 文件路径 <env_key>_FILE(秘密只在 600 文件里,环境只暴露路径)→ 读该文件;
    ③ 环境变量 <env_key>(本地开发/测试)。任一非空即返回。"""
    cand = []
    cdir = os.environ.get("CREDENTIALS_DIRECTORY")
    if cdir:
        cand.append(os.path.join(cdir, name))
    fpath = os.environ.get(env_key + "_FILE")
    if fpath:
        cand.append(fpath)
    for fp in cand:
        try:
            with open(fp, "r", encoding="utf-8") as f:
                v = f.read().strip()
            if v:
                return v
        except OSError:
            pass
    return os.environ.get(env_key)

AUTH_PASS = _read_secret("authpass", "AUTH_PASS")
if not AUTH_PASS:
    print("[sim-api] 致命:未配置管理口令(systemd LoadCredential=authpass 或 AUTH_PASS 环境变量),"
          "按安全 fail-closed 拒绝启动。", flush=True)
    raise SystemExit(2)
# 签名令牌(HMAC + 过期):密钥来自环境变量(缺省由 AUTH_PASS 派生但仅作密钥、不外泄);
# token 形如 <签发秒>.<hmac32>,过期(默认7天)/伪造/篡改时间均拒,替代原静态永久 token。
_TOKEN_SECRET = _read_secret("tokensecret", "VPP_TOKEN_SECRET") or hashlib.sha256(("vpp-tok-secret::%s" % (AUTH_PASS or "")).encode()).hexdigest()
VIEW_PASS = _read_secret("viewpass", "VIEW_PASS") or ""
_TOKEN_TTL = int(os.environ.get("VPP_TOKEN_TTL", str(7 * 86400)))
# 滑动续期:带有效 token 的请求,若该 token 签发已超过此秒数,则重签一枚新 token 随响应下发,
# 使活跃会话到期时间持续顺延——只要相邻访问间隔 < TTL 就永不过期(默认每超 1 小时续一次,低频不扰)。
_TOKEN_REFRESH_AFTER = int(os.environ.get("VPP_TOKEN_REFRESH_AFTER", "3600"))


ROLE_ADMIN, ROLE_VIEW = "admin", "user"


def make_token(role):
    """令牌形如 <签发秒>.<角色>.<hmac32>。角色参与签名,前端改不了也伪造不了。"""
    ts = int(time.time())
    sig = hmac.new(_TOKEN_SECRET.encode(), ("%s:%d" % (role, ts)).encode(), hashlib.sha256).hexdigest()[:32]
    return "%d.%s.%s" % (ts, role, sig)


def token_role(tok):
    """校验令牌并返回其角色;无效返回 None。改角色则签名对不上,直接失效。"""
    try:
        ts_s, role, sig = (tok or "").split(".", 2)
        ts = int(ts_s)
    except Exception:
        return None
    if role not in (ROLE_ADMIN, ROLE_VIEW):
        return None
    age = time.time() - ts
    if age > _TOKEN_TTL or age < -300:   # 过期 或 时间在未来(防篡改)
        return None
    exp = hmac.new(_TOKEN_SECRET.encode(), ("%s:%d" % (role, ts)).encode(), hashlib.sha256).hexdigest()[:32]
    return role if hmac.compare_digest(sig, exp) else None


def check_token(tok):
    return token_role(tok) is not None
_LOGIN_FAILS = {}   # ip -> (失败次数, 末次时间)，登录暴力破解节流

PLAN_PEAK, PLAN_DR, PLAN_MAINT = "移峰填谷", "需求响应", "集中检修"
PLANS_ALL = [PLAN_PEAK, PLAN_DR, PLAN_MAINT]
# 去重优先级：集中检修 > 需求响应 > 移峰填谷
PRIORITY = {PLAN_MAINT: 3, PLAN_DR: 2, PLAN_PEAK: 1}
SCENES = [  # key, 中文, 是否特殊(可判优秀)
    ("base", "平时", False), ("summer", "迎峰度夏", True), ("winter", "迎峰度冬", True),
    ("heat", "高温", True), ("cold", "低温", True), ("rainstorm", "强降雨", True),
    ("freezerain", "雨雪冰冻", True), ("gale5", "大风Ⅰ级", True), ("gale6", "大风Ⅱ级", True),
    ("holiday", "节假日", True),
]  # v4 口径(与 etl/build_adjustable.py 同步,改口径必须两处一起改):
#   rainstorm 判据由日降水≥25mm 下调至 ≥10mm(中雨及以上 GB/T 28592),名称「暴雨」→「强降雨」——
#     ≥50/≥25 在全部 33 个业务日里分别命中 0 天 / 1 天,判据恒空。
#   gale5/gale6 判据由 ≥5/≥6 级下调至 ≥4/≥5 级,名称「强风/大风6级」→「大风Ⅰ/Ⅱ级」——
#     全省四年仅 25 个「城·日」达 6 级且无一撞上业务日,原 gale6 恒空,故恢复该档而不是删除。
#   freezerain 判据不下调(再放宽就不是冰冻),改名「雨雪冰冻」与判据对齐。
#   summer/winter 由「不可判优秀」改为可判:cap_summer_* 同样是场景实测值,没有理由区别对待。
SCENE_NAME = {k: n for k, n, _ in SCENES}
SPECIAL = {k for k, _, sp in SCENES if sp}
# 健壮性:前端可能传场景别名(如 summer_peak),未知场景必须归一,杜绝 SCENE_NAME[未知] 裸 KeyError → 全页全零。
_SCENE_ALIAS = {
    "summer_peak": "summer", "winter_peak": "winter", "peak": "summer", "normal": "base",
    "extreme_heat": "heat", "high_temp": "heat", "hot": "heat", "low_temp": "cold", "freeze": "cold",
    "storm": "rainstorm", "rain": "rainstorm", "ice_rain": "freezerain", "typhoon": "gale5",
    "gale": "gale5", "wind": "gale5", "vacation": "holiday",
    # v4 改名前的旧值,保证老页面/老收藏链接不落 base
    "暴雨": "rainstorm", "冻雨": "freezerain", "强风": "gale5", "大风5级": "gale5", "大风6级": "gale6",
}
def norm_scenario(s):
    """归一化 scenario:合法键直通;已知别名映射;未知一律回退 base(不崩)。"""
    s = (s or "base").strip()
    if s in SCENE_NAME:
        return s
    return _SCENE_ALIAS.get(s, "base")
REGIONS = ["全省", "杭州", "宁波", "温州", "嘉兴", "湖州", "绍兴", "金华", "衢州", "舟山", "台州", "丽水"]


# ---------------- ClickHouse HTTP ----------------
def ch(sql, fmt="JSONEachRow"):
    q = sql + (" FORMAT " + fmt if fmt and "FORMAT" not in sql.upper() else "")
    params = urllib.parse.urlencode({"database": CH_DB, "user": CH_USER, "password": CH_PASS})
    url = "http://%s/?%s" % (CH_HOST, params)
    req = urllib.request.Request(url, data=q.encode("utf-8"))
    with urllib.request.urlopen(req, timeout=40) as r:  # nosec B310 - 固定 http://CH_HOST,scheme 非用户可控
        return r.read().decode("utf-8")


def ch_rows(sql):
    txt = ch(sql, "JSONEachRow")
    return [json.loads(line) for line in txt.splitlines() if line.strip()]


# ---------------- 资源池缓存 ----------------
_POOL = None
_LOCK = threading.Lock()

def _num(v):
    try: return float(v)
    except: return 0.0

def _pool_cols():
    # 探测宽表实际列：行业优先取二级行业(industry2)，场景列只查存在的——
    # 避免新增场景(节假日)或二级行业列缺失时整表 SELECT 失败、拖垮全部仿真功能。
    try:
        existing = {d["name"] for d in ch_rows("DESCRIBE TABLE dws_adjustable_scenario_user")}
    except Exception:
        existing = None
    ind_expr = "industry2 AS industry1" if (existing and "industry2" in existing) else "industry1"
    cols = ["user_no", "user_name", "city", "county", ind_expr, "plans",
            "cap_base_peak", "valid_peak", "cap_base_dr", "valid_dr", "cap_base_maint", "valid_maint",
            "suggest_period_peak", "suggest_period_dr", "suggest_period_maint"]
    for k, _, _ in SCENES:
        if k == "base":
            continue
        for c in ("cap_%s_peak" % k, "n_%s_peak" % k, "cap_%s_dr" % k, "n_%s_dr" % k):
            if existing is None or c in existing:
                cols.append(c)
    return cols


def _normalize_user(r, cols):
    r["plans"] = r.get("plans") or []
    for c in cols:
        if c.startswith("cap_") or c.startswith("n_") or c.startswith("valid_"):
            r[c] = _num(r.get(c))
    # 行业字段归一化：源数据偶有把"用电统计口径"误填进行业列，展示归"其他"。
    ind = r.get("industry1")
    if ind and ("总计" in ind or "合计" in ind or "全社会" in ind):
        r["industry1"] = "其他"
    return r


def load_pool():
    """加载宽表全部用户到内存(进程级缓存)。
    注:聚合/仿真走全量池;单用户查询请用 load_one_user(直查 CH,大规模下不建全量字典)。"""
    global _POOL
    if _POOL is not None:
        return _POOL
    with _LOCK:
        if _POOL is not None:
            return _POOL
        cols = _pool_cols()
        rows = ch_rows("SELECT %s FROM dws_adjustable_scenario_user" % ",".join(cols))  # nosec B608 - cols 固定+DESCRIBE 既有列名
        for r in rows:
            _normalize_user(r, cols)
        _POOL = rows
        return _POOL


def load_one_user(user_no):
    """直查单个用户(不加载/构建全量池)——百万级规模下避免为查 1 人在内存建全量字典。"""
    cols = _pool_cols()
    rows = ch_rows("SELECT %s FROM dws_adjustable_scenario_user WHERE user_no='%s' LIMIT 1"
                   % (",".join(cols), _esc(user_no)))  # nosec B608 - cols 固定+DESCRIBE;user_no 经 _UNO_RE/_esc 白名单
    return _normalize_user(rows[0], cols) if rows else None


# ---------------- FR-8 核心算法 ----------------
def plan_key(assign):
    return "peak" if assign == PLAN_PEAK else ("dr" if assign == PLAN_DR else "maint")

def assign_plan(user_plans, selected):
    """FR-8.2 去重归类：所选方案集内取优先级最高者。"""
    cand = [p for p in selected if p in user_plans]
    if not cand:
        return None
    return max(cand, key=lambda p: PRIORITY[p])

def _cross_base(u):
    """跨方案基准:该户三个方案里最大的一个实测基准值。"""
    return max(u["cap_base_peak"] or 0.0, u["cap_base_dr"] or 0.0, u["cap_base_maint"] or 0.0)

def scene_value_kw(u, assign, scenario):
    """FR-8.3 场景取值(kW)。返回 (value_kw, n, from_scene)。

    四级回退,任何一级取到 >0 即止 —— 取值为 0 绝不再等于「把这户踢出资源池」:
      ① cap_<scene>_<plan>   命中该场景且当日测到量值 → 用场景实测值
      ② cap_base_<plan>      未命中场景、或命中但当日未测到量值 → 用该方案基准值
      ③ 跨方案基准 max(peak,dr,maint)
         需求响应有 130 户 valid_dr>0 却 cap_base_dr=0(实绩全落在 2025 年起实测恒为 0 的区间),
         只靠 ①② 仍会归零,必须再退一级。
      ④ 三个方案都没有实测量值(全表 60 户)→ 返回 0,由 build_pool 判为无可用能力剔除。
         这是全表唯一合法的剔除口径。

    from_scene 标记本次取值到底是不是场景实测值,供页面区分「场景实测」与「基准回退」。
    """
    pk = plan_key(assign)
    base = u["cap_base_%s" % pk] or 0.0
    if assign == PLAN_MAINT or scenario == "base":
        return (base if base > 0 else _cross_base(u)), None, False
    val = u.get("cap_%s_%s" % (scenario, pk), 0.0) or 0.0
    n = u.get("n_%s_%s" % (scenario, pk), 0.0)
    if val > 0:
        return val, n, True
    return (base if base > 0 else _cross_base(u)), n, False

# 目标时段 × 方案 分时可调系数(相对全天基准):缺口出现时段不同,各方案可让出的可调能力不同
# 系数为电力常识基线(移峰晚高峰削峰主场最高、检修与时段弱相关),可后续按实测分时可调走廊校准
PERIOD_FACTOR = {
    "晚高峰": {PLAN_PEAK: 1.15, PLAN_DR: 1.10, PLAN_MAINT: 1.00},
    "午高峰": {PLAN_PEAK: 0.95, PLAN_DR: 1.05, PLAN_MAINT: 1.00},
    "早高峰": {PLAN_PEAK: 0.90, PLAN_DR: 0.95, PLAN_MAINT: 1.00},
    "全天":   {PLAN_PEAK: 1.00, PLAN_DR: 1.00, PLAN_MAINT: 1.00},
}
def period_factor(period, assign):
    if not period:
        return 1.0
    for k, m in PERIOD_FACTOR.items():
        if period.startswith(k) or k in period:
            return m.get(assign, 1.0)
    return 1.0


def build_pool(req):
    """构建在范围资源池(含 contrib_wan / assign / tier 等)。"""
    region = req.get("region", "全省")
    period = req.get("period", "全天")  # 目标时段(缺省全天=不加权)
    selected = req.get("plans")
    if selected is None:   # 未传 plans → 默认全方案;显式传空列表 → 视为未选方案(无资源,不再静默全选)
        selected = PLANS_ALL
    scenario = norm_scenario(req.get("scenario", "base"))
    ratio = max(60, min(100, int(req.get("output_ratio", 90)))) / 100.0
    pref_real = bool(req.get("pref_realdata"))
    pref_pd = bool(req.get("pref_peakdr"))
    pref_pd_active = pref_pd and (PLAN_MAINT in selected) and any(p in selected for p in (PLAN_PEAK, PLAN_DR))
    pref_real_active = pref_real and scenario in SPECIAL

    out = []
    dropped = 0   # 四级回退后仍无量值而未入池的户数,必须报出去,不能静默
    for u in load_pool():
        if not (u["valid_peak"] > 0 or u["valid_dr"] > 0 or u["valid_maint"] > 0):  # FR-8.1 有效户
            continue
        if region != "全省" and u["city"] != region:
            continue
        assign = assign_plan(u["plans"], selected)
        if assign is None:
            continue
        val_kw, n, from_scene = scene_value_kw(u, assign, scenario)
        if val_kw <= 0:
            # 四级回退后仍无量值:该户三个方案都没有实测能力,才判为无可用能力。
            # (旧实现是「场景列为 0 就 continue」,选到无实绩场景时整池归零,页面上还看不出来。)
            dropped += 1
            continue
        contrib_wan = val_kw / 10000.0 * ratio * period_factor(period, assign)  # 目标时段分时加权
        # FR-8.10 三档 —— 「数据不足」讲的是这家企业自身的可调实绩够不够,与天气无关:
        #   数据不足:该企业该方案的实绩天数 < 2,单日样本定不出能力,先于一切判定;
        #   优秀    :实绩天数够,且撞上了该场景(n>=1),有场景实测可依;
        #   正常    :实绩天数够,但没撞上该场景,按基准能力正常参与,不打标不惩罚。
        valid_assign = u["valid_%s" % plan_key(assign)]
        if valid_assign < 2:
            tier = "数据不足"
        elif (scenario in SPECIAL) and (n is not None and n >= 1):
            tier = "优秀"
        else:
            tier = "正常"
        excellent = (tier == "优秀")
        out.append({
            "user_no": u["user_no"], "user_name": u["user_name"], "city": u["city"],
            "industry": u["industry1"], "assign": assign, "contrib_wan": contrib_wan,
            "tier": tier, "excellent": excellent, "n": (n or 0),
            "from_scene": from_scene, "valid_days": valid_assign,
            "suggest": u.get("suggest_period_%s" % plan_key(assign), ""),
            "badge_warn": tier == "数据不足",
        })
    return out, {"scenario": scenario, "selected": selected, "region": region,
                 "ratio": ratio, "pref_real_active": pref_real_active,
                 "pref_pd_active": pref_pd_active, "dropped": dropped}

def sort_key(meta):
    pd = meta["pref_pd_active"]
    def key(x):
        # 场景优先：有该场景实绩(优秀)的用户在所有策略中恒置顶；其后按出力后贡献降序累计
        a = 0 if x["excellent"] else 1
        b = 0 if (pd and x["assign"] in (PLAN_PEAK, PLAN_DR)) else (1 if pd else 0)
        return (a, b, -x["contrib_wan"])
    return key

def _user_firm_map():
    try:
        p = (algo_curves.algo_params().get("adjustable_user_firm") or {}).get("params") or {}
        return {str(u): float(kw) for u, kw in (p.get("users_firm") or [])}
    except Exception:
        return {}

def dispatch(pool, meta, gap_wan, strategy):
    """FR-8.5~8.8 缺口满足。返回 summary 计算所需中间量。"""
    cap_limit = sum(x["contrib_wan"] for x in pool)
    gap = max(0.0, float(gap_wan))
    if gap <= 0:   # 无缺口(gap≤0):无需调动,平凡满足;不再全员出动 + 0% 完成度的反直觉口径
        for x in pool:
            x["dispatch"] = 0.0
        return {"cap_limit": cap_limit, "gap": gap, "satisfiable": True,
                "completion": 100.0, "selected": [], "served": 0.0, "concentration": 0.0}
    satisfiable = cap_limit >= gap
    completion = min(cap_limit, gap) / gap * 100.0
    selected = []
    if not satisfiable:  # FR-8.8 不可满足：全员调动，策略不影响
        for x in pool:
            x["dispatch"] = x["contrib_wan"]
        selected = list(pool)
        served = cap_limit
    elif strategy == "breadth":  # FR-8.7 广度优先：等比例
        f = gap / cap_limit if cap_limit > 0 else 0
        for x in pool:
            x["dispatch"] = x["contrib_wan"] * f
        selected = list(pool)
        served = gap
    elif strategy == "firm":  # 置信优先：CBL firm(可靠可兑现)容量优先,只改选取顺序、口径不变
        firm = _user_firm_map()
        ordered = sorted(pool, key=lambda x: -firm.get(str(x.get("user_no")), 0.0))
        acc = 0.0
        for x in ordered:
            if acc >= gap:
                x["dispatch"] = 0.0
                continue
            x["dispatch"] = x["contrib_wan"]
            acc += x["contrib_wan"]
            selected.append(x)
        served = acc
    else:  # FR-8.6 大用户优先：排序累计
        ordered = sorted(pool, key=sort_key(meta))
        acc = 0.0
        for x in ordered:
            if acc >= gap:
                x["dispatch"] = 0.0
                continue
            x["dispatch"] = x["contrib_wan"]
            acc += x["contrib_wan"]
            selected.append(x)
        served = acc
    # 资源集中度 FR-8.11
    disp = sorted([x["dispatch"] for x in selected], reverse=True)
    top3 = sum(disp[:3])
    concentration = (top3 / served * 100.0) if served > 0 else 0.0
    return {"cap_limit": cap_limit, "gap": gap, "satisfiable": satisfiable,
            "completion": completion, "selected": selected, "served": served,
            "concentration": concentration}

def region_alerts(pool, meta, d):
    alerts = []
    if d["concentration"] >= 40:
        alerts.append({"type": "warning", "msg": "资源集中度 %.1f%%，调节高度集中于少数大用户" % d["concentration"]})
    sc = meta["scenario"]
    if sc in SPECIAL:
        if not any(x["n"] > 0 for x in pool):
            alerts.append({"type": "info", "msg": "所选区域在「%s」场景下无历史实绩，全池按基准能力参与（状态：正常）" % SCENE_NAME[sc]})
        if meta["region"] == "丽水":
            alerts.append({"type": "info", "msg": "丽水无气象数据，天气类场景一律判为无实绩、按基准能力参与"})
    if meta.get("dropped"):
        alerts.append({"type": "warning", "msg": "%d 户三个方案均无实测量值，未纳入资源池" % meta["dropped"]})
    return alerts

_WXLIVE = None
_WXLIVE_TS = 0.0
_WXLIVE_TTL = 60.0       # 上游 15 分钟一取，这里 60 秒足够挡住高频刷新


def weather_live():
    """11 地市当前实况。数据由 etl/fetch_weather.py 每 15 分钟从 Open-Meteo 取回，
    写入 ods_weather_live（与历史表 ods_weather_data 分开，互不污染）。

    返回里带 fetched_at 与 age_sec：页面据此显示数据时间并自行判断新不新鲜，
    不由后端替它决定「算不算实时」。"""
    global _WXLIVE, _WXLIVE_TS
    if _WXLIVE is not None and (time.time() - _WXLIVE_TS) < _WXLIVE_TTL:
        return _WXLIVE
    try:
        rows = ch_rows(
            "SELECT city, toString(obs_time) obs_time, toFloat64(temperature) temperature, "
            "toFloat64(apparent) apparent, toFloat64(humidity) humidity, "
            "toFloat64(precipitation) precipitation, toFloat64(wind_speed) wind_speed, "
            "wind_level, weather_code, weather_text, toFloat64(tmax_today) tmax_today, "
            "toFloat64(tmin_today) tmin_today, toFloat64(prcp_today) prcp_today, "
            "toFloat64(wind_max_today) wind_max_today, source, "
            # 别名不能和原列同名：toString(fetched_at) AS fetched_at 会把 DateTime 列遮成 String，
            # 后面的 dateDiff 就拿到字符串了
            "toString(fetched_at) fetched_str, toUInt32(now() - fetched_at) age_sec "
            "FROM ods_weather_live FINAL ORDER BY city")
    except Exception as e:
        return {"error": str(e), "rows": [], "cities": 0}
    if not rows:
        return {"rows": [], "cities": 0, "note": "实时气象表为空，等待 vpp-weather-live.timer 首次取数"}
    out = []
    for r in rows:
        out.append({"city": r["city"], "obs_time": r["obs_time"],
                    "temperature": round(float(r["temperature"]), 1),
                    "apparent": round(float(r["apparent"]), 1),
                    "humidity": round(float(r["humidity"]), 0),
                    "precipitation": round(float(r["precipitation"]), 2),
                    "wind_speed": round(float(r["wind_speed"]), 1),
                    "wind_level": int(r["wind_level"]),
                    "weather_code": int(r["weather_code"]),
                    "weather_text": r["weather_text"],
                    "tmax_today": round(float(r["tmax_today"]), 1),
                    "tmin_today": round(float(r["tmin_today"]), 1),
                    "prcp_today": round(float(r["prcp_today"]), 2),
                    "wind_max_today": round(float(r["wind_max_today"]), 1)})
    age = min(int(r["age_sec"]) for r in rows)
    fetched = max(r["fetched_str"] for r in rows)
    t = [x["temperature"] for x in out]
    _WXLIVE = {"rows": out, "cities": len(out), "fetched_at": fetched, "age_sec": age,
               "source": rows[0]["source"], "refresh_sec": 900,
               "obs_time": max(x["obs_time"] for x in out),
               "summary": {"t_max": max(t), "t_min": min(t),
                           "t_max_city": max(out, key=lambda x: x["temperature"])["city"],
                           "t_min_city": min(out, key=lambda x: x["temperature"])["city"],
                           "raining": sum(1 for x in out if x["precipitation"] > 0),
                           "wind_max": max(x["wind_level"] for x in out)}}
    _WXLIVE_TS = time.time()
    return _WXLIVE


# ── 极端天气记录 ────────────────────────────────────────────────────
# 判据一律用公开标准，且与「场景触发阈值」分开：
#   场景库（dws_adjustable_scenario_user）的阈值是「够不够触发一次调节」，定得低；
#   这里是「算不算极端天气」，按气象口径定，两者不可混用，混了会自相矛盾。
#   高温    日最高气温 ≥ 35℃              中国气象局高温日定义
#   低温    日最低气温 ≤ 0℃
#   暴雨    日累计降水 ≥ 50 mm             GB/T 28592 降水量等级
#   大雨    日累计降水 25 ~ 50 mm          GB/T 28592
#   大风    日最大风力 ≥ 6 级              蒲福风级
#   雨雪冰冻 日最低 ≤ 0℃ 且 日降水 ≥ 0.5 mm（低温与降水同时出现）
_WXEXT_CRIT = {
    "高温": "日最高气温 ≥ 35℃", "低温": "日最低气温 ≤ 0℃",
    "暴雨": "日累计降水 ≥ 50 mm", "大雨": "日累计降水 25 ~ 50 mm",
    "大风": "日最大风力 ≥ 6 级", "雨雪冰冻": "日最低 ≤ 0℃ 且 日降水 ≥ 0.5 mm",
}
# 一天同时命中多类时的归类优先级：越靠前越特指
_WXEXT_ORDER = ["雨雪冰冻", "暴雨", "大风", "高温", "低温", "大雨"]

# 极端记录的起始日：只看这一段，更早的不计入。
# 固定日期而非滚动窗口——要挪窗口就改这一处。
_WXEXT_SINCE = "2026-08-01"

_WXEXT = None
_WXEXT_TS = 0.0
_WXEXT_TTL = 300.0        # 历史表只在 ETL 回刷时变，5 分钟缓存足够


def _wxext_kind(tmax, tmin, rain, wl):
    hit = []
    if tmin <= 0 and rain >= 0.5: hit.append("雨雪冰冻")
    if rain >= 50:                hit.append("暴雨")
    if wl >= 6:                   hit.append("大风")
    if tmax >= 35:                hit.append("高温")
    if tmin <= 0:                 hit.append("低温")
    if 25 <= rain < 50:           hit.append("大雨")
    if not hit:
        return None, []
    for k in _WXEXT_ORDER:
        if k in hit:
            return k, hit
    return hit[0], hit


def _wxext_value(kind, tmax, tmin, rain, ws, wl):
    if kind == "大风":                       return "%.1f km/h（%d 级）" % (ws, wl)
    if kind in ("暴雨", "大雨"):              return "%.1f mm" % rain
    if kind == "雨雪冰冻":                    return "%.1f℃　%.1f mm" % (tmin, rain)
    if kind == "低温":                        return "%.1f℃" % tmin
    return "%.1f℃" % tmax


def weather_extreme(limit=200):
    """极端天气记录：历史来自 ods_weather_data（截至昨日），今日来自 ods_weather_live。

    今日单独走实况表，是为了让「今天刚达到极端」能在 15 分钟内出现在列表顶部；
    历史表里也有今天的行，但它是 ETL 回刷的，两边都取会重复计数，故历史侧截到昨日。"""
    global _WXEXT, _WXEXT_TS
    fresh = _WXEXT is not None and (time.time() - _WXEXT_TS) < _WXEXT_TTL
    try:
        lim = max(20, min(int(limit or 200), 500))
    except (TypeError, ValueError):
        lim = 200
    if fresh and _WXEXT.get("_limit") == lim:
        hist = _WXEXT["rows"]
        meta = _WXEXT["_meta"]
    else:
        try:
            day = ch_rows(
                "SELECT toString(d) d, city, toFloat64(tmax) tmax, toFloat64(tmin) tmin, "
                "toFloat64(rain) rain, toFloat64(ws) ws, toUInt8(wl) wl FROM ("
                "  SELECT toDate(data_date_time) d, city, max(temperature) tmax, min(temperature) tmin, "
                "         sum(precipitation) rain, max(wind_speed) ws, max(wind_level) wl "
                # 服务器时区未必是东八区，用 today() 分界会和北京时间的观测时刻错开一天，
                # 把当天挤进历史与实况之间的缝里两边都取不到
                "  FROM ods_weather_data "
                "  WHERE toDate(data_date_time) >= toDate('" + _WXEXT_SINCE + "') "
                "    AND toDate(data_date_time) < toDate(now('Asia/Shanghai')) "
                "  GROUP BY d, city) "
                "WHERE tmax>=35 OR tmin<=0 OR rain>=25 OR wl>=6 "
                "ORDER BY d DESC, rain DESC, tmax DESC")
        except Exception as e:
            return {"error": str(e), "rows": [], "today": [], "total": 0}
        hist = []
        by_type = {}
        cities = set()
        for r in day:
            tmax = float(r["tmax"]); tmin = float(r["tmin"])
            rain = float(r["rain"]); ws = float(r["ws"]); wl = int(r["wl"])
            kind, allk = _wxext_kind(tmax, tmin, rain, wl)
            if kind is None:
                continue
            by_type[kind] = by_type.get(kind, 0) + 1
            cities.add(r["city"])
            hist.append({"d": r["d"], "city": r["city"], "type": kind, "types": allk,
                         "tmax": round(tmax, 1), "tmin": round(tmin, 1),
                         "rain": round(rain, 1), "wind": round(ws, 1), "wind_level": wl,
                         "value": _wxext_value(kind, tmax, tmin, rain, ws, wl),
                         "live": False})
        meta = {"total": len(hist), "by_type": by_type, "cities": len(cities),
                "span": [hist[-1]["d"], hist[0]["d"]] if hist else None}
        hist = hist[:lim]
        _WXEXT = {"rows": hist, "_meta": meta, "_limit": lim}
        _WXEXT_TS = time.time()

    # 今日实况：走实时表，命中即刻上榜（11 地市，含历史表没有的丽水）
    today = []
    live = weather_live()
    for r in (live.get("rows") or []):
        tmax = float(r.get("tmax_today", 0)); tmin = float(r.get("tmin_today", 0))
        rain = float(r.get("prcp_today", 0)); ws = float(r.get("wind_max_today", 0))
        wl = _beaufort(ws) if ws else int(r.get("wind_level", 0))
        kind, allk = _wxext_kind(tmax, tmin, rain, wl)
        if kind is None:
            continue
        today.append({"d": (r.get("obs_time") or "")[:10], "city": r["city"], "type": kind,
                      "types": allk, "tmax": round(tmax, 1), "tmin": round(tmin, 1),
                      "rain": round(rain, 1), "wind": round(ws, 1), "wind_level": wl,
                      "value": _wxext_value(kind, tmax, tmin, rain, ws, wl),
                      "live": True})
    today.sort(key=lambda x: (-x["rain"], -x["tmax"]))
    return {"rows": hist, "today": today,
            "total": meta["total"], "today_n": len(today),
            "by_type": meta["by_type"], "cities": meta["cities"], "span": meta["span"],
            "criteria": _WXEXT_CRIT, "limit": lim,
            "obs_time": live.get("obs_time"), "age_sec": live.get("age_sec"),
            "since": _WXEXT_SINCE,
            "note": _WXEXT_SINCE + " 起，历史截至昨日取自 ods_weather_data；今日为实况判定"}


# 蒲福风级（km/h 上界），与 etl/fetch_weather.py 同一张表
_BEAUFORT_KMH = [1.0, 5.5, 11.9, 19.7, 28.4, 38.8, 49.9, 61.8, 74.6, 88.1, 102.4, 117.4]


def _beaufort(kmh):
    for i, ub in enumerate(_BEAUFORT_KMH):
        if kmh < ub:
            return i
    return 12


def r2(x): return round(x, 2)
def r1(x): return round(x, 1)

# ---------------- 场景信息表(v4 口径) ----------------
# 判据文本必须与 etl/build_adjustable.py 里的 SQL 判据逐字对应,改一处必须改两处。
SCENE_RULE = {
    "base":       {"rule": "不分场景",                     "sql": "—",                              "std": "—",
                   "why": "取该方案历史实绩的最大实测可调功率作为基准能力"},
    "summer":     {"rule": "业务日月份 ∈ {7,8,9}",          "sql": "toMonth(data_date) IN (7,8,9)",  "std": "迎峰度夏期",
                   "why": "季节性尖峰窗口,按月份判定,与气象无关"},
    "winter":     {"rule": "业务日月份 ∈ {12,1,2}",         "sql": "toMonth(data_date) IN (12,1,2)", "std": "迎峰度冬期",
                   "why": "季节性尖峰窗口,按月份判定,与气象无关"},
    "heat":       {"rule": "该市当日最高气温 ≥ 35 ℃",       "sql": "wn>0 AND tmax>=35",              "std": "高温预警蓝色阈值",
                   "why": "判据未调整"},
    "cold":       {"rule": "该市当日最低气温 ≤ 2 ℃",        "sql": "wn>0 AND tmin<=2",               "std": "低温冰冻蓝色阈值",
                   "why": "判据未调整;加 wn>0 修掉「无气象的市被判成恒低温」"},
    "rainstorm":  {"rule": "该市当日累计降水 ≥ 10 mm",      "sql": "wn>0 AND psum>=10",              "std": "GB/T 28592 中雨及以上",
                   "why": "由 ≥25 mm(大雨)下调一档 —— ≥50/≥25 在全部 33 个业务日里分别命中 0 天 / 1 天,判据恒空"},
    "freezerain": {"rule": "该市当日最低气温 ≤ 2 ℃ 且累计降水 ≥ 0.5 mm", "sql": "wn>0 AND tmin<=2 AND psum>=0.5", "std": "低温 + 有效降水",
                   "why": "判据不下调 —— 再放宽就不是冰冻;只命中一天,由三档如实标出"},
    "gale5":      {"rule": "该市当日最大风力 ≥ 4 级",        "sql": "wn>0 AND wmax>=4",               "std": "蒲福 4 级",
                   "why": "由 ≥5 级下调一档 —— ≥5 级仅 4 户够格"},
    "gale6":      {"rule": "该市当日最大风力 ≥ 5 级",        "sql": "wn>0 AND wmax>=5",               "std": "蒲福 5 级",
                   "why": "由 ≥6 级下调一档 —— 全省四年仅 25 个「城·日」达 6 级且无一撞上业务日"},
    "holiday":    {"rule": "该日为法定节假日(非工作日且有节日名)", "sql": "workday=0 AND name<>''",   "std": "国务院节假日安排",
                   "why": "判据未调整"},
}
_SCENE_COND_SQL = {
    "summer": "toMonth(a.data_date) IN (7,8,9)", "winter": "toMonth(a.data_date) IN (12,1,2)",
    "heat": "w.wn>0 AND w.tmax>=35", "cold": "w.wn>0 AND w.tmin<=2",
    "rainstorm": "w.wn>0 AND w.psum>=10", "freezerain": "w.wn>0 AND w.tmin<=2 AND w.psum>=0.5",
    "gale5": "w.wn>0 AND w.wmax>=4", "gale6": "w.wn>0 AND w.wmax>=5",
    "holiday": "a.data_date IN (SELECT data_date FROM ods_holidays_data WHERE workday=0 AND name<>'')",
}
_SCENE_DAYS = None

def scene_days():
    """每个场景在各方案的业务日里到底命中了哪几天 —— 信息表的可核证据。
    上游是静态数据,进程内缓存一次即可;取不到就返回空,不阻断页面。"""
    global _SCENE_DAYS
    if _SCENE_DAYS is not None:
        return _SCENE_DAYS
    try:
        sel = ",".join(
            "arrayStringConcat(arraySort(groupUniqArrayIf(toString(a.data_date), %s)),',') AS d_%s"
            % (_SCENE_COND_SQL[k], k) for k, _, _ in SCENES if k in _SCENE_COND_SQL)
        sql = ("WITH wd AS (SELECT city, toDate(data_date_time) dd, max(temperature) tmax, "
               "min(temperature) tmin, sum(precipitation) psum, max(wind_level) wmax, count() wn "
               "FROM ods_weather_data GROUP BY city, dd) "
               "SELECT a.plan_name AS plan, uniqExact(a.data_date) AS days, %s "
               "FROM ods_adjustable_capacity a "
               "INNER JOIN ods_user_profile_data p ON a.user_no=p.user_no "
               "LEFT JOIN wd w ON p.city=w.city AND a.data_date=w.dd "
               "WHERE a.plan_name IN ('%s','%s') GROUP BY plan" % (sel, PLAN_PEAK, PLAN_DR))
        out = {}
        for r in ch_rows(sql):
            pk = "peak" if r["plan"] == PLAN_PEAK else "dr"
            out[pk] = {"days_total": int(r.get("days") or 0)}
            for k, _, _ in SCENES:
                if k in _SCENE_COND_SQL:
                    v = r.get("d_" + k) or ""
                    out[pk][k] = [x for x in v.split(",") if x]
        _SCENE_DAYS = out
    except Exception as e:
        print("[sim-api] 场景命中业务日查询失败(不阻断): %s" % e, flush=True)
        _SCENE_DAYS = {}
    return _SCENE_DAYS


_POOL_COMPACT = None

def pool_compact():
    """解算页用的**匿名**资源池快照:只给算法需要的数值,不带企业名与户号。

    解算页要把「判据→命中→三档→取值回退→分时加权→排序→分配」一步步走给人看,
    每一步都得能在页面上重算一遍并和后端对答案;只给聚合数就没法验。这里给出足够
    重算的最小字段集,同时不带任何可定位到具体企业的标识 —— 名称与户号仍只走
    /api/sim/evaluate 的角色化脱敏通道。

    列式编码(体积约为等价 JSON 对象数组的三分之一):
      cities/inds  维表; u = [cityIdx, indIdx, plansBitmask, vp,vd,vm, bp,bd,bm]
      sc[i]        第 i 户的稀疏场景列 {"<场景序号>_<方案>": [n, cap_kW]},仅 n>0 时出现
    """
    global _POOL_COMPACT
    if _POOL_COMPACT is not None:
        return _POOL_COMPACT
    pool = load_pool()
    cities, inds = [], []
    ci, ii = {}, {}
    keys = [k for k, _, _ in SCENES if k != "base"]
    us, scs = [], []
    for u in pool:
        c = u["city"] or ""
        if c not in ci:
            ci[c] = len(cities); cities.append(c)
        d = u["industry1"] or "其他"
        if d not in ii:
            ii[d] = len(inds); inds.append(d)
        pl = u["plans"] or []
        mask = (1 if PLAN_PEAK in pl else 0) | (2 if PLAN_DR in pl else 0) | (4 if PLAN_MAINT in pl else 0)
        us.append([ci[c], ii[d], mask,
                   int(u["valid_peak"] or 0), int(u["valid_dr"] or 0), int(u["valid_maint"] or 0),
                   round(u["cap_base_peak"] or 0.0, 1), round(u["cap_base_dr"] or 0.0, 1),
                   round(u["cap_base_maint"] or 0.0, 1)])
        sp = {}
        for si, k in enumerate(keys):
            for pk in ("peak", "dr"):
                n = int(u.get("n_%s_%s" % (k, pk), 0) or 0)
                if n > 0:
                    sp["%d_%s" % (si, pk)] = [n, round(u.get("cap_%s_%s" % (k, pk), 0.0) or 0.0, 1)]
        scs.append(sp)
    _POOL_COMPACT = {"cities": cities, "inds": inds, "scenes": keys,
                     "scene_names": [SCENE_NAME[k] for k in keys],
                     "u": us, "sc": scs,
                     "period_factor": {p: {a: v for a, v in m.items()} for p, m in PERIOD_FACTOR.items()},
                     "plans": [PLAN_PEAK, PLAN_DR, PLAN_MAINT],
                     "priority": {PLAN_PEAK: 1, PLAN_DR: 2, PLAN_MAINT: 3},
                     "version": "v4-scene-recalib"}
    return _POOL_COMPACT


def scene_table():
    """场景信息表:每个场景 × 每个方案的判据、命中业务日、三档户数与容量。
    三档口径与 build_pool 完全一致 —— 数据不足只看企业自身实绩天数,与天气无关。"""
    days = scene_days()
    pool = load_pool()
    rows, pool_size = [], {}
    for pk, pn in (("peak", PLAN_PEAK), ("dr", PLAN_DR)):
        inpool = [u for u in pool if (u["valid_%s" % pk] or 0) >= 1]
        pool_size[pk] = {"plan": pn, "users": len(inpool),
                         "thin": sum(1 for u in inpool if (u["valid_%s" % pk] or 0) < 2),
                         "days_total": (days.get(pk) or {}).get("days_total", 0)}
        for k, name, special in SCENES:
            if k == "base":
                continue
            e = n0 = t = 0; we = wp = 0.0
            for u in inpool:
                vd = u["valid_%s" % pk] or 0
                cs = u.get("cap_%s_%s" % (k, pk), 0.0) or 0.0
                nn = u.get("n_%s_%s" % (k, pk), 0.0) or 0
                b = u["cap_base_%s" % pk] or 0.0
                if b <= 0:
                    b = _cross_base(u)
                if vd < 2:
                    t += 1; wp += b
                elif nn >= 1:
                    e += 1; v = cs if cs > 0 else b; we += v; wp += v
                else:
                    n0 += 1; wp += b
            r = dict(SCENE_RULE.get(k, {}))
            r.update({"key": k, "name": name, "plan": pn, "plan_key": pk,
                      "hit_days": (days.get(pk) or {}).get(k, []),
                      "excellent": e, "normal": n0, "thin": t,
                      "wan_excellent": r2(we / 10000.0), "wan_pool": r2(wp / 10000.0)})
            rows.append(r)
    return {"rows": rows, "pool": pool_size, "rule": SCENE_RULE,
            "grade_rule": [
                {"grade": "数据不足", "cond": "该企业该方案的可调实绩天数 < 2 天",
                 "value": "回退基准值(基准也为 0 时取跨方案最大基准)",
                 "note": "讲的是这家企业自身的可调数据够不够,与天气罕见与否无关;先于其余两档判定"},
                {"grade": "优秀", "cond": "实绩天数 ≥ 2 天,且该场景命中过(n ≥ 1)",
                 "value": "场景实测值 cap_<场景>_<方案>;该场景当日未测到量值时回退基准值",
                 "note": "撞上了这个场景,就有场景实测可依"},
                {"grade": "正常", "cond": "实绩天数 ≥ 2 天,但该场景未命中(n = 0)",
                 "value": "基准值 cap_base_<方案>",
                 "note": "该场景对这户没发生过,按基准能力正常参与,不打标不惩罚"}],
            "version": "v4-scene-recalib"}



def evaluate(req):
    pool, meta = build_pool(req)
    strat = req.get("strategy", "bigfirst")
    d = dispatch(pool, meta, req.get("gap_wan", 100.0), strat)
    sel = d["selected"]
    # 统计块
    tier_stat = {"优秀": {"count": 0, "wan": 0.0}, "正常": {"count": 0, "wan": 0.0}, "数据不足": {"count": 0, "wan": 0.0}}
    plan_stat, city_stat, ind_stat = {}, {}, {}
    exc_n = 0
    for x in sel:
        if x["dispatch"] <= 0:
            continue
        t = tier_stat[x["tier"]]; t["count"] += 1; t["wan"] += x["dispatch"]
        plan_stat.setdefault(x["assign"], {"count": 0, "wan": 0.0})
        plan_stat[x["assign"]]["count"] += 1; plan_stat[x["assign"]]["wan"] += x["dispatch"]
        city_stat.setdefault(x["city"], {"count": 0, "wan": 0.0})
        city_stat[x["city"]]["count"] += 1; city_stat[x["city"]]["wan"] += x["dispatch"]
        ind = x["industry"] or "其他"
        ind_stat.setdefault(ind, {"count": 0, "wan": 0.0})
        ind_stat[ind]["count"] += 1; ind_stat[ind]["wan"] += x["dispatch"]
        if x["excellent"]:
            exc_n += 1
    for t in tier_stat.values(): t["wan"] = r2(t["wan"])
    def rnd(dd): return {k: {"count": v["count"], "wan": r2(v["wan"])} for k, v in dd.items()}
    city_sorted = dict(sorted(rnd(city_stat).items(), key=lambda kv: -kv[1]["wan"]))
    sel_disp = [x for x in sel if x["dispatch"] > 0]
    sel_disp.sort(key=lambda x: -x["dispatch"])
    detail = [{"user_no": x["user_no"], "user_name": x["user_name"], "city": x["city"],
               "industry": x["industry"], "assign": x["assign"], "contrib_wan": r2(x["dispatch"]),
               "suggest_period": x["suggest"], "badge_warn": x["badge_warn"], "badge_excellent": x["excellent"]}
              for x in sel_disp[:200]]
    summary = {"completion": r1(d["completion"]), "served_wan": r2(d["served"]),
               "cap_limit_wan": r2(d["cap_limit"]), "gap_wan": r2(d["gap"]),
               "selected_users": len(sel_disp), "pool_users": len(pool),
               "scen_covered": sum(1 for x in pool if x["n"] > 0),
               "scene_valued": sum(1 for x in pool if x.get("from_scene")),   # 取到场景实测值的户数
               "base_fallback": sum(1 for x in pool if not x.get("from_scene")),  # 回退到基准值的户数
               "dropped_users": meta.get("dropped", 0),  # 三个方案都无实测量值、未入池的户数
               "concentration": r1(d["concentration"]), "satisfiable": d["satisfiable"],
               "detail_shown": len(detail), "detail_truncated": len(sel_disp) > len(detail)}
    return {"summary": summary, "tier_stat": tier_stat, "plan_stat": rnd(plan_stat),
            "city_stat": city_sorted, "industry_stat": rnd(ind_stat),
            "excellent": {"count": exc_n, "scenario": SCENE_NAME[meta["scenario"]]},
            "alerts": region_alerts(pool, meta, d),
            "detail": detail,
            "config": {"region": meta["region"], "plans": meta["selected"],
                       "scenario": SCENE_NAME[meta["scenario"]], "gap_wan": r2(d["gap"]),
                       "output_ratio": int(req.get("output_ratio", 90)),
                       "strategy": ("置信优先(firm)" if strat == "firm" else ("广度优先" if strat == "breadth" else "大用户优先"))}}


def preview(req):
    pool, meta = build_pool(req)
    cap = sum(x["contrib_wan"] for x in pool)
    plan_prev = {}
    for x in pool:
        plan_prev.setdefault(x["assign"], {"count": 0, "wan": 0.0})
        plan_prev[x["assign"]]["count"] += 1; plan_prev[x["assign"]]["wan"] += x["contrib_wan"]
    d = {"cap_limit": cap, "concentration": 0, "gap": 0}
    alerts = region_alerts(pool, meta, d)
    return {"cap_limit_wan": r2(cap), "pool_users": len(pool),
            "alerts": alerts,
            "plan_stat_preview": {k: {"count": v["count"], "wan": r2(v["wan"])} for k, v in plan_prev.items()}}


def scan(req):
    """9 场景一键扫描：固定区域/方案/缺口/出力/策略，遍历 9 场景。"""
    rows = []
    for k, name, special in SCENES:
        r = dict(req); r["scenario"] = k
        res = evaluate(r)
        s = res["summary"]
        pool, meta = build_pool(r)
        fallback = special and not any(x["n"] > 0 for x in pool)
        rows.append({"scenario_key": k, "scenario_name": name, "special": special,
                     "satisfiable": s["satisfiable"], "completion": s["completion"],
                     "served_wan": s["served_wan"], "cap_limit_wan": s["cap_limit_wan"],
                     "selected_users": s["selected_users"], "excellent_users": res["excellent"]["count"],
                     "tier": ("优秀" if res["excellent"]["count"] > 0 else "正常"),
                     "fallback": fallback,
                     "note": ("无实绩·取值回退固定值（非极端实绩）" if fallback else "")})
    # [62] 动态一句话结论:仅用整数计数(satisfiable/excellent,均为 C/S↔B/S 已对齐字段),
    # 不含浮点,保证两侧逐字一致、不破真值对比基线。
    n_ok = sum(1 for r in rows if r["satisfiable"])
    n_exc = sum(1 for r in rows if r["excellent_users"] > 0)
    conclusion = "%d 个场景中 %d 个可满足、%d 个不可满足,%d 个录得优秀实绩。" % (
        len(rows), n_ok, len(rows) - n_ok, n_exc)
    return {"scan": rows, "conclusion": conclusion,
            "config": evaluate(dict(req, scenario="base"))["config"]}


def sweep(req):
    """缺口敏感性：缺口 from..to..step 扫描完成度。"""
    g0 = float(req.get("gap_from", 0)); step = max(1.0, float(req.get("gap_step", 20)))
    pool, meta = build_pool(req)
    cap = sum(x["contrib_wan"] for x in pool)
    g1 = float(req.get("gap_to", 0) or cap * 1.2)
    g1 = min(g1, cap * 1.5)
    strat = req.get("strategy", "bigfirst")
    points, prev_users = [], 0
    g = g0
    while g <= g1 + 1e-6:
        d = dispatch([dict(x) for x in pool], meta, g, strat)
        nsel = len([x for x in d["selected"] if x["dispatch"] > 0])
        points.append({"gap_wan": r2(g), "completion": r1(d["completion"]),
                       "served_wan": r2(d["served"]), "selected_users": nsel,
                       "marginal_users": max(0, nsel - prev_users)})
        prev_users = nsel
        g += step
    return {"cap_limit_wan": r2(cap), "critical_gap_wan": r2(cap), "points": points,
            "config": evaluate(req)["config"]}


def compare(req):
    a = evaluate(req.get("a", {})); b = evaluate(req.get("b", {}))
    def blk(res, label):
        s = res["summary"]
        return {"label": label, "completion": s["completion"], "served_wan": s["served_wan"],
                "selected_users": s["selected_users"], "concentration": s["concentration"],
                "tier_stat": {k: v["count"] for k, v in res["tier_stat"].items()}}
    la = "大用户优先" if req.get("a", {}).get("strategy", "bigfirst") != "breadth" else "广度优先"
    lb = "大用户优先" if req.get("b", {}).get("strategy", "bigfirst") != "breadth" else "广度优先"
    A, B = blk(a, la), blk(b, lb)
    return {"a": A, "b": B, "diff": {
        "completion": r1(A["completion"] - B["completion"]),
        "selected_users": A["selected_users"] - B["selected_users"],
        "concentration": r1(A["concentration"] - B["concentration"]),
        "identical": (not a["summary"]["satisfiable"] and not b["summary"]["satisfiable"]),
        "conclusion": "A 少数大户即可满足、单户压力大；B 摊薄、单户压力小"}}


def solve(req):
    pool, meta = build_pool(req)
    cap = sum(x["contrib_wan"] for x in pool)
    target = req.get("target", "max_gap")
    # 健壮性[78]:前端「重新求解」常传完成度目标但漏了 target=min_users → 旧逻辑停在 max_gap 恒定值。
    # 兼容多种参数名,只要带了完成度目标就自动切到反解最少用户模式。
    ct_raw = req.get("completion_target",
                     req.get("target_completion", req.get("completion", req.get("target_gap"))))
    if ct_raw is not None and target == "max_gap":
        target = "min_users"
    if target == "max_gap":
        return {"target": "max_gap", "max_gap_wan": r2(cap), "cap_limit_wan": r2(cap),
                "pool_users": len(pool)}
    ct = float(ct_raw if ct_raw is not None else 0.9)
    if ct > 1:            # 兼容百分数入参(如 90 → 0.9)
        ct = ct / 100.0
    ct = max(0.05, min(1.0, ct))
    need = cap * ct
    ordered = sorted(pool, key=sort_key(meta))
    acc, users = 0.0, []
    for x in ordered:
        if acc >= need:
            break
        acc += x["contrib_wan"]
        users.append({"user_no": x["user_no"], "user_name": x["user_name"], "city": x["city"],
                      "industry": x["industry"], "assign": x["assign"], "contrib_wan": r2(x["contrib_wan"])})
    disp = sorted([u["contrib_wan"] for u in users], reverse=True)
    conc = (sum(disp[:3]) / acc * 100.0) if acc > 0 else 0.0
    return {"target": "min_users", "max_gap_wan": r2(cap), "completion_target": ct,
            "result": {"required_users": len(users), "served_wan": r2(acc),
                       "completion": r1(ct * 100), "concentration": r1(conc), "users": users}}


def report(req):
    res = evaluate(req); s = res["summary"]; c = res["config"]
    md = []
    md.append("## 仿真预测 · 缺口驱动评估报告（真实数据 · 规则模板生成）\n")
    md.append("**评估结论**：区域「%s」在「%s」场景下，目标缺口 %s 万千瓦，缺口完成度 **%s%%**，%s。\n"
              % (c["region"], c["scenario"], s["gap_wan"], s["completion"],
                 "可满足" if s["satisfiable"] else "不可满足"))
    md.append("**取值与执行口径**：纳入用户 %d 户（资源池 %d 户），已满足量 %s 万千瓦，可调能力上限 %s 万千瓦，主策略「%s」，出力 %d%%。\n"
              % (s["selected_users"], s["pool_users"], s["served_wan"], s["cap_limit_wan"], c["strategy"], c["output_ratio"]))
    md.append("**数据质量三档**：优秀 %d 户 / 正常 %d 户 / 数据不足 %d 户。\n"
              % (res["tier_stat"]["优秀"]["count"], res["tier_stat"]["正常"]["count"], res["tier_stat"]["数据不足"]["count"]))
    md.append("**分方案构成**：" + "；".join("%s %s 万千瓦(%d户)" % (k, v["wan"], v["count"]) for k, v in res["plan_stat"].items()) + "。\n")
    top_city = list(res["city_stat"].items())[:5]
    md.append("**地市分布(Top5)**：" + "；".join("%s %s 万千瓦" % (k, v["wan"]) for k, v in top_city) + "。\n")
    md.append("**优势**：极端实绩优秀用户 %d 户（%s 场景）。\n" % (res["excellent"]["count"], res["excellent"]["scenario"]))
    if res["alerts"]:
        md.append("**风险提示**：" + "；".join(a["msg"] for a in res["alerts"]) + "。\n")
    md.append("**调配建议**：资源集中度 %s%%，%s。\n"
              % (s["concentration"], "建议拓宽参与面以分散风险" if s["concentration"] >= 40 else "分布较均衡"))
    return {"report_md": "\n".join(md), "summary": s}


def report_pdf(req):
    """FR-8 策略报告 PDF：图文并茂(结论横幅+KPI+条形图/饼图+明细表+可操作建议)。
    reportlab 为「可选依赖」；未装返回提示让前端回退浏览器打印。返回 (pdf_bytes 或 None, err 或 None)。"""
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.units import mm
        from reportlab.lib import colors as rc
        from reportlab.pdfbase import pdfmetrics
        from reportlab.pdfbase.cidfonts import UnicodeCIDFont
        from reportlab.pdfgen import canvas as _canvas
        from reportlab.graphics.shapes import Drawing
        from reportlab.graphics.charts.piecharts import Pie
        from reportlab.graphics import renderPDF
    except Exception:
        return None, "PDF 导出需可选依赖 reportlab（pip install reportlab）；未安装时请用浏览器打印另存为 PDF"
    import io as _io, time as _t
    res = evaluate(req); s = res["summary"]; c = res["config"]
    try:
        pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light")); FONT = "STSong-Light"
    except Exception:
        FONT = "Helvetica"
    BLUE = rc.HexColor('#1A56A0'); CYAN = rc.HexColor('#0EA5E9'); GREEN = rc.HexColor('#10B981')
    AMBER = rc.HexColor('#F59E0B'); RED = rc.HexColor('#EF4444'); SLATE = rc.HexColor('#64748B')
    VIOLET = rc.HexColor('#8B5CF6'); LIGHT = rc.HexColor('#EEF2F7'); INK = rc.HexColor('#0F172A'); MUT = rc.HexColor('#64748B')
    buf = _io.BytesIO(); cv = _canvas.Canvas(buf, pagesize=A4); W, H = A4; M = 16 * mm
    page = [1]; ok = bool(s["satisfiable"])
    def chrome():
        cv.setFillColor(BLUE); cv.rect(0, H - 13 * mm, W, 13 * mm, fill=1, stroke=0)
        cv.setFillColor(rc.white); cv.setFont(FONT, 13); cv.drawString(M, H - 9 * mm, "虚拟电厂仿真 · 缺口驱动评估报告")
        cv.setFont(FONT, 7.5); cv.drawRightString(W - M, H - 9 * mm, "Zhejiang VPP · Gap-Driven Evaluation")
        cv.setFillColor(MUT); cv.setFont(FONT, 7.5)
        cv.drawString(M, 7 * mm, "浙江省域虚拟电厂仿真平台 · 基于 ClickHouse 真实数据 · 规则模板自动生成 · " + _t.strftime("%Y-%m-%d"))
        cv.drawRightString(W - M, 7 * mm, "第 %d 页" % page[0]); cv.setFillColor(INK)
    def newpage():
        cv.showPage(); page[0] += 1; chrome()
    def sect(y, t):
        cv.setFillColor(BLUE); cv.rect(M, y, 3, 5 * mm, fill=1, stroke=0)
        cv.setFillColor(INK); cv.setFont(FONT, 11); cv.drawString(M + 5 * mm, y + 1.2 * mm, t)
        return y - 6 * mm
    def hbars(x, y, w, items, col, rowh=7 * mm, fmt="%.1f"):
        mx = max([v for _, v in items] + [1])
        for i, (lab, val) in enumerate(items):
            ry = y - i * rowh
            cv.setFillColor(INK); cv.setFont(FONT, 8.5); cv.drawString(x, ry, str(lab)[:11])
            bx = x + 26 * mm; bw = w - 26 * mm - 18 * mm
            cv.setFillColor(LIGHT); cv.roundRect(bx, ry - 1.2 * mm, bw, 4 * mm, 1.2, fill=1, stroke=0)
            cval = col(i) if callable(col) else col
            cv.setFillColor(cval); cv.roundRect(bx, ry - 1.2 * mm, max(3, bw * (val / mx)), 4 * mm, 1.2, fill=1, stroke=0)
            cv.setFillColor(INK); cv.setFont(FONT, 8.5); cv.drawRightString(x + w, ry, fmt % val)
        return y - len(items) * rowh - 2 * mm
    def pie(x, y, size, data, labels, cols, title):
        cv.setFillColor(INK); cv.setFont(FONT, 9.5); cv.drawString(x, y + size + 2 * mm, title)
        d = Drawing(size, size); p = Pie(); p.x = 0; p.y = 0; p.width = size; p.height = size
        p.data = [max(0.0001, v) for v in data]; p.labels = None; p.sideLabels = 0
        for i in range(len(data)):
            p.slices[i].fillColor = cols[i]; p.slices[i].strokeColor = rc.white; p.slices[i].strokeWidth = 1.2
        d.add(p); renderPDF.draw(d, cv, x, y)
        lx = x + size + 6 * mm; ly = y + size - 4 * mm; tot = sum(data) or 1
        for i, lab in enumerate(labels):
            cv.setFillColor(cols[i]); cv.roundRect(lx, ly, 3.2 * mm, 3.2 * mm, 0.6, fill=1, stroke=0)
            cv.setFillColor(INK); cv.setFont(FONT, 8.3)
            cv.drawString(lx + 5 * mm, ly + 0.4 * mm, "%s  %.1f (%.0f%%)" % (lab, data[i], data[i] / tot * 100))
            ly -= 6 * mm
    def table(x, y, headers, rows, colw, rowh=6.0 * mm):
        tw = sum(colw)
        cv.setFillColor(BLUE); cv.rect(x, y - rowh, tw, rowh, fill=1, stroke=0)
        cv.setFillColor(rc.white); cv.setFont(FONT, 8.3); cx = x
        for i, hd in enumerate(headers):
            cv.drawString(cx + 1.6 * mm, y - rowh + 1.9 * mm, hd); cx += colw[i]
        yy = y - rowh
        for r, row in enumerate(rows):
            if r % 2:
                cv.setFillColor(LIGHT); cv.rect(x, yy - rowh, tw, rowh, fill=1, stroke=0)
            cv.setFillColor(INK); cv.setFont(FONT, 8); cx = x
            for i, cell in enumerate(row):
                cv.drawString(cx + 1.6 * mm, yy - rowh + 1.9 * mm, str(cell)[:18]); cx += colw[i]
            yy -= rowh
        cv.setStrokeColor(rc.HexColor('#E2E8F0')); cv.setLineWidth(0.4); cv.rect(x, yy, tw, y - yy, fill=0, stroke=1)
        return yy - 2 * mm

    chrome()
    y = H - 18 * mm
    # 结论横幅
    bc = GREEN if ok else RED
    cv.setFillColor(bc); cv.roundRect(M, y - 17 * mm, W - 2 * M, 17 * mm, 3, fill=1, stroke=0)
    cv.setFillColor(rc.white); cv.setFont(FONT, 13)
    cv.drawString(M + 6 * mm, y - 7 * mm, "评估结论：%s" % ("目标缺口可满足 ✓" if ok else "目标缺口不可满足 ✗"))
    cv.setFont(FONT, 8.8)
    cv.drawString(M + 6 * mm, y - 13.5 * mm, "区域「%s」· %s 场景 · 目标缺口 %.0f 万千瓦 · 完成度 %.1f%% · 主策略「%s」· 出力 %d%%"
                  % (c["region"], c["scenario"], s["gap_wan"], s["completion"], c["strategy"], c["output_ratio"]))
    y -= 23 * mm
    # KPI 6 宫格
    kpis = [("目标缺口", "%.0f" % s["gap_wan"], "万千瓦", BLUE), ("缺口完成度", "%.1f%%" % s["completion"], "", GREEN if ok else AMBER),
            ("已满足量", "%.1f" % s["served_wan"], "万千瓦", CYAN), ("可调能力上限", "%.1f" % s["cap_limit_wan"], "万千瓦", SLATE),
            ("纳入用户", "%d" % s["selected_users"], "户", VIOLET), ("资源集中度", "%.1f%%" % s["concentration"], "", AMBER)]
    gap = 3 * mm; bw = (W - 2 * M - 5 * gap) / 6; bh = 18 * mm
    for i, (lab, val, unit, col) in enumerate(kpis):
        bx = M + i * (bw + gap)
        cv.setFillColor(rc.HexColor('#F8FAFC')); cv.roundRect(bx, y - bh, bw, bh, 2, fill=1, stroke=0)
        cv.setFillColor(col); cv.roundRect(bx, y - 2, bw, 2, 1, fill=1, stroke=0)
        cv.setFillColor(MUT); cv.setFont(FONT, 7); cv.drawCentredString(bx + bw / 2, y - 6 * mm, lab)
        cv.setFillColor(col); cv.setFont(FONT, 13); cv.drawCentredString(bx + bw / 2, y - 12 * mm, val)
        cv.setFillColor(MUT); cv.setFont(FONT, 6.5); cv.drawCentredString(bx + bw / 2, y - 15.5 * mm, unit)
    y -= bh + 8 * mm
    # 缺口达成 条形图
    y = sect(y, "缺口达成对比（万千瓦）")
    y = hbars(M, y, W - 2 * M, [("目标缺口", s["gap_wan"]), ("已满足量", s["served_wan"]), ("可调能力上限", s["cap_limit_wan"])],
              [BLUE, GREEN, SLATE].__getitem__)
    y -= 3 * mm
    # 两饼图：分方案 + 数据质量
    y = sect(y, "可调能力构成")
    plan_items = [(k, v["wan"]) for k, v in res["plan_stat"].items() if v["wan"] > 0]
    pcols = {"移峰填谷": BLUE, "需求响应": GREEN, "集中检修": AMBER}
    pie(M, y - 42 * mm, 40 * mm, [v for _, v in plan_items], [k for k, _ in plan_items],
        [pcols.get(k, SLATE) for k, _ in plan_items], "分方案构成（万千瓦）")
    tier = res["tier_stat"]
    pie(M + 95 * mm, y - 42 * mm, 40 * mm,
        [tier["优秀"]["count"], tier["正常"]["count"], tier["数据不足"]["count"]],
        ["优秀", "正常", "数据不足"], [GREEN, BLUE, AMBER], "数据质量三档（户）")
    y -= 50 * mm

    # ---- 第 2 页 ----
    newpage(); y = H - 20 * mm
    y = sect(y, "地市贡献分布 Top（万千瓦）")
    cities = list(res["city_stat"].items())[:10]
    y = hbars(M, y, W - 2 * M, [(k, v["wan"]) for k, v in cities], BLUE)
    y -= 4 * mm
    y = sect(y, "分方案明细")
    served = s["served_wan"] or 1
    prows = [[k, "%d" % v["count"], "%.2f" % v["wan"], "%.1f%%" % (v["wan"] / served * 100)] for k, v in res["plan_stat"].items()]
    y = table(M, y, ["响应方案", "户数", "可调电力(万千瓦)", "占比"], prows, [40 * mm, 25 * mm, 45 * mm, 30 * mm])
    y -= 4 * mm
    y = sect(y, "地市分布明细 Top10")
    crows = [[k, "%d" % v["count"], "%.2f" % v["wan"], "%.1f%%" % (v["wan"] / served * 100)] for k, v in cities]
    y = table(M, y, ["地市", "户数", "可调电力(万千瓦)", "占比"], crows, [40 * mm, 25 * mm, 45 * mm, 30 * mm])

    # ---- 第 3 页 ----
    newpage(); y = H - 20 * mm
    y = sect(y, "纳入用户明细 Top15（按贡献降序）")
    det = sorted(res.get("detail", []), key=lambda d: -d.get("contrib_wan", 0))[:15]
    urows = [[i + 1, d.get("user_name", ""), d.get("city", ""), d.get("assign", ""),
              "%.2f" % d.get("contrib_wan", 0), d.get("suggest_period", "")] for i, d in enumerate(det)]
    y = table(M, y, ["#", "用户名称", "地市", "方案", "贡献(万千瓦)", "建议时段"], urows,
              [8 * mm, 58 * mm, 18 * mm, 24 * mm, 28 * mm, 28 * mm])
    y -= 6 * mm
    # 可操作建议
    top_plan = max(res["plan_stat"].items(), key=lambda kv: kv[1]["wan"]) if res["plan_stat"] else ("—", {"wan": 0})
    top_city = cities[0] if cities else ("—", {"wan": 0})
    warn_n = tier["数据不足"]["count"]
    adv = ["缺口完成度 %.1f%%，%s。" % (s["completion"], "在当前资源池内目标可达成" if ok else "需追加资源或放宽口径"),
           "主力方案为「%s」，贡献 %.2f 万千瓦（占 %.0f%%）。" % (top_plan[0], top_plan[1]["wan"], top_plan[1]["wan"] / served * 100),
           "纳入 %d 户即满足缺口，资源利用高效（池内 %d 户）。" % (s["selected_users"], s["pool_users"])]
    if res["excellent"]["count"] > 0:
        adv.append("含极端实绩优秀用户 %d 户，履约可靠性高。" % res["excellent"]["count"])
    risk = [a["msg"] for a in res["alerts"]]
    if s["concentration"] >= 40:
        risk.append("资源集中度 %.1f%% 偏高，少数大户主导，单点退出影响大。" % s["concentration"])
    if warn_n > 0:
        risk.append("含数据不足户 %d 户（自身可调实绩不足 2 天），履约存在不确定性。" % warn_n)
    if not risk:
        risk.append("未检测到显著风险，资源分布与数据质量良好。")
    act = ["优先与纳入的 %d 户签订需求响应协议，锁定 %.1f 万千瓦可调能力。" % (s["selected_users"], s["served_wan"]),
           "可调上限 %.1f 万千瓦 > 已满足 %.1f，留 %.1f 万千瓦余量应对追加缺口。" % (s["cap_limit_wan"], s["served_wan"], max(0, s["cap_limit_wan"] - s["served_wan"])),
           "重点保障 %s 等高贡献地市，强化通信、计量与现场配套。" % top_city[0]]
    if warn_n > 0:
        act.append("对 %d 户数据不足用户补全历史计量数据后再纳入，提升履约确定性。" % warn_n)
    if s["concentration"] >= 40:
        act.append("适度拓宽参与面、增加中小用户，降低资源集中度风险。")
    def bullets(y, title, items, col):
        y = sect(y, title)
        for it in items:
            if y < 22 * mm:
                newpage(); y = H - 20 * mm
            cv.setFillColor(col); cv.circle(M + 1.6 * mm, y + 1.4 * mm, 1.1 * mm, fill=1, stroke=0)
            cv.setFillColor(INK); cv.setFont(FONT, 9)
            # 自动换行
            line = ""; xx = M + 5 * mm; maxw = W - M - xx
            for ch_ in str(it):
                if pdfmetrics.stringWidth(line + ch_, FONT, 9) > maxw:
                    cv.drawString(xx, y, line); y -= 5 * mm; line = ch_
                else:
                    line += ch_
            cv.drawString(xx, y, line); y -= 6.2 * mm
        return y - 2 * mm
    y = bullets(y, "优势分析", adv, GREEN)
    y = bullets(y, "风险提示", risk, AMBER)
    y = bullets(y, "可操作建议", act, BLUE)
    cv.save()
    return buf.getvalue(), None


def dashboard(req=None):
    pool = load_pool()
    pool_u = len(pool)          # 建档在册户数(含基准容量为 0 的),仅作参考,不作"去重可调户数"用
    peak = sum(x["cap_base_peak"] for x in pool if PLAN_PEAK in x["plans"]) / 10000.0
    dr = sum(x["cap_base_dr"] for x in pool if PLAN_DR in x["plans"]) / 10000.0
    maint = sum(x["cap_base_maint"] for x in pool if PLAN_MAINT in x["plans"]) / 10000.0
    # 去重口径与可调能力模块统一:直接复用 _cap_assign——按【检修 > 需求响应 > 移峰】优先级
    # 取首个基准容量>0 的方案,基准容量全为 0 的户不计入(与 /api/capacity/summary 完全一致)。
    # 此前这里自成一套「取容量最大的方案、且零容量户也计数」,结果比主口径高 21%
    # (902.10 万千瓦 / 2229 户 vs 745.44 万千瓦 / 2097 户),同一个"总可调"在不同页面对不上。
    by_city, by_ind = {}, {}
    by_plan = {PLAN_PEAK: {"wan": 0.0, "u": 0}, PLAN_DR: {"wan": 0.0, "u": 0}, PLAN_MAINT: {"wan": 0.0, "u": 0}}
    dedup_u = 0
    for u in pool:
        plan, cap = _cap_assign(u, PLANS_ALL)
        if plan is None or cap <= 0:
            continue
        dedup_u += 1
        w = cap / 10000.0
        by_city.setdefault(u["city"], {"wan": 0.0, "u": 0}); by_city[u["city"]]["wan"] += w; by_city[u["city"]]["u"] += 1
        ind = u["industry1"] or "其他"
        by_ind.setdefault(ind, {"wan": 0.0, "u": 0}); by_ind[ind]["wan"] += w; by_ind[ind]["u"] += 1
        by_plan[plan]["wan"] += w; by_plan[plan]["u"] += 1
    cap_total = sum(v["wan"] for v in by_plan.values())
    scen_cov = []
    for k, name, _ in SCENES:
        if k == "base": continue
        c = sum(1 for u in pool if u.get("n_%s_peak" % k, 0) > 0 or u.get("n_%s_dr" % k, 0) > 0)
        scen_cov.append({"key": k, "name": name, "users": c})
    by_city_l = sorted([{"city": k, "wan": r2(v["wan"]), "u": v["u"]} for k, v in by_city.items()], key=lambda x: -x["wan"])
    by_ind_l = sorted([{"ind": k, "wan": r2(v["wan"]), "u": v["u"]} for k, v in by_ind.items()], key=lambda x: -x["wan"])
    # 24h 示意曲线(省总能力×典型日形态)
    shape = [.62,.58,.55,.53,.52,.54,.6,.68,.78,.86,.92,.95,.9,.88,.9,.93,.96,.99,1,.95,.86,.78,.7,.65]
    curve = [{"h": i, "v": r2(cap_total * shape[i])} for i in range(24)]
    return {"total": {"u": dedup_u, "poolUsers": pool_u, "cap": r2(cap_total), "peak": r2(peak), "dr": r2(dr), "maint": r2(maint)},
            "by_city": by_city_l, "by_industry": by_ind_l[:8], "scen_cov": scen_cov,
            "curve": curve,
            # 方案能力构成:去重口径(一户只归一个方案),三项之和=total.cap,作为真实"构成"
            "plan_split": [{"name": PLAN_PEAK, "wan": r2(by_plan[PLAN_PEAK]["wan"]), "users": by_plan[PLAN_PEAK]["u"]},
                           {"name": PLAN_DR, "wan": r2(by_plan[PLAN_DR]["wan"]), "users": by_plan[PLAN_DR]["u"]},
                           {"name": PLAN_MAINT, "wan": r2(by_plan[PLAN_MAINT]["wan"]), "users": by_plan[PLAN_MAINT]["u"]}],
            "ts": ""}


_WEATHER = None
_WEATHER_TS = 0.0
_WEATHER_TTL = 600.0     # 历史统计变化慢，10 分钟足够；但不能像原来那样永不失效
def weather_stats():
    """真实天气派生：各特殊场景命中天数(地市×日, ods_weather_data)。FR-2.3 口径。"""
    global _WEATHER, _WEATHER_TS
    if _WEATHER is not None and (time.time() - _WEATHER_TS) < _WEATHER_TTL:
        return _WEATHER
    # 判据必须与 etl/build_adjustable.py（v4-scene-recalib）逐字一致：同一个「场景」
    # 在感知统计与场景表里若用两套判据，页面报的天数和沙盘推演用的场景就对不上。
    #   强降雨 = 日累计降水≥10mm（不是最大小时降水）  低温 = 最低温≤2℃（不是≤5）
    #   大风Ⅰ级 = 风级≥4   大风Ⅱ级 = 风级≥5（原先把两档并成一个 gale5）
    sql = ("WITH daily AS (SELECT city, toDate(data_date_time) d, max(temperature) tmax, "
           "min(temperature) tmin, sum(precipitation) prcp, max(wind_level) wmax "
           "FROM ods_weather_data GROUP BY city, d) "
           "SELECT city, countIf(tmax>=35) heat, countIf(tmin<=2) cold, countIf(prcp>=10) rainstorm, "
           "countIf(tmin<=2 AND prcp>=0.5) freezerain, countIf(wmax>=4) gale5, "
           "countIf(wmax>=5) gale6, count() days "
           "FROM daily GROUP BY city ORDER BY city")
    try:
        rows = ch_rows(sql)
    except Exception as e:
        return {"error": str(e)}
    cities = [r["city"] for r in rows]
    total = {k: sum(int(r[k]) for r in rows)
             for k in ("heat", "cold", "rainstorm", "freezerain", "gale5", "gale6", "days")}
    by_city = [{"city": r["city"], "heat": int(r["heat"]), "cold": int(r["cold"]),
                "rainstorm": int(r["rainstorm"]), "freezerain": int(r["freezerain"]),
                "gale5": int(r["gale5"]), "gale6": int(r["gale6"]),
                "days": int(r["days"])} for r in rows]
    _WEATHER = {"cities": cities, "missing_weather": [c for c in REGIONS[1:] if c not in cities],
                "thresholds": {"heat": "日最高温≥35℃", "cold": "日最低温≤2℃",
                               "rainstorm": "日累计降水≥10mm（强降雨·中雨及以上）",
                               "freezerain": "日最低温≤2℃且日降水≥0.5mm（雨雪冰冻）",
                               "gale5": "日最大风级≥4（大风Ⅰ级）", "gale6": "日最大风级≥5（大风Ⅱ级）"},
                "total": total, "by_city": by_city,
                "caliber": "与 etl/build_adjustable.py v4-scene-recalib 同口径",
                "note": "历史统计来自 ods_weather_data（10 地市，丽水无历史气象）；"
                        "当前实况见 /api/sense/weather-live（11 地市全覆盖）"}
    _WEATHER_TS = time.time()
    return _WEATHER


_RADAR = None
def user_profile(user_no):
    if not _UNO_RE.match(str(user_no or "")):
        return {"error": "非法户号", "user_no": str(user_no)[:40]}
    u = load_one_user(user_no)
    if not u:
        return {"error": "用户不存在", "user_no": user_no}
    # 真实雷达(取该用户最新一条)
    radar = None
    try:
        rr = ch_rows("SELECT v1_daily_elec_kwh_lg10 v1,v2_daily_max_load_lg10 v2,v3_peak_period_elec_kwh_lg10 v3,"
                     "v4_daily_stability v4,v5_daily_stability v5,v6_weekly_periodicity v6 "
                     "FROM dws_user_feature_radar WHERE user_no='%s' ORDER BY data_date DESC LIMIT 1"
                     % _esc(user_no))  # nosec B608 - user_no 已经 load_pool 校验存在 + _esc 白名单过滤
        if rr:
            radar = rr[0]
    except Exception:
        radar = None
    assign = None
    for p in [PLAN_MAINT, PLAN_DR, PLAN_PEAK]:
        if p in u["plans"]:
            assign = p; break
    scenes = []
    for k, name, special in SCENES:
        if k == "base": continue
        n = max(u.get("n_%s_peak" % k, 0), u.get("n_%s_dr" % k, 0))
        scenes.append({"key": k, "name": name, "special": special, "n": int(n),
                       "fallback": n == 0})
    return {"user_no": u["user_no"], "user_name": u["user_name"], "city": u["city"],
            "industry": u["industry1"], "assign": assign,
            "caps": {"peak": r2(u["cap_base_peak"] / 10000), "dr": r2(u["cap_base_dr"] / 10000),
                     "maint": r2(u["cap_base_maint"] / 10000)},
            "valid": {"peak": int(u["valid_peak"]), "dr": int(u["valid_dr"]), "maint": int(u["valid_maint"])},
            "periods": {"peak": u.get("suggest_period_peak", ""), "dr": u.get("suggest_period_dr", ""),
                        "maint": u.get("suggest_period_maint", "")},
            "scenes": scenes, "radar": radar}


def meta():
    return {"regions": REGIONS, "plans": PLANS_ALL,
            "scenarios": [{"key": k, "name": n, "special": sp} for k, n, sp in SCENES],
            "strategies": [{"key": "bigfirst", "name": "大用户优先"}, {"key": "breadth", "name": "广度优先"}, {"key": "firm", "name": "置信优先(CBL firm)"}],
            "prefs": [{"key": "pref_realdata", "name": "优先实际数据", "cond": "仅6特殊场景"},
                      {"key": "pref_peakdr", "name": "优先削峰/需求", "cond": "仅检修+≥1其他方案"}],
            "output_ratio": {"min": 60, "max": 100, "default": 90},
            "special_scenarios": sorted(SPECIAL)}


# ---------------- 可调能力（FR-4，由宽表实时计算） ----------------
_CAP_PRIORITY = [(PLAN_MAINT, "cap_base_maint"), (PLAN_DR, "cap_base_dr"), (PLAN_PEAK, "cap_base_peak")]

def _cap_assign(u, selected):
    # 按优先级(检修>需求响应>移峰)取所选方案中"基准容量>0"的最高优先方案。
    # BUG-006:首选方案基准=0 时须下沉到下一有正容量的所选方案,否则该用户被整体漏计
    # (staging 三场景全选去重户数 1999→2097,CH 直算 OR 口径一致)。所选方案均无正容量才返回 None。
    for p, col in _CAP_PRIORITY:
        if p in selected and p in u["plans"] and u[col] > 0:
            return p, u[col]
    return None, 0.0

def _city_norm(c):
    """地市归一化:前端下拉值常带"市"后缀(宁波市),宽表存裸名(宁波)→ 去尾"市"以正确匹配。"""
    if not c: return c
    c = c.strip()
    return c[:-1] if (len(c) > 1 and c.endswith("市")) else c

def _period_hours(s):
    """解析 suggest_period 时段为时长(小时)。兼容两种格式:
       ① 纯时刻 '08:00-11:00';② 日期时间区间 '2024-07-23 08:00:00-2024-07-23 11:00:00'。
       跨零点/跨日按实际时间差计;空/非法→0。"""
    s = str(s or "")
    # ② 完整日期时间区间:取两端 datetime 直接相减(天差自然计入,跨日不再靠 +24 估算)
    dts = re.findall(r'\d{4}-\d{2}-\d{2}[ T]\d{1,2}:\d{2}(?::\d{2})?', s)
    if len(dts) >= 2:
        try:
            import datetime as _dt
            def _p(x):
                x = x.replace("T", " ")
                fmt = "%Y-%m-%d %H:%M:%S" if x.count(":") >= 2 else "%Y-%m-%d %H:%M"
                return _dt.datetime.strptime(x, fmt)
            d = (_p(dts[-1]) - _p(dts[0])).total_seconds() / 3600.0
            return d if d > 0 else d + 24
        except Exception:
            pass
    # ① 纯时刻 'HH:MM-HH:MM'
    try:
        tm = re.findall(r'(\d{1,2}):(\d{2})', s)
        if len(tm) >= 2:
            h1, m1 = int(tm[0][0]), int(tm[0][1]); h2, m2 = int(tm[-1][0]), int(tm[-1][1])
            d = (h2 + m2 / 60.0) - (h1 + m1 / 60.0)
            return d + 24 if d <= 0 else d
    except Exception:
        pass
    return 0.0

def capacity_summary(scenarios=None, city=None):
    sel = scenarios or PLANS_ALL; city = _city_norm(city)
    total = 0.0; per = {}; users = 0; total_e = 0.0
    for u in load_pool():
        if city and u["city"] != city: continue
        p, cap = _cap_assign(u, sel)
        if p is None or cap <= 0: continue
        w = cap / 10000.0; total += w; users += 1
        # 电量口径与 capacity_region 一致:容量(万kW) × 该方案建议时段时长(h) → 万kWh
        e = w * _period_hours(u.get("suggest_period_" + plan_key(p), ""))
        total_e += e
        per.setdefault(p, {"userCount": 0, "capacityKw": 0.0, "energyKwh": 0.0})
        per[p]["userCount"] += 1; per[p]["capacityKw"] += w; per[p]["energyKwh"] += e
    res = {"可调能力": {"totalCapacityKw": r2(total), "totalEnergyKwh": r2(total_e), "dedupUserCount": users},
            "方案分项": [{"planName": p, "userCount": per.get(p, {}).get("userCount", 0),
                       "capacityKw": r2(per.get(p, {}).get("capacityKw", 0)),
                       "energyKwh": r2(per.get(p, {}).get("energyKwh", 0))} for p in PLANS_ALL if p in sel]}
    try:
        _cbl = (algo_curves.algo_params().get("adjustable_cbl") or {}).get("params") or {}
        if _cbl:
            res["实测潜力CBL"] = {"net_wan": _cbl.get("net_dedup_wan"), "gross_wan": _cbl.get("gross_potential_wan"),
                                "plans": _cbl.get("plan_summary"), "method": "CBL反事实基线·协同去重"}
    except Exception:
        pass
    return res

def capacity_region(scenarios=None, province=None, city=None):
    sel = scenarios or PLANS_ALL; city = _city_norm(city); agg = {}
    keyfn = (lambda u: u["county"]) if city else (lambda u: u["city"])
    for u in load_pool():
        if city and u["city"] != city: continue
        p, cap = _cap_assign(u, sel)
        if p is None or cap <= 0: continue
        k = keyfn(u) or "其他"
        agg.setdefault(k, {"userCount": 0, "capacityKw": 0.0, "energy": 0.0,
                           "byPlan": {q: {"capacityKw": 0.0, "energyKwh": 0.0, "userCount": 0} for q in PLANS_ALL}})
        w = cap / 10000.0
        e = w * _period_hours(u.get("suggest_period_" + plan_key(p), ""))
        agg[k]["userCount"] += 1
        agg[k]["capacityKw"] += w
        agg[k]["energy"] += e
        # 分方案拆分:同一次去重归类的结果顺手累加,供前端「地市加总口径」画分段条,无需额外查询
        bp = agg[k]["byPlan"][p]
        bp["capacityKw"] += w; bp["energyKwh"] += e; bp["userCount"] += 1
    rows = sorted([{"regionName": k, "userCount": v["userCount"], "capacityKw": r2(v["capacityKw"]),
                    "energyKwh": r2(v["energy"]),
                    "byPlan": [{"planName": q, "capacityKw": r2(v["byPlan"][q]["capacityKw"]),
                                "energyKwh": r2(v["byPlan"][q]["energyKwh"]),
                                "userCount": v["byPlan"][q]["userCount"]}
                               for q in PLANS_ALL if q in sel]}
                   for k, v in agg.items()], key=lambda x: -x["capacityKw"])
    return {"可调能力排行": rows}

def _hist_base(city=None):
    """窗口锚点基线(削峰正值 + 城市,【不含场景】)——'近12个月'的末端以此求,确保时段窗口不随场景勾选平移。"""
    b = ["actual_load_kw>0"]
    if city:
        b.append("city='%s'" % _esc(_city_norm(city)))
    return " AND ".join(b)

def _hist_global_max(city=None):
    """全局(不含场景)最大事件日,作为'近12个月'窗口末端。"""
    try:
        r = ch_rows("SELECT toString(max(data_date)) d FROM zhejiang_vpp_data.dwd_adjustable_capacity FINAL WHERE %s" % _hist_base(city))  # nosec B608
        return r[0]["d"] if r and r[0].get("d") else None
    except Exception:
        return None

def _hist_where(scenes=None, dfrom=None, dto=None, city=None, default_window=False):
    """历史事件筛选条件(削峰正值 + 场景 plan_name + 城市 + 日期范围),返回不含 WHERE 的条件串。
    default_window=True 且未给日期范围时,补"近365天"——窗口末端用【不含场景】的全局最大事件日,
    使"近12个月"是固定时间窗、不随勾选的场景而平移(避免勾上集中检修后窗口前移、把移峰/需求早期数据甩出去)。"""
    c = ["actual_load_kw>0"]
    if city:
        c.append("city='%s'" % _esc(_city_norm(city)))
    if scenes:
        ns = [x.strip() for x in str(scenes).split(",") if x.strip()]
        if ns:
            c.append("plan_name IN (%s)" % ",".join("'%s'" % _esc_cn(n) for n in ns))
    has_range = bool(dfrom or dto)
    if dfrom:
        c.append("data_date >= toDate('%s')" % _esc(str(dfrom)))
    if dto:
        c.append("data_date <= toDate('%s')" % _esc(str(dto)))
    cond = " AND ".join(c)
    if default_window and not has_range:
        # 近12个月:相对【当前日期】往前 365 天(随真实日历移动,不锚数据末端)。
        cond += " AND data_date > today() - 365"
    return cond

def capacity_history_calendar(scenes=None, dfrom=None, dto=None, city=None):
    """日历热力(真实,随 场景/时段 筛选):按天聚合削峰正值——count=去重事件、energyWan=Σ(户事件max削峰×时长h)/1e4。
    窗口末端=时段上界(自定义 dto 或筛选后最大事件日),起点=dfrom 或末端往前 365 天;返回窗口内有事件的天 + endDate。"""
    import datetime
    hi = str(dto) if dto else datetime.date.today().isoformat()   # 末端=自定义上界 或【当前日期】(随真实日历移动)
    cond = _hist_where(scenes, None, None, city) + " AND data_date <= toDate('%s')" % _esc(hi)
    cond += (" AND data_date >= toDate('%s')" % _esc(str(dfrom))) if dfrom else (" AND data_date > toDate('%s') - 365" % _esc(hi))
    sql = ("SELECT toString(data_date) date, uniqExact((plan_name,plan_start_time,plan_end_time)) count, "  # nosec B608 - cond 受控
           "round(sum(umax*dur_h)/10000,1) energy_wan FROM ("
           "SELECT data_date, plan_name, plan_start_time, plan_end_time, user_no, max(actual_load_kw) umax, "
           "(toUInt32(toDateTime(plan_end_time))-toUInt32(toDateTime(plan_start_time)))/3600.0 dur_h "
           "FROM zhejiang_vpp_data.dwd_adjustable_capacity FINAL WHERE %s "
           "GROUP BY data_date, plan_name, plan_start_time, plan_end_time, user_no) "
           "GROUP BY date ORDER BY date" % cond)
    try:
        rows = ch_rows(sql)
    except Exception:
        rows = []
    out = [{"date": r.get("date"), "count": int(_num(r.get("count", 0))), "energyWan": r2(_num(r.get("energy_wan", 0)))}
           for r in rows if r.get("date")]
    return {"endDate": hi, "days": out}

def capacity_history_monthly(scenes=None, dfrom=None, dto=None, city=None):
    """月度实绩趋势(真实,随 场景/时段 筛选):按月聚合削峰正值——events=去重事件、energyWan=Σ(户事件max削峰×时长h)/1e4;
    窗口由筛选决定(默认近365天),按月升序。"""
    cond = _hist_where(scenes, dfrom, dto, city, default_window=True)
    sql = ("SELECT month, uniqExact((plan_name,plan_start_time,plan_end_time)) events, "  # nosec B608 - cond 受控
           "round(sum(umax*dur_h)/10000,1) energy_wan FROM ("
           "SELECT substring(plan_start_time,1,7) month, plan_name, plan_start_time, plan_end_time, user_no, "
           "max(actual_load_kw) umax, "
           "(toUInt32(toDateTime(plan_end_time))-toUInt32(toDateTime(plan_start_time)))/3600.0 dur_h "
           "FROM zhejiang_vpp_data.dwd_adjustable_capacity FINAL WHERE %s "
           "GROUP BY month, plan_name, plan_start_time, plan_end_time, user_no) "
           "GROUP BY month ORDER BY month" % cond)
    try:
        rows = ch_rows(sql)
    except Exception:
        return {"months": []}
    items = [{"month": r.get("month"), "events": int(_num(r.get("events", 0))),
              "energyWan": r2(_num(r.get("energy_wan", 0)))} for r in rows if r.get("month")]
    return {"months": items}

def capacity_history_summary(scenes=None, dfrom=None, dto=None, city=None):
    """历史调节实绩·顶部汇总卡(真实,随 场景/时段 筛选,默认近365天):events/users/powerWan/energyWan/avgPowerWan。
    注:源数据只有实际削峰,无"计划值/完成状态",故无响应率/完成率,"完成状态"筛选对真实统计不生效。"""
    cond = _hist_where(scenes, dfrom, dto, city, default_window=True)
    sql = ("SELECT uniqExact((plan_name,plan_start_time,plan_end_time)) events, uniqExact(user_no) users, "  # nosec B608 - cond 受控
           "round(sum(umax)/10000,2) power_wan, round(sum(umax*dur_h)/10000,1) energy_wan "
           "FROM (SELECT plan_name,plan_start_time,plan_end_time,user_no, max(actual_load_kw) umax, "
           "(toUInt32(toDateTime(plan_end_time))-toUInt32(toDateTime(plan_start_time)))/3600.0 dur_h "
           "FROM zhejiang_vpp_data.dwd_adjustable_capacity FINAL WHERE %s "
           "GROUP BY plan_name,plan_start_time,plan_end_time,user_no)" % cond)
    try:
        rows = ch_rows(sql); x = rows[0] if rows else {}
    except Exception:
        return {"events": 0, "users": 0, "powerWan": 0, "energyWan": 0, "avgPowerWan": 0}
    ev = int(_num(x.get("events", 0))); pw = r2(_num(x.get("power_wan", 0)))
    return {"events": ev, "users": int(_num(x.get("users", 0))),
            "powerWan": pw, "energyWan": r2(_num(x.get("energy_wan", 0))),
            "avgPowerWan": r2(pw / ev) if ev > 0 else 0}

def capacity_history_events(scenes=None, dfrom=None, dto=None, city=None):
    """历史事件明细(真实,随 场景/时段 筛选):按事件(plan_name+起止时间)聚合削峰正值——
    每行:调度日期、时段(起止 HH:MM)、场景、覆盖地市数、参与户数、响应电力(万千瓦)、响应电量(万千瓦时)。
    时间倒序,最多 2000 行(真实事件总量很小)。"""
    cond = _hist_where(scenes, dfrom, dto, city, default_window=True)
    # 用字符串拼接 cond(而非 % 格式化),避免 SQL 内 formatDateTime 的 '%H:%M' 与 Python % 冲突。
    sql = ("SELECT toString(toDate(plan_start_time)) date, "
           "concat(substring(plan_start_time,12,5),' ~ ',substring(plan_end_time,12,5)) timerange, "
           "plan_name scene, uniqExact(user_no) users, uniqExact(city) cities, "
           "round(sum(umax)/10000,2) power_wan, round(sum(umax*dur_h)/10000,1) energy_wan "
           "FROM (SELECT plan_name, plan_start_time, plan_end_time, user_no, city, max(actual_load_kw) umax, "
           "(toUInt32(toDateTime(plan_end_time))-toUInt32(toDateTime(plan_start_time)))/3600.0 dur_h "
           "FROM zhejiang_vpp_data.dwd_adjustable_capacity FINAL WHERE " + cond + " "  # nosec B608 - cond 由 _esc/_esc_cn 构造
           "GROUP BY plan_name, plan_start_time, plan_end_time, user_no, city) "
           "GROUP BY plan_name, plan_start_time, plan_end_time "
           "ORDER BY plan_start_time DESC LIMIT 2000")
    try:
        rows = ch_rows(sql)
    except Exception:
        return {"events": []}
    out = [{"date": r.get("date"), "timeRange": r.get("timerange"), "scene": r.get("scene") or "其他",
            "cities": int(_num(r.get("cities", 0))), "userCount": int(_num(r.get("users", 0))),
            "capacityKw": r2(_num(r.get("power_wan", 0))), "energyWan": r2(_num(r.get("energy_wan", 0)))}
           for r in rows]
    return {"events": out}

def capacity_history(limit=6, city=None):
    """历史调节实绩(对齐 28210 历史事件口径,《可调能力业务需求说明》§4.3/§4.4):
    源 zhejiang_vpp_data.dwd_adjustable_capacity(本机 CH 跨库直查),只取削峰正值 actual_load_kw>0;
    内层按(plan_name,plan_start_time,user_no)取 max 去重数据侧重复行,外层按事件(plan_name+plan_start_time)聚合:
    userCount=去重参与户、capacityKw=Σ每户削峰max/1e4(万kW);plan_start_time 倒序取近 N 次。
    注:历史实绩无"完成率/达标状态"真实字段,故不返回(前端相应列已去除)。"""
    try:
        n = max(1, min(50, int(limit)))
    except Exception:
        n = 6
    cw = (" AND city='%s'" % _esc(_city_norm(city))) if city else ""
    sql = ("SELECT plan_start_time t, plan_name scene, uniqExact(user_no) users, round(sum(umax)/10000,2) wan "  # nosec B608 - city 经 _esc;n 为整数
           "FROM (SELECT plan_name, plan_start_time, user_no, max(actual_load_kw) umax "
           "FROM zhejiang_vpp_data.dwd_adjustable_capacity FINAL WHERE actual_load_kw>0%s "
           "GROUP BY plan_name, plan_start_time, user_no) "
           "GROUP BY plan_start_time, plan_name ORDER BY plan_start_time DESC LIMIT %d" % (cw, n))
    try:
        rows = ch_rows(sql)
    except Exception:
        return {"records": [], "unit": "万千瓦"}
    recs = [{"date": str(r.get("t") or "")[:10], "datetime": str(r.get("t") or ""),
             "scene": r.get("scene") or "其他",
             "userCount": int(_num(r.get("users", 0))),
             "capacityKw": r2(_num(r.get("wan", 0)))}
            for r in rows]
    return {"records": recs, "unit": "万千瓦"}

def capacity_industry(scenarios=None):
    """按行业(industry1，宽表实取 industry2)聚合可调电力/电量/用户数，供行业分布页。"""
    sel = scenarios or PLANS_ALL; agg = {}
    for u in load_pool():
        p, cap = _cap_assign(u, sel)
        if p is None or cap <= 0: continue
        k = u["industry1"] or "其他"
        agg.setdefault(k, {"userCount": 0, "capacityKw": 0.0, "energy": 0.0})
        agg[k]["userCount"] += 1
        agg[k]["capacityKw"] += cap / 10000.0
        agg[k]["energy"] += cap / 10000.0 * _period_hours(u.get("suggest_period_" + plan_key(p), ""))
    rows = sorted([{"regionName": k, "userCount": v["userCount"], "capacityKw": r2(v["capacityKw"]),
                    "energyKwh": r2(v["energy"])}
                   for k, v in agg.items()], key=lambda x: -x["capacityKw"])
    return {"可调能力排行": rows}

def _basis(cov_pct, active_wan, untapped_wan):
    """判定该场景的实绩底盘是否够撑起"提升空间"这个说法。
    thin 的两种情形:① 有实绩的户数占比过低(<10%),"未激活"其实等于"没有这个场景的历史";
    ② 已激活容量太小,算出的倍数超过 4 倍(>300%)——那反映的是数据缺口,不是可实现的增量。"""
    if active_wan <= 0:
        return "thin"
    if cov_pct < 10.0:
        return "thin"
    if untapped_wan / active_wan * 100 > 300.0:
        return "thin"
    return "sufficient"


def capacity_potential(scenario="heat", city=None):
    """可调潜力挖掘:某场景下"有基础容量但零参与(n_场景=0)"的用户=未激活的可调潜力。
    走 SQL 直聚合(可扩展到百万级),不依赖内存池。"""
    sc = norm_scenario(scenario)
    if sc in ("base",):
        sc = "heat"
    cols = {d["name"] for d in ch_rows("DESCRIBE TABLE dws_adjustable_scenario_user")}
    if "n_%s_peak" % sc not in cols:
        return {"error": "场景无实绩列", "scenario": sc}
    city = _city_norm(city)
    wc = (" WHERE city='%s'" % _esc(city)) if city else ""  # nosec B608 - city 经 _city_norm 白名单
    s = sc
    agg = ch_rows(
        "SELECT countIf((cap_base_peak>0 AND n_%s_peak=0) OR (cap_base_dr>0 AND n_%s_dr=0)) nu, "  # 去重计数:每户一次
        "sumIf(cap_base_peak, cap_base_peak>0 AND n_%s_peak=0) cp, "
        "sumIf(cap_base_dr, cap_base_dr>0 AND n_%s_dr=0) cd, "
        "sumIf(cap_base_peak, n_%s_peak>0)+sumIf(cap_base_dr, n_%s_dr>0) ca, "
        "countIf(n_%s_peak>0 OR n_%s_dr>0) au, count() tu "   # au=该场景有实绩的户数;tu=范围内总户数
        "FROM dws_adjustable_scenario_user%s" % (s, s, s, s, s, s, s, s, wc))[0]
    untapped_wan = r2((_num(agg["cp"]) + _num(agg["cd"])) / 10000.0)
    active_wan = r2(_num(agg["ca"]) / 10000.0)
    # 按市潜力分布
    by_city = ch_rows(
        "SELECT city, round((sumIf(cap_base_peak, cap_base_peak>0 AND n_%s_peak=0)+sumIf(cap_base_dr, cap_base_dr>0 AND n_%s_dr=0))/10000,2) wan, "
        "countIf((cap_base_peak>0 AND n_%s_peak=0) OR (cap_base_dr>0 AND n_%s_dr=0)) users "
        "FROM dws_adjustable_scenario_user%s GROUP BY city HAVING wan>0 ORDER BY wan DESC" % (s, s, s, s, wc))
    # 潜力用户 top20(脱敏)
    top = ch_rows(
        "SELECT user_name, city, industry2 AS industry, "
        "round(greatest(if(n_%s_peak=0,cap_base_peak,0), if(n_%s_dr=0,cap_base_dr,0))/10000,2) potential_wan "
        "FROM dws_adjustable_scenario_user%s%s (n_%s_peak=0 AND cap_base_peak>0) OR (n_%s_dr=0 AND cap_base_dr>0) "
        "ORDER BY potential_wan DESC LIMIT 20" % (s, s, wc, (" AND" if wc else " WHERE"), s, s))
    # 实绩覆盖:该场景历史上真正参与过的户数占比。占比过低时,"未激活潜力"其实等同于"没有这个场景的历史",
    # uplift_pct 会放大到上千个百分点,不能当作可实现的提升空间展示 —— 用 basis 标出,交前端降级。
    _au = int(_num(agg.get("au"))); _tu = int(_num(agg.get("tu")))
    _cov = r2(_au * 100.0 / _tu) if _tu else 0
    return {"scenario": sc, "scenario_name": SCENE_NAME.get(sc, sc), "city": city,
            "untapped_potential_wan": untapped_wan, "active_wan": active_wan,
            "potential_users": int(_num(agg["nu"])),
            "active_users": _au, "scope_users": _tu, "coverage_pct": _cov,
            "basis": _basis(_cov, active_wan, untapped_wan),
            "uplift_pct": r2(untapped_wan / active_wan * 100) if active_wan > 0 else 0,
            "by_city": [{"city": r["city"], "potentialWan": _num(r["wan"]), "users": int(_num(r["users"]))} for r in by_city],
            # userName 给真名,由 _send() 的角色钩子按 admin/user/匿名 决定是否脱敏(与 user-detail 同策略)
            "top_users": [{"userName": r["user_name"], "maskName": _mask_name(r["user_name"]),
                           "city": r["city"], "industry": r.get("industry"),
                           "potentialWan": _num(r["potential_wan"])} for r in top]}

def capacity_overlap(province=None, city=None):
    city = _city_norm(city)
    seg = {"仅移峰填谷": 0, "仅需求响应": 0, "仅集中检修": 0, "移峰+需求": 0, "移峰+检修": 0, "需求+检修": 0, "三类全部": 0}
    total = 0
    for u in load_pool():
        if city and u["city"] != city: continue
        ps = set(u["plans"]); hp = PLAN_PEAK in ps; hd = PLAN_DR in ps; hm = PLAN_MAINT in ps
        if not (hp or hd or hm): continue
        total += 1
        if hp and hd and hm: seg["三类全部"] += 1
        elif hp and hd: seg["移峰+需求"] += 1
        elif hp and hm: seg["移峰+检修"] += 1
        elif hd and hm: seg["需求+检修"] += 1
        elif hp: seg["仅移峰填谷"] += 1
        elif hd: seg["仅需求响应"] += 1
        elif hm: seg["仅集中检修"] += 1
    labs = [("peak_only", "仅移峰填谷"), ("dr_only", "仅需求响应"), ("maint_only", "仅集中检修"),
            ("peak_dr", "移峰+需求"), ("peak_maint", "移峰+检修"), ("dr_maint", "需求+检修"), ("all", "三类全部")]
    return {"totalUsers": total, "segments": [{"key": k, "label": l, "count": seg[l]} for k, l in labs]}

def _attach_participation(recs):
    """给用户明细行补真实「历史参与次数 / 最近参与日期 / 可调下限」(仅对当前页用户批量取,低开销):
    源 zhejiang_vpp_data.dwd_adjustable_capacity(削峰正值 actual_load_kw>0),按户聚合——
    eventCount=去重事件数(uniqExact(plan_start_time))、lastDate=max(data_date)、
    lowerKw=历史最小实际可调出力 min(actual_load_kw)/1e4(万kW)。无参与记录的户→0/None/None。"""
    if not recs:
        return
    ids = [r.get("userNo") for r in recs if r.get("userNo")]
    if not ids:
        return
    inlist = ",".join("'%s'" % _esc(x) for x in ids)
    try:
        rows = ch_rows("SELECT user_no, uniqExact(plan_start_time) ev, toString(max(data_date)) lastd, "  # nosec B608 - 户号经 _esc 白名单
                       "min(actual_load_kw) lo FROM zhejiang_vpp_data.dwd_adjustable_capacity FINAL "
                       "WHERE actual_load_kw>0 AND user_no IN (%s) GROUP BY user_no" % inlist)
    except Exception:
        rows = []
    m = {r.get("user_no"): r for r in rows}
    for r in recs:
        a = m.get(r.get("userNo"))
        r["eventCount"] = int(_num(a["ev"])) if a else 0
        r["lastDate"] = (a.get("lastd") or None) if a else None
        r["lowerKw"] = r2(_num(a["lo"]) / 10000.0) if a else None

def capacity_userdetail(scenarios=None, city=None, page=1, size=20, name=None):
    try: page = max(1, int(page))
    except Exception: page = 1
    try: size = min(500, max(1, int(size)))   # 夹取防负 OFFSET/超大切片
    except Exception: size = 20
    sel = scenarios or PLANS_ALL; city = _city_norm(city); recs = []
    kw = (name or "").strip().lower()
    for u in load_pool():
        if city and u["city"] != city: continue
        if kw and kw not in (u["user_name"] or "").lower() and kw not in (u["user_no"] or "").lower(): continue
        p, cap = _cap_assign(u, sel)
        if p is None or cap <= 0: continue
        recs.append({"userName": u["user_name"], "maskName": _mask_name(u["user_name"]),  # maskName:隐字号保留地区/行业/组织,供列表脱敏展示
                     "userNo": u["user_no"], "region": u["city"],
                     "industry": u["industry1"], "historyPlans": u["plans"], "assignedPlan": p,
                     "capacityKw": r2(cap / 10000.0), "eventCount": 0})
    recs.sort(key=lambda x: -x["capacityKw"])
    total = len(recs); s = (int(page) - 1) * int(size)
    page_recs = recs[s:s + int(size)]
    _attach_participation(page_recs)   # 历史参与次数/最近参与日期/可调下限(真实)
    return {"total": total, "size": int(size), "page": int(page), "records": page_recs}

def capacity_user_events(user_no, limit=20):
    """单用户·历史参与事件(真实):源 zhejiang_vpp_data.dwd_adjustable_capacity(实际削峰 actual_load_kw>0),
    按 事件(日期×方案×起止时段) 聚合取最近 limit 条;每条 date/scene(plan_name)/period(起-止 HH:MM)/
    capWan(该事件最大实际可调出力,万千瓦)。源数据无计划值/响应率/达标状态,故这些列不返回。"""
    un = _esc(user_no)
    if not un:
        return {"events": [], "total": 0}
    try:
        lim = max(1, min(100, int(limit)))
    except Exception:
        lim = 20
    try:
        rows = ch_rows(
            "SELECT toString(data_date) d, plan_name pn, plan_start_time st, plan_end_time et, "  # nosec B608 - un 经 _esc,lim 整数
            "round(max(actual_load_kw)/10000,2) cap FROM zhejiang_vpp_data.dwd_adjustable_capacity FINAL "
            "WHERE user_no='%s' AND actual_load_kw>0 "
            "GROUP BY data_date, plan_name, plan_start_time, plan_end_time "
            "ORDER BY plan_start_time DESC LIMIT %d" % (un, lim))
    except Exception:
        rows = []
    def _hm(s):
        s = str(s or ""); return s[11:16] if len(s) >= 16 else ""
    events = [{"date": r.get("d"), "scene": r.get("pn"),
               "period": (_hm(r.get("st")) + "—" + _hm(r.get("et"))) if r.get("st") else "",
               "capWan": r2(_num(r.get("cap")))} for r in rows]
    return {"events": events, "total": len(events)}



_MASK_REGION = ("浙江", "杭州", "宁波", "温州", "嘉兴", "湖州", "绍兴", "金华", "衢州", "舟山", "台州", "丽水")
_MASK_ORG_RE = re.compile(r'(集团股份有限公司|股份有限公司|集团有限公司|有限责任公司|有限合伙|有限公司|集团公司|集团|公司|厂|中心|电厂|供电所)$')
def _mask_name(s):
    """企业名称脱敏。实现已迁至 vpp_mask(数仓底稿优先 + 行政区划归并),
    此处保留同名薄封装,使既有调用点(maskName 字段、大屏 top_users 等)自动改用新口径。"""
    return vpp_mask.mask_name(s)


def _mask_name_legacy(s):
    """原实现,仅留档备查——已知在真实名称上大面积失效,不再调用。
    例:浙江舜宇光学有限公司→浙江**光学有限公司;兴惠化纤集团有限公司→**化纤集团有限公司。"""
    s = (s or "").strip()
    if len(s) <= 3: return ("*" * len(s)) if s else s
    region = ""
    for r in _MASK_REGION:
        if s.startswith(r):
            region = s[:len(r) + 1] if s[len(r):len(r) + 1] in ("省", "市") else r
            break
    o = _MASK_ORG_RE.search(s); org = o.group(1) if o else ""
    body = s[len(region):len(s) - len(org)]            # 字号 + 行业
    if not body:
        return (region or "**") + org
    if region == "":
        masked = ("*" * len(body)) if len(body) <= 2 else ("**" + body[2:])   # 无地区:首段即字号,隐去
    else:
        masked = body if len(body) <= 2 else ("**" + body[2:])                # 有地区+短body=纯行业保留;否则隐字号留行业
    return region + masked + org

def _mask_userno(s):
    s = s or ""
    return (s[:2] + "****" + s[-2:]) if len(s) > 6 else "****"

def mask_userdetail(resp):
    """未登录(投屏小样本)时对企业名脱敏;深拷贝记录,绝不污染快照缓存。
    注:用户编号(userNo/户号)不再隐去,按需对外展示完整户号。"""
    out = dict(resp)
    out["records"] = [dict(r, userName=_mask_name(r.get("userName")), masked=True)
                      for r in resp.get("records", [])]
    return out


# ---------------- 负荷预测（FR-3，由 ads_* 实时取数） ----------------
_ADS = {"province": "ads_province_15min", "city": "ads_province_city_15min", "county": "ads_province_city_county_15min"}

_SAFE_RE = re.compile(r'[^0-9A-Za-z_一-鿿·\-]')   # 仅留中英文/数字/_·-，防 SQL 注入
def _esc(s): return _SAFE_RE.sub('', str(s))[:40]
# 行业/含中文标点的字面量:仅剔除会破坏 SQL 字符串/多语句的字符(引号/反斜杠/分号/控制符),保留「、，()」等中文标点。与 C/S esc_lit 同义。
def _esc_cn(s): return ''.join(c for c in str(s) if c not in "'\\;" and ord(c) >= 32)[:60]
_UNO_RE = re.compile(r'^[0-9A-Za-z_]{1,40}$')              # 户号白名单

def _fc_where(city, county):
    c = []
    if city: c.append("city='%s'" % _esc(city))
    if county: c.append("county LIKE '%%%s%%'" % _esc(algo_curves._county_stem(county)))  # county 列为供电单位名(如"余杭区供电公司")，前端传行政区名去后缀取核心做模糊匹配
    return c

# ===== [restored 20260626] 昨晚预测改动:县区排行 + 误差热力(及依赖)=====
_DATA_ANCHOR = {"ts": 0.0, "val": None}


def _data_anchor_is_today():
    """数仓末端日期是否就是今天(缓存 5 分钟)。
    库内含未来日期时为 False —— 此时若仍按当前时刻截断,会把该日 96 点砍成开头几点,
    令 KPI(最高负荷/最大峰谷差)与同页全天曲线自相矛盾。"""
    import datetime
    now = time.time()
    if _DATA_ANCHOR["val"] is not None and now - _DATA_ANCHOR["ts"] < 300:
        return _DATA_ANCHOR["val"]
    v = False
    try:
        r = ch_rows("SELECT toString(max(data_date)) d FROM ads_province_15min")
        v = bool(r and r[0].get("d") == datetime.date.today().isoformat())
    except Exception:
        v = False
    _DATA_ANCHOR["ts"] = now
    _DATA_ANCHOR["val"] = v
    return v


def _now_tp():
    """当前本地时刻对应的 15min 档位(0..95);用于把实时类 KPI 按当前时间截断,未来点不可见。
    截断只在【数仓末端日期=今天】时成立;否则返回 95(取全天),见 _data_anchor_is_today。"""
    if not _data_anchor_is_today():
        return 95
    lt = time.localtime()
    return min(95, lt.tm_hour * 4 + lt.tm_min // 15)

_COUNTY_BAD = ("本级", "市辖区", "市区服务", "高压", "配售电", "直属", "直供", "趸售", "全社会", "总计")
def _county_display(name, city=""):
    """供电单位名 → 规范区县名:剔除聚合/特殊项,去前导市名(服务区型)与"供电公司/服务区"等后缀,无区县市后缀补"区"。"""
    n = (name or "").strip()
    if not n: return None
    for b in _COUNTY_BAD:
        if b in n: return None
    import re as _re
    cs = (city or "").strip()
    if cs and len(n) > len(cs) and n.startswith(cs):   # "宁波北仑服务区" → 去"宁波"
        n = n[len(cs):]
    n = _re.sub(r'(供电分公司|供电有限责任公司|供电有限公司|供电公司|供电服务区|供电局|供电所|服务区|分公司|公司)$', '', n)
    if not n: return None
    if not n.endswith(("区", "县", "市")): n = n + "区"
    return n

def forecast_county_rank(city):
    """地市详情·区县负荷排行(真实):该市各区县当前时刻负荷(time_point<=now)+ 当日峰值,降序。"""
    cc = _esc(_city_norm(city))
    if not cc: return {"city": city, "ranking": []}
    cut = _now_tp()
    sql = ("SELECT county, argMax(current_load, time_point) v, max(today_max_load) mx "  # nosec B608 - cc 经 _esc,cut 整数
           "FROM ads_province_city_county_15min "
           "WHERE data_date=(SELECT max(data_date) FROM ads_province_city_county_15min WHERE city='%s') "
           "AND city='%s' AND time_point<=%d AND current_load>0 GROUP BY county ORDER BY v DESC"
           % (cc, cc, cut))
    rows = ch_rows(sql)
    out = []
    for x in rows:
        disp = _county_display(x["county"], cc)
        if not disp: continue
        out.append({"name": disp, "power": r2(_num(x["v"]) / 10000.0), "maxPower": r2(_num(x["mx"]) / 10000.0)})
    return {"city": city, "ranking": out}

def forecast_error_heatmap():
    """地市负荷预测误差热力(96点×11市):实测(ads_province_city_15min.current_load)与
    预测(dwd_user_load_predicted_15min 按城市聚合 sum(load_kw))逐 15min 档位求绝对偏差,单位万千瓦。
    预测表与实测表 max(data_date) 可能不同(预测仅到训练截止日),故取两表共同覆盖的最近一天对齐求误差。"""
    # 两表共同的最近一天:min(各自 max(data_date))
    d = ch_rows("SELECT least((SELECT max(data_date) FROM ads_province_city_15min),"
                "(SELECT max(data_date) FROM dwd_user_load_predicted_15min)) d")
    day = d[0]["d"] if d else None
    if not day:
        return {"date": None, "cities": [], "slots": [], "data": [], "max": 0}
    sql = ("SELECT a.city city, a.time_point tp, abs(a.cl - p.pl) err FROM "  # nosec B608 - day 来自 max(Date),无用户输入
           "(SELECT city, time_point, current_load cl FROM ads_province_city_15min WHERE data_date='%s') a "
           "INNER JOIN (SELECT city, time_point, sum(load_kw) pl FROM dwd_user_load_predicted_15min "
           "WHERE data_date='%s' GROUP BY city, time_point) p "
           "ON a.city=p.city AND a.time_point=p.time_point" % (day, day))
    rows = ch_rows(sql)
    # 城市顺序对齐前端固定 11 市;时间槽 0..95
    cities = ["杭州", "宁波", "温州", "台州", "金华", "嘉兴", "绍兴", "湖州", "衢州", "丽水", "舟山"]
    cidx = {c: i for i, c in enumerate(cities)}
    slots = ["%02d:%02d" % (i // 4, (i % 4) * 15) for i in range(96)]
    data, mx = [], 0.0
    for x in rows:
        ci = cidx.get(x["city"])
        if ci is None:
            continue
        err = r2(_num(x["err"]) / 10000.0)   # 万千瓦
        if err > mx:
            mx = err
        data.append([int(_num(x["tp"])), ci, err])
    return {"date": str(day), "cities": cities, "slots": slots, "data": data, "max": mx}


def _period_wape(t, c, period, cut):
    """省级/地市 预测误差 WAPE(%)·持平基线:今值 vs 昨日同档(prev_day_current_load),
    sum(|今-昨|)/sum(今)*100。today=当日截断至 cut;week=近7日;month=近30日。
    (运行库无负荷预测表,沿用与行业明细 WAPE 同口径的日前持平基线。)无列/异常→None。"""
    wf = (" AND " + " AND ".join(c)) if c else ""
    sub = (" WHERE " + " AND ".join(c)) if c else ""
    if period == "week":
        span = " AND data_date>(SELECT max(data_date) FROM %s%s)-7" % (t, sub)
    elif period == "month":
        span = " AND data_date>(SELECT max(data_date) FROM %s%s)-30" % (t, sub)
    else:
        span = " AND data_date=(SELECT max(data_date) FROM %s%s) AND time_point<=%d" % (t, sub, cut)
    try:
        r = ch_rows("SELECT round(sum(abs(toFloat64(current_load)-toFloat64(prev_day_current_load)))/"  # nosec B608 - t 白名单,c 经 _esc,cut 整数
                    "nullIf(sum(toFloat64(current_load)),0)*100,2) wape FROM %s WHERE current_load>0%s%s"
                    % (t, wf, span))
        if r and r[0].get("wape") is not None:
            return r2(_num(r[0]["wape"]))
    except Exception:
        pass
    return None

def _forecast_core_period(t, c, level, city, county, period):
    """本周/本月 KPI:最近 N 天(week=7 / month=30)聚合,仅供卡片按周/月切换(曲线仍用当日)。
    日均=avg(实时负荷)、最高=区间峰值(含出现日期时刻)、峰谷差=区间(max-min)、
    当期用电量=Σ负荷×0.25h、环比=与上一同长周期用电量之比。"""
    N = 7 if period == "week" else 30
    wf = (" WHERE " + " AND ".join(c)) if c else ""
    extra = (" AND " + " AND ".join(c)) if c else ""
    sql = ("WITH (SELECT max(data_date) FROM %s%s) AS md "  # nosec B608 - t 白名单,city/county 经 _esc
           "SELECT round(avgIf(current_load, data_date > md - %d)/10000,2) AS avg_kw, "
           "round(maxIf(current_load, data_date > md - %d)/10000,2) AS max_kw, "
           "argMaxIf(concat(toString(data_date),' ',time_str), current_load, data_date > md - %d) AS max_when, "
           "round((maxIf(current_load, data_date > md - %d) - minIf(current_load, data_date > md - %d))/10000,2) AS gap_kw, "
           "round(sumIf(current_load, data_date > md - %d)*0.25/10000,2) AS e_cur, "
           "round(sumIf(current_load, data_date > md - 2*%d AND data_date <= md - %d)*0.25/10000,2) AS e_prev, "
           "round(argMax(history_peak_max_load, data_date)/10000,2) AS hp, "
           "argMax(real_user_count, data_date) AS ruc, argMax(user_count, data_date) AS uc "
           "FROM %s WHERE data_date > md - 2*%d%s AND current_load>0"
           % (t, wf, N, N, N, N, N, N, N, N, t, N, extra))
    rows = ch_rows(sql)
    if not rows or rows[0].get("max_kw") is None: return {"error": "无数据", "level": level, "period": period}
    r = rows[0]
    ecur, eprev = _num(r["e_cur"]), _num(r["e_prev"])
    mom = r2((ecur - eprev) / eprev * 100) if eprev else None
    return {"level": level, "city": city, "county": county, "period": period,
            "wapePct": _period_wape(t, c, period, _now_tp()),
            "实时负荷": {"kw": r2(_num(r["avg_kw"])), "yoy": None},          # 区间日均负荷
            "最高负荷": {"maxKw": r2(_num(r["max_kw"])), "maxTime": r.get("max_when", "")},
            "最大峰谷差": {"maxGapKw": r2(_num(r["gap_kw"]))},
            "峰值负荷": {"spikeKw": r2(_num(r["hp"]))},
            "近三年平均用电": {"elecValue": r2(ecur), "unit": "万千瓦时"},     # 当期累计用电量
            "用电趋势": {"mom": mom},
            "接入用户数": {"userCount": _access_users(city, county) or int(_num(r["ruc"]) or _num(r["uc"]))}}

def _access_users(city=None, county=None):
    """接入用户数 = 平台档案(ods_user_profile_data)按地区真实计数(省=全量,可市/县下钻)。
    修正前误用 ADS 曲线表的 real_user_count(仅"有负荷数据"的子集),口径偏小。"""
    conds = _fc_where(city, county)
    where = (" WHERE " + " AND ".join(conds)) if conds else ""
    try:
        rows = ch_rows("SELECT count() AS n FROM ods_user_profile_data" + where)  # nosec B608 - 复用 _fc_where 白名单过滤
        return int(_num(rows[0]["n"])) if rows and rows[0].get("n") is not None else 0
    except Exception:
        return 0


def forecast_core(level="province", city=None, county=None, period="day"):
    t = _ADS.get(level, _ADS["province"]); c = _fc_where(city, county)
    if period in ("week", "month"):
        return _forecast_core_period(t, c, level, city, county, period)
    cut = _now_tp()
    extra = (" AND " + " AND ".join(c)) if c else ""
    # 实时负荷/最高负荷/最大峰谷差 按当前时刻截断(time_point<=cut),未来数据不纳入:
    # 截断窗口内最新有数据点为“实时”,其余日级字段同取该点;最高/峰谷差在窗口内重算(曲线仍给全天)。
    sql = ("SELECT argMax(current_load, time_point) AS cur_load, "  # nosec B608 - t 来自固定白名单 _ADS,city/county 经 _esc 白名单过滤
           "argMax(time_str, time_point) AS cur_time, "
           "max(current_load) AS max_load, argMax(time_str, current_load) AS max_time, "
           "max(current_load) - min(current_load) AS gap_load, "
           "argMax(history_peak_max_load, time_point) AS history_peak_max_load, "
           "argMax(last_3month_avg_daily_power, time_point) AS last_3month_avg_daily_power, "
           "argMax(real_user_count, time_point) AS real_user_count, "
           "argMax(user_count, time_point) AS user_count, "
           "argMax(day_on_day_ratio, time_point) AS day_on_day_ratio, "
           "argMax(mom_ratio, time_point) AS mom_ratio "
           "FROM %s WHERE data_date=(SELECT max(data_date) FROM %s%s)%s "
           "AND time_point<=%d AND current_load>0"
           % (t, t, (" WHERE " + " AND ".join(c)) if c else "", extra, cut))
    rows = ch_rows(sql)
    if not rows or rows[0].get("cur_load") is None: return {"error": "无数据", "level": level}
    r = rows[0]
    def w(x): return r2(_num(x) / 10000.0)
    return {"level": level, "city": city, "county": county,
            "wapePct": _period_wape(t, c, "day", cut),
            "实时负荷": {"kw": w(r["cur_load"]), "yoy": r2(_num(r["day_on_day_ratio"]))},
            "最高负荷": {"maxKw": w(r["max_load"]), "maxTime": r.get("max_time", "")},
            "最大峰谷差": {"maxGapKw": w(r["gap_load"])},
            "峰值负荷": {"spikeKw": w(r["history_peak_max_load"])},
            "近三年平均用电": {"elecValue": w(r["last_3month_avg_daily_power"]), "unit": "万千瓦时"},
            "用电趋势": {"mom": r2(_num(r["mom_ratio"]))},
            "接入用户数": {"userCount": _access_users(city, county) or int(_num(r["real_user_count"]) or _num(r["user_count"]))}}

def forecast_city_rank(metric="max"):
    # max=各市当日峰值(today_max_load);realtime=各市当前时刻负荷(time_point<=now 的最新有数据点),
    # 与「实时负荷按当前时间截断」口径一致,避免实时与最大取成同一条(日峰)。
    if metric == "max":
        sel = "max(today_max_load) v"; tail = ""
    elif metric == "consumption":
        sel = "sum(current_load)*0.25 v"; tail = " AND current_load>0"   # 当日累计用电量(kWh),供地市对比
    else:
        sel = "argMax(current_load, time_point) v"; tail = " AND time_point<=%d AND current_load>0" % _now_tp()
    sql = ("SELECT city, %s FROM ads_province_city_15min "  # nosec B608 - sel/tail 由固定字面量+_now_tp 整数构造
           "WHERE data_date=(SELECT max(data_date) FROM ads_province_city_15min)%s "
           "GROUP BY city ORDER BY v DESC LIMIT 11" % (sel, tail))   # 对齐 28210 DashCityRankMapper(11)
    rows = ch_rows(sql)
    return {"metric": metric, "ranking": [{"name": x["city"], "value": r2(_num(x["v"]) / 10000.0)} for x in rows]}

def forecast_curve(level="province", city=None, county=None):
    t = _ADS.get(level, _ADS["province"]); c = _fc_where(city, county)
    wf = (" AND " + " AND ".join(c)) if c else ""
    sql = ("SELECT time_point, time_str, current_load FROM %s "  # nosec B608 - t 来自 _ADS 白名单,city/county 经 _esc
           "WHERE data_date=(SELECT max(data_date) FROM %s%s)%s ORDER BY time_point"
           % (t, t, (" WHERE " + " AND ".join(c)) if c else "", wf))
    rows = ch_rows(sql)
    times = [x.get("time_str", "") for x in rows]
    actual = [r2(_num(x["current_load"]) / 10000.0) for x in rows]
    return {"level": level, "times": times, "actual": actual, "points": len(rows)}

def forecast_industry_capacity(city=None, county=None):
    """对齐 28210 ForecastDashboard /api/forecast/industry(DashCapacityMapper.selectByIndustry):
    读 dwd_adjustable_capacity,per-user argMax(update_time) 去重,round(sum(actual_load_kw)/10000,2)
    按 industry1 分组降序 TOP8,userCount=去重户数。city/county 为空=省级全量(与 28210 一致)。"""
    cc = []
    if city: cc.append("city='%s'" % _esc(city))
    if county: cc.append("standard_county='%s'" % _esc(county))   # 该表用标准县名 standard_county
    where = (" WHERE " + " AND ".join(cc)) if cc else ""
    sql = ("SELECT industry1 AS industry, round(sum(cap)/10000,2) AS wan, count() AS users FROM ("  # nosec B608 - city/county 经 _esc 白名单过滤
           "SELECT user_no, argMax(industry1,update_time) industry1, argMax(actual_load_kw,update_time) cap "
           "FROM zhejiang_vpp_data.dwd_adjustable_capacity%s GROUP BY user_no) "  # nosec B608 - 跨库直查本机 CH,与同表其余查询一致补 zhejiang_vpp_data. 前缀
           "GROUP BY industry1 ORDER BY wan DESC LIMIT 8" % where)
    try:
        rows = ch_rows(sql)
    except Exception:
        return []   # 跨库直查 zhejiang_vpp_data.dwd_adjustable_capacity(本机 CH);异常时降级为空
    return [{"industry": x["industry"], "capacityWan": _num(x["wan"]), "userCount": int(_num(x.get("users", 0)))}
            for x in rows if x["industry"]]

def forecast_industry(level="city", city=None, county=None):
    t = {"province": "ads_industry_province_15min", "city": "ads_industry_province_city_15min",
         "county": "ads_industry_province_city_county_15min"}.get(level, "ads_industry_province_city_15min")
    c = _fc_where(city, county)
    wf = (" AND " + " AND ".join(c)) if c else ""
    cut = _now_tp()
    # 行业负荷按当前时刻截断:每行业取 time_point<=cut 的最新有数据点负荷(与卡片/曲线同口径),不再用全天峰值
    # 同比(yoy)直读该点 day_on_day_ratio(与省级卡片 forecast_core「实时负荷.yoy」同列同口径)
    # 预测误差 WAPE(%):运行库未建行业预测表(zhejiang_vpp_data 无 *_predicted_*,且 vpp_data 行业口径为
    #   粗门类、与本库细分行业名不可对齐),故以「日前持平基线」(prev_day_current_load=昨日同档负荷)为预测,
    #   WAPE = sum(|今值-昨值|)/sum(今值)*100,逐行业、同当前时刻截断,真值列直算、同库同口径、随数据滚动。
    sql = ("SELECT industry, argMax(current_load, time_point) v, max(user_count) u, sum(current_load)*0.25 cons, "  # nosec B608 - t 来自固定白名单,city/county 经 _esc
           "argMax(day_on_day_ratio, time_point) yoy, "
           "round(sum(abs(toFloat64(current_load)-toFloat64(prev_day_current_load)))/"
           "nullIf(sum(toFloat64(current_load)),0)*100,2) wape FROM %s "
           "WHERE data_date=(SELECT max(data_date) FROM %s%s)%s AND time_point<=%d AND current_load>0 "
           "GROUP BY industry ORDER BY v DESC LIMIT 20"
           % (t, t, (" WHERE " + " AND ".join(c)) if c else "", wf, cut))
    rows = ch_rows(sql)
    industries = [{"industry": x["industry"], "loadKw": r2(_num(x["v"]) / 10000.0),
                   "userCount": int(_num(x.get("u", 0))),
                   "dailyElecKwh": r2(_num(x.get("cons", 0)) / 10000.0),
                   "yoy": (r2(_num(x["yoy"])) if x.get("yoy") is not None else None),
                   "wape": (r2(_num(x["wape"])) if x.get("wape") is not None else None)}
                  for x in rows if x["industry"]]
    # 两者并存:原「行业最高负荷」+ 28210 同口径「行业可调能力」(adjustableCapacity)
    return {"level": level, "industries": industries,
            "adjustableCapacity": forecast_industry_capacity(city, county)}


# ---------------- 用电数据·用户明细(staging 真实源:ods_load_data 96列宽表 + ods_user_profile_data 画像) ----------------
_LOAD_TBL = "ods_load_data"          # 每户每日 96 档负荷宽表(min0000..min2345, Decimal kW)
_PROF_TBL = "ods_user_profile_data"  # 用户画像(户名/行业/设备类型/城市)

def _clean_industry(s):
    """画像 industry 字段(如「（二） 制造业」「2.道路运输业」「⑵零售业」)去前导编号/标记 → 干净行业名。"""
    import re as _re
    s = (s or "").strip()
    s = _re.sub(r'^[（(][^）)]*[）)]\s*', '', s)                          # 去「（二）」「(三)」整段(含中文数字)
    s = _re.sub(r'^[0-9０-９⒈-⒛①-⑳⑴-⒇㈠-㈩]+[.．、]?\s*', '', s)      # 去「2.」「⑵」「1、」
    return s.strip() or "其他"

def _year_ago(d):
    """日期字符串 'YYYY-MM-DD' → 去年同日(用于同比基准);2/29 回退到 365 天前;无法解析→None。"""
    import datetime
    try:
        dt = datetime.date.fromisoformat(str(d))
    except Exception:
        return None
    try:
        return dt.replace(year=dt.year - 1).isoformat()
    except ValueError:
        return (dt - datetime.timedelta(days=365)).isoformat()

def electricity_userdata(city=None, county=None, industry=None, page=1, size=20, name=None,
                         sort="consumption", asc=False):
    """用户用电明细(对齐 28210 用电数据语义):取最新数据日、按当前时刻截断,
    实时负荷=当前档负荷(kW)、当日用电=0:00→当前档累计(kWh,Σ×0.25);行业/设备/城市来自画像表。
    分页+排序;行业筛选客户端做(派生行业需 Python 清洗,服务端只保证 total/记录口径一致)。"""
    try: page = max(1, int(page))
    except Exception: page = 1
    try: size = min(500, max(1, int(size)))   # 夹取防超大 LIMIT/负 OFFSET(内存放大 + CH 500)
    except Exception: size = 20
    drow = ch_rows("SELECT max(data_date) d FROM %s" % _LOAD_TBL)
    day = drow[0]["d"] if drow and drow[0].get("d") else None
    if not day:
        return {"total": 0, "page": int(page), "size": int(size), "records": [], "unit": {"load": "kW", "elec": "kWh"}}
    cut = _now_tp()
    rtcol = "min%02d%02d" % (cut // 4, (cut % 4) * 15)
    sumcols = "+".join("min%02d%02d" % (i // 4, (i % 4) * 15) for i in range(cut + 1))
    pc = []
    if city:   pc.append("p.pcity='%s'" % _esc(_city_norm(city)))
    if county: pc.append("p.pcounty LIKE '%%%s%%'" % _esc(county))
    if name:
        s = _esc(name); pc.append("(l.user_no LIKE '%%%s%%' OR p.uname LIKE '%%%s%%')" % (s, s))
    if industry:
        # 行业筛选:与展示口径一致——展示行业=_clean_industry(ind2|ind3|ind0)(Python or 取首个非空)。
        # 清洗仅去前导编号/括注,清洗后名为原始值子串,故对"首个非空"字段做 LIKE 即与展示行业等价。
        # coalesce 抹平 LEFT JOIN 的 NULL,使 ''/NULL 同视为空(对齐 Python or 语义)。
        iq = _esc_cn(industry)
        pc.append("((coalesce(p.ind2,'')!='' AND coalesce(p.ind2,'') LIKE '%%%s%%') "  # nosec B608 - iq 经 _esc_cn 去引号/分号
                  "OR (coalesce(p.ind2,'')='' AND coalesce(p.ind3,'')!='' AND coalesce(p.ind3,'') LIKE '%%%s%%') "
                  "OR (coalesce(p.ind2,'')='' AND coalesce(p.ind3,'')='' AND coalesce(p.ind0,'') LIKE '%%%s%%'))"
                  % (iq, iq, iq))
    where = (" WHERE " + " AND ".join(pc)) if pc else ""
    col = {"consumption": "cons", "power": "rt", "name": "uname"}.get(sort, "cons")
    order = "%s %s" % (col, "ASC" if asc else "DESC")
    # frm:FROM + 画像 JOIN(不含 WHERE);count 与行查询共用,行查询再追加去年同日 JOIN。
    frm = ("FROM (SELECT user_no, %s AS rt, (%s)*0.25 AS cons FROM %s WHERE data_date='%s') l "  # nosec B608 - 列名由整数档位构造,day 来自 max(Date),city/county/name 经 _esc
           "LEFT JOIN (SELECT user_no, argMax(user_name,update_time) uname, argMax(device_type,update_time) dev, "
           "argMax(industry0,update_time) ind0, argMax(industry2,update_time) ind2, argMax(industry3,update_time) ind3, "
           "argMax(city,update_time) pcity, argMax(county,update_time) pcounty FROM %s GROUP BY user_no) p "
           "ON l.user_no=p.user_no"
           % (rtcol, sumcols, _LOAD_TBL, day, _PROF_TBL))
    tot = ch_rows("SELECT count() c %s%s" % (frm, where))
    total = int(_num(tot[0]["c"])) if tot else 0
    off = (int(page) - 1) * int(size)
    # 当日用电同比(对齐 28210 用电同比口径:本期 vs 去年同期):去年同日、同 cut 累计用电。
    lday = _year_ago(day)
    ly = ((" LEFT JOIN (SELECT user_no, (%s)*0.25 AS cons_ly FROM %s WHERE data_date='%s') ly "  # nosec B608 - 列名整数构造,lday 由 max(Date) 推算
           "ON l.user_no=ly.user_no" % (sumcols, _LOAD_TBL, lday)) if lday else "")
    sql = ("SELECT l.user_no un, p.uname uname, p.dev dev, p.ind0 ind0, p.ind2 ind2, p.ind3 ind3, p.pcity pcity, "  # nosec B608
           "l.rt rt, l.cons cons%s %s%s%s ORDER BY %s LIMIT %d OFFSET %d"
           % (", ly.cons_ly cons_ly" if lday else "", frm, ly, where, order, int(size), off))
    rows = ch_rows(sql)
    def _yoy(r):
        if not lday:
            return None
        base_ly = _num(r.get("cons_ly"))
        if base_ly <= 0:                      # 去年无数据/为 0 → 同比无意义,置空
            return None
        return r2((_num(r.get("cons")) - base_ly) / base_ly * 100.0)
    recs = [{"userNo": r["un"], "userName": r.get("uname") or "", "maskName": _mask_name(r.get("uname") or ""),  # 前端用 maskName 显示:隐字号留行业
             "region": r.get("pcity") or "",
             "industry": _clean_industry(r.get("ind2") or r.get("ind3") or r.get("ind0")),
             "deviceType": r.get("dev") or "",
             "realtimeLoadKw": r2(_num(r["rt"])), "dailyElecKwh": r2(_num(r["cons"])),
             "yoy": _yoy(r)}
            for r in rows]
    return {"total": total, "page": int(page), "size": int(size), "records": recs,
            "unit": {"load": "kW", "elec": "kWh"}, "dataDate": str(day), "timePoint": cut}


# ----- 用户负荷详情页(forecast-user)真实数据:ods_load_data + ods_user_profile_data + dws_user_feature_radar -----
def _load_col(i): return "min%02d%02d" % (i // 4, (i % 4) * 15)
_LOAD_ALL_COLS = [_load_col(i) for i in range(96)]
_LOAD_ARR = "[" + ",".join(_LOAD_ALL_COLS) + "]"
_LOAD_SUMALL = "(" + "+".join(_LOAD_ALL_COLS) + ")"

def _user_prof_row(un):
    r = ch_rows("SELECT argMax(user_name,update_time) uname, argMax(device_type,update_time) dev, "  # nosec B608 - un 经 _esc
                "argMax(industry0,update_time) ind0, argMax(industry2,update_time) ind2, "
                "argMax(industry3,update_time) ind3, argMax(industry4,update_time) ind4, "
                "argMax(city,update_time) city, argMax(county,update_time) county "
                "FROM %s WHERE user_no='%s'" % (_PROF_TBL, un))
    return r[0] if r else {}

import time as _t
import threading as _th
_UINFO_CACHE = {}
_UWAPE_CACHE = {}
def electricity_user_info(user_no):
    """单用户身份 + 当日/本周/本月指标(真实)。负荷类万千瓦、电量类万千瓦时;无昨日/预测→yoy/wape 置空。"""
    if not _UNO_RE.match(str(user_no or "")):
        return {"error": "非法户号", "userNo": str(user_no)[:40]}
    un = _esc(user_no)
    _ck = str(user_no)
    _cc = _UINFO_CACHE.get(_ck)
    if _cc and (_t.time() - _cc[0]) < 60:
        _m2 = _cc[1].get("metrics")
        if _m2 and _ck in _UWAPE_CACHE:
            _m2["wape"] = _UWAPE_CACHE[_ck]
        return _cc[1]
    p = _user_prof_row(un)
    city = p.get("city") or ""
    info = {"userNo": user_no, "maskName": _mask_name(p.get("uname") or ""),
            "industry": _clean_industry(p.get("ind2") or p.get("ind3") or p.get("ind0")),
            "industry3": _clean_industry(p.get("ind3") or p.get("ind4")),
            "city": city, "county": (_county_display(p.get("county") or "", city) or (p.get("county") or "")),
            "deviceType": p.get("dev") or "", "metrics": {}}
    drow = ch_rows("SELECT max(data_date) d FROM %s WHERE user_no='%s'" % (_LOAD_TBL, un))  # nosec B608
    day = drow[0]["d"] if drow and drow[0].get("d") else None
    if not day:
        _UINFO_CACHE[_ck] = (_t.time(), info)
        return info
    cut = _now_tp()
    sumto = "(" + "+".join(_LOAD_ALL_COLS[:cut + 1]) + ")"
    m = ch_rows("SELECT argMax(%s, data_date) cur, arrayMax(argMax(%s, data_date)) pk, arrayMin(argMax(%s, data_date)) mn, "  # nosec B608 - 列名整数构造,un/day受控;合并当日/周/月为单查询(3→1)
                "indexOf(argMax(%s, data_date), arrayMax(argMax(%s, data_date))) pkidx, "
                "sumIf(%s, data_date > toDate('%s') - 7)*0.25 wk, sum(%s)*0.25 mo "
                "FROM %s WHERE user_no='%s' AND data_date > toDate('%s') - 30"
                % (_LOAD_ALL_COLS[cut], _LOAD_ARR, _LOAD_ARR, _LOAD_ARR, _LOAD_ARR, _LOAD_SUMALL, day, _LOAD_SUMALL, _LOAD_TBL, un, day))
    if m:
        r = m[0]
        if _ck not in _UWAPE_CACHE:
            def _warm(u=un, k=_ck):
                try:
                    _UWAPE_CACHE[k] = (electricity_user_accuracy(u) or {}).get("wape")
                except Exception:
                    _UWAPE_CACHE[k] = None
            _th.Thread(target=_warm, daemon=True).start()
        pk = _num(r["pk"]); mn = _num(r["mn"]); idx = int(_num(r.get("pkidx", 0)))
        slot = max(0, idx - 1)
        info["metrics"] = {
            "currentKw": r2(_num(r["cur"]) / 10000.0), "peakKw": r2(pk / 10000.0),
            "peakTime": "%02d:%02d" % (slot // 4, (slot % 4) * 15), "gapKw": r2((pk - mn) / 10000.0),
            "weekElecKwh": r2(_num(r["wk"]) / 10000.0),
            "monthElecKwh": r2(_num(r["mo"]) / 10000.0),
            # WAPE 取该户真实预测精度(electricity_user_accuracy:跨库 vpp_data 实测×预测),无配对→None(前端 —)
            "yoy": None, "wape": _UWAPE_CACHE.get(_ck)}
    _UINFO_CACHE[_ck] = (_t.time(), info)
    return info

def _norm_cdf(z):
    """标准正态分布 CDF Φ(z)=0.5(1+erf(z/√2));用于把 z 分映射到 0-1。"""
    import math
    return 0.5 * (1.0 + math.erf(z / 1.4142135623730951))

# 峰段 15min 档位:10:00-12:00(40-47)与 14:00-17:00(56-67);谷段取 00:00-06:00(0-23)。
_ACC_PEAK_TP = "(40,41,42,43,44,45,46,47,56,57,58,59,60,61,62,63,64,65,66,67)"

def electricity_user_accuracy(un):
    """用户级·预测精度统计(近 7 个有预测日的回测)。
    本地 ClickHouse 同时托管 vpp_data,内有逐 15min 预测/实测:
      预测 zhejiang_vpp_data.dwd_user_load_predicted_15min、实测 zhejiang_vpp_data.dwd_user_load_15min
    按 (user_no,data_date,time_point) 内联配对,取该户最近 7 个预测日,产出 6 项指标:
      mae(平均绝对误差,万千瓦)、wape(加权绝对百分比误差 %)、maxDev(最大相对偏差 %)、
      hitRate(相对误差≤10% 点占比 %)、peakDev(峰段加权偏差率 %)、valleyDev(谷段加权偏差率 %)。
    un 已经 _esc;无预测/实测可配对→各项 None(前端显示 —)。"""
    blank = {"mae": None, "wape": None, "maxDev": None, "hitRate": None, "peakDev": None, "valleyDev": None}
    try:
        sql = (
            "WITH last7 AS (SELECT DISTINCT data_date FROM zhejiang_vpp_data.dwd_user_load_predicted_15min "  # nosec B608 - un 经 _esc;档位集为字面整数
            "WHERE user_no='%s' ORDER BY data_date DESC LIMIT 7) "
            "SELECT count() n, "
            "avg(abs(p.load_kw-a.load_kw))/10000 mae, "
            "sum(abs(p.load_kw-a.load_kw))/nullIf(sum(a.load_kw),0)*100 wape, "
            "max(if(a.load_kw>0,abs(p.load_kw-a.load_kw)/a.load_kw,0))*100 maxdev, "
            "countIf(a.load_kw>0 AND abs(p.load_kw-a.load_kw)/a.load_kw<=0.1)/nullIf(countIf(a.load_kw>0),0)*100 hit, "
            "sumIf(abs(p.load_kw-a.load_kw),p.time_point IN %s)/nullIf(sumIf(a.load_kw,p.time_point IN %s),0)*100 peakdev, "
            "sumIf(abs(p.load_kw-a.load_kw),p.time_point<=23)/nullIf(sumIf(a.load_kw,p.time_point<=23),0)*100 valleydev "
            "FROM (SELECT data_date,time_point,load_kw FROM zhejiang_vpp_data.dwd_user_load_predicted_15min "
            "WHERE user_no='%s' AND data_date IN (SELECT data_date FROM last7)) p "
            "INNER JOIN (SELECT data_date,time_point,load_kw FROM zhejiang_vpp_data.dwd_user_load_15min "
            "WHERE user_no='%s' AND data_date IN (SELECT data_date FROM last7)) a "
            "USING (data_date,time_point)"
            % (un, _ACC_PEAK_TP, _ACC_PEAK_TP, un, un))
        rows = ch_rows(sql)
        if not rows or int(_num(rows[0].get("n", 0))) == 0:
            return blank
        r = rows[0]
        def _f(k, nd=2):
            v = r.get(k)
            return round(_num(v), nd) if v is not None else None
        return {"mae": _f("mae", 4), "wape": _f("wape"), "maxDev": _f("maxdev"),
                "hitRate": _f("hit"), "peakDev": _f("peakdev"), "valleyDev": _f("valleydev")}
    except Exception:
        return blank

def electricity_user_profile(user_no):
    """六维负荷画像雷达(真实,dws_user_feature_radar 最新一条),六维一律归一化到 0-1。
    对齐 28210 ads_user_feature_radar 口径:规模/峰值/峰段三个【量纲】维度,
    取「同数据日全体用户 lg10 值」的 z 分(z=(lg10−mean)/stddevPop)再过标准正态 CDF Φ(z)→0-1
    (即高斯秩/概率积分变换,与 ads 表实测逐户吻合);稳定性·日间·周期性三维 dws 已是 0-1,直传。
    预测精度无预测表→空(前端显示 —)。"""
    if not _UNO_RE.match(str(user_no or "")):
        return {"error": "非法户号", "userNo": str(user_no)[:40]}
    un = _esc(user_no)
    radar = {}
    try:
        rr = ch_rows("SELECT toString(data_date) dd, v1_daily_elec_kwh_lg10 v1, v2_daily_max_load_lg10 v2, "  # nosec B608 - un 经 _esc
                     "v3_peak_period_elec_kwh_lg10 v3, v4_daily_stability v4, v5_daily_stability v5, "
                     "v6_weekly_periodicity v6 FROM dws_user_feature_radar WHERE user_no='%s' "
                     "ORDER BY data_date DESC LIMIT 1" % un)
        if rr:
            x = rr[0]
            day = _esc(str(x.get("dd") or ""))
            # 同数据日全体用户 lg10 的均值/总体标准差,作为 z 分归一化基准(与 28210 ads 同口径)
            st = ch_rows("SELECT avg(v1_daily_elec_kwh_lg10) v1a, stddevPop(v1_daily_elec_kwh_lg10) v1s, "  # nosec B608 - day 仅日期字符,经 _esc
                         "avg(v2_daily_max_load_lg10) v2a, stddevPop(v2_daily_max_load_lg10) v2s, "
                         "avg(v3_peak_period_elec_kwh_lg10) v3a, stddevPop(v3_peak_period_elec_kwh_lg10) v3s "
                         "FROM dws_user_feature_radar WHERE data_date='%s'" % day)
            s = st[0] if st else {}
            def _z01(v, a, sd):
                sd = _num(sd)
                if sd <= 1e-9:
                    return 0.5
                return max(0.0, min(1.0, _norm_cdf((_num(v) - _num(a)) / sd)))
            radar = {"avgLoad":          round(_z01(x["v1"], s.get("v1a"), s.get("v1s")), 4),
                     "peakValue":        round(_z01(x["v2"], s.get("v2a"), s.get("v2s")), 4),
                     "peakConsumption":  round(_z01(x["v3"], s.get("v3a"), s.get("v3s")), 4),
                     "intraDayStability": round(max(0.0, min(1.0, _num(x["v4"]))), 4),
                     "dayStability":      round(max(0.0, min(1.0, _num(x["v5"]))), 4),
                     "weekPeriodicity":   round(max(0.0, min(1.0, _num(x["v6"]))), 4)}
    except Exception:
        radar = {}
    return {"userNo": user_no, "radar": radar,
            "accuracy": electricity_user_accuracy(un)}

def electricity_user_curve(user_no):
    """单用户当日 96 点真实负荷曲线(万千瓦);staging 无预测表→predicted 置空。"""
    if not _UNO_RE.match(str(user_no or "")):
        return {"error": "非法户号", "userNo": str(user_no)[:40]}
    un = _esc(user_no)
    p = _user_prof_row(un)
    drow = ch_rows("SELECT max(data_date) d FROM %s WHERE user_no='%s'" % (_LOAD_TBL, un))  # nosec B608
    day = drow[0]["d"] if drow and drow[0].get("d") else None
    times = ["%02d:%02d" % (i // 4, (i % 4) * 15) for i in range(96)]
    actual = []
    if day:
        rows = ch_rows("SELECT %s FROM %s WHERE user_no='%s' AND data_date='%s' LIMIT 1"  # nosec B608 - 列名整数构造,un/day 受控
                       % (",".join(_LOAD_ALL_COLS), _LOAD_TBL, un, day))
        if rows:
            r = rows[0]
            actual = [r2(_num(r.get(c, 0)) / 10000.0) for c in _LOAD_ALL_COLS]
    return {"userNo": user_no, "maskName": _mask_name(p.get("uname") or ""),
            "times": times, "actual": actual, "predicted": [], "unit": "万千瓦", "dataDate": str(day) if day else None}

def electricity_industry(city=None, county=None):
    """用电数据·用户明细的「行业」筛选下拉数据源。口径与 electricity_userdata 完全一致:
    取最新数据日有负荷的用户,关联画像表,每户行业=_clean_industry(industry2|industry3|industry0),
    按户数降序返回真实行业列表(下拉值即用户明细 records.industry,保证筛选可命中)。"""
    drow = ch_rows("SELECT max(data_date) d FROM %s" % _LOAD_TBL)
    day = drow[0]["d"] if drow and drow[0].get("d") else None
    if not day:
        return {"industries": []}
    pc = []
    if city:   pc.append("p.pcity='%s'" % _esc(_city_norm(city)))
    if county: pc.append("p.pcounty LIKE '%%%s%%'" % _esc(county))
    where = (" WHERE " + " AND ".join(pc)) if pc else ""
    sql = ("SELECT p.ind2 ind2, p.ind3 ind3, p.ind0 ind0, count() c "  # nosec B608 - day=max(Date),city/county 经 _esc
           "FROM (SELECT user_no FROM %s WHERE data_date='%s') l "
           "LEFT JOIN (SELECT user_no, argMax(industry0,update_time) ind0, argMax(industry2,update_time) ind2, "
           "argMax(industry3,update_time) ind3, argMax(city,update_time) pcity, argMax(county,update_time) pcounty "
           "FROM %s GROUP BY user_no) p ON l.user_no=p.user_no%s "
           "GROUP BY ind2, ind3, ind0" % (_LOAD_TBL, day, _PROF_TBL, where))
    rows = ch_rows(sql)
    agg = {}
    for r in rows:
        name = _clean_industry(r.get("ind2") or r.get("ind3") or r.get("ind0"))
        if not name:
            continue
        agg[name] = agg.get(name, 0) + int(_num(r.get("c", 0)))
    items = sorted(({"industry": k, "userCount": v} for k, v in agg.items()),
                   key=lambda x: (-x["userCount"], x["industry"]))
    return {"industries": items, "dataDate": str(day)}

def _wls_slope(pts):
    """按天数加权的最小二乘斜率(万kW/°C);pts=[(temp, load_wan, days), ...];点不足返回 None。"""
    pts = [(float(t), float(y), float(w)) for t, y, w in pts if w > 0]
    if len(pts) < 2:
        return None
    sw = sum(w for _, _, w in pts)
    if sw <= 0:
        return None
    mx = sum(t * w for t, _, w in pts) / sw
    my = sum(y * w for _, y, w in pts) / sw
    sxx = sum(w * (t - mx) ** 2 for t, _, w in pts)
    sxy = sum(w * (t - mx) * (y - my) for t, y, w in pts)
    if sxx <= 1e-9:
        return None
    return sxy / sxx

def load_characteristic(level="province", dim=None, bucket=2):
    """负荷外特性分析:负荷对外部温度的响应特性(温度-负荷特性曲线 + 温度敏感度)。
    口径:取真实历史(<2026)各日 省级峰值/均值负荷 × 当日全省均温,按温度分桶取均;
    再以平衡点(负荷最低温桶)切分制冷段/供暖段,加权最小二乘求敏感度(万kW/°C、%/°C)。
    level=province 给全省,并附"分行业温度敏感度排名";level=industry 给单行业曲线。"""
    try:
        bk = max(1, min(5, int(bucket)))
    except Exception:
        bk = 2
    ind = _esc_cn(dim) if (level == "industry" and dim) else None
    if level == "industry" and ind:
        lt = "ads_industry_province_15min"
        wf = " AND industry='%s'" % ind  # nosec B608 - ind 经 _esc 过滤
    else:
        level = "province"
        lt = "ads_province_15min"; wf = ""
    # 温度-负荷特性曲线(真实历史,排除 2026 模拟)
    sql = (
        "WITH wd AS (SELECT toDate(data_date_time) dd, avg(temperature) t, avg(humidity) h FROM ods_weather_data GROUP BY dd), "
        "ld AS (SELECT data_date dd, max(current_load) peak, avg(current_load) mean FROM %s "  # nosec B608 - lt 固定白名单,wf 经 _esc
        "WHERE data_date<'2026-01-01'%s GROUP BY dd) "
        "SELECT toInt32(round(wd.t/%d)*%d) tb, count() days, round(avg(ld.peak)/10000,1) peak_wan, "
        "round(avg(ld.mean)/10000,1) mean_wan, round(avg(wd.t),1) t_avg, round(avg(wd.h),0) rh "
        "FROM ld INNER JOIN wd ON ld.dd=wd.dd GROUP BY tb ORDER BY tb" % (lt, wf, bk, bk))
    rows = ch_rows(sql)
    pts = [{"temp": int(_num(r["tb"])), "days": int(_num(r["days"])),
            "peakWan": _num(r["peak_wan"]), "meanWan": _num(r["mean_wan"]),
            "humidity": int(_num(r["rh"]))} for r in rows if _num(r["days"]) > 0]
    if len(pts) < 3:
        return {"error": "样本不足", "level": level, "dim": dim}
    # 平衡点:负荷(均值)最低的温桶 → 制冷/供暖分界
    # 护栏:平衡点限定在合理温区 10–28℃ 取负荷最低,避免低温噪声桶把平衡点误判到极端(如 1℃)
    _cand = [p for p in pts if 10 <= p["temp"] <= 28] or pts
    base = min(_cand, key=lambda p: p["meanWan"])
    turn = base["temp"]
    cool = [(p["temp"], p["peakWan"], p["days"]) for p in pts if p["temp"] >= turn]
    heat = [(p["temp"], p["peakWan"], p["days"]) for p in pts if p["temp"] <= turn]
    cool_s = _wls_slope(cool); heat_s = _wls_slope(heat)
    base_peak = base["peakWan"]
    hot = [p for p in pts if p["temp"] >= 28]
    cold = [p for p in pts if p["temp"] <= 0]
    hot_peak = max((p["peakWan"] for p in hot), default=base_peak)
    cold_peak = max((p["peakWan"] for p in cold), default=base_peak)
    # 空调(制冷)负荷占比估算:高温峰值相对平衡点的抬升
    ac_share = r2((hot_peak - base_peak) / hot_peak * 100) if hot_peak > 0 else 0
    heat_share = r2((cold_peak - base_peak) / cold_peak * 100) if cold_peak > 0 else 0
    sens = {
        "turning_temp": turn,
        "base_peak_wan": base_peak,
        "cooling_per_c": r2(cool_s) if cool_s is not None else None,
        "cooling_pct_per_c": r2(cool_s / base_peak * 100) if (cool_s is not None and base_peak > 0) else None,
        "heating_per_c": r2(heat_s) if heat_s is not None else None,
        "heating_pct_per_c": r2(heat_s / base_peak * 100) if (heat_s is not None and base_peak > 0) else None,
        "hot_peak_wan": hot_peak, "cold_peak_wan": cold_peak,
        "ac_share_pct": ac_share, "heating_share_pct": heat_share,
    }
    # 迎峰度夏推演:高温段每升 1℃ 的全省/行业负荷增量
    uplift_1c = r2(cool_s) if cool_s is not None else 0
    # 温湿度联合:湿度随温度的廓线 + 温度受控下湿度对峰值的净效应(诚实口径,排除温度混淆)
    peak_rh_pt = max(pts, key=lambda p: p["humidity"]) if pts else None
    humidity = {"peakRhTemp": peak_rh_pt["temp"] if peak_rh_pt else None,
                "peakRh": peak_rh_pt["humidity"] if peak_rh_pt else None,
                "hotRh": int(round(sum(p["humidity"] for p in hot) / len(hot))) if hot else None}
    try:
        hr = ch_rows(
            "WITH wd AS (SELECT toDate(data_date_time) dd, avg(temperature) t, avg(humidity) h FROM ods_weather_data GROUP BY dd), "
            "ld AS (SELECT data_date dd, max(current_load) peak FROM %s WHERE data_date<'2026-01-01'%s GROUP BY dd), "  # nosec B608 - lt 白名单/wf 经 _esc
            "j AS (SELECT toInt32(round(wd.t)) tb, wd.h h, ld.peak/10000 pk FROM ld INNER JOIN wd ON ld.dd=wd.dd WHERE wd.t>=28), "
            "b AS (SELECT tb, median(h) mh FROM j GROUP BY tb HAVING count()>=8) "
            "SELECT round(avgIf(j.pk, j.h>=b.mh),1) wet, round(avgIf(j.pk, j.h<b.mh),1) dry, count() n "
            "FROM j INNER JOIN b ON j.tb=b.tb" % (lt, wf))
        if hr and _num(hr[0].get("n")) > 0:
            wet = _num(hr[0]["wet"]); dry = _num(hr[0]["dry"])
            humidity.update({"hotWetPeakWan": wet, "hotDryPeakWan": dry,
                             "wetMinusDryWan": r2(wet - dry),
                             # 温度受控后:正且显著(>1%基准)才算"独立驱动";否则诚实标 False
                             "drivesLoad": bool(base_peak > 0 and (wet - dry) > base_peak * 0.01)})
    except Exception:
        pass
    out = {"level": level, "dim": dim, "bucket": bk,
           "points": pts, "sensitivity": sens, "humidity": humidity,
           "uplift_per_c_wan": uplift_1c,
           "summary": {
               "balancePointTemp": turn, "basePeakWan": base_peak,
               "coolingSensWan": sens["cooling_per_c"], "coolingSensPct": sens["cooling_pct_per_c"],
               "heatingSensWan": sens["heating_per_c"],
               "acSharePct": ac_share, "hotPeakWan": hot_peak, "sampleDays": sum(p["days"] for p in pts)}}
    # 全省视图附:分行业温度敏感度排名(高温段 vs 温和段的负荷抬升%,一次聚合)
    if level == "province":
        rk = ch_rows(
            "WITH wd AS (SELECT toDate(data_date_time) dd, avg(temperature) t FROM ods_weather_data GROUP BY dd) "
            "SELECT i.industry ind, "
            "round(avgIf(i.current_load, wd.t>=28)/10000,1) hot_wan, "
            "round(avgIf(i.current_load, wd.t>=12 AND wd.t<=18)/10000,1) mild_wan, "
            "max(i.user_count) users "
            "FROM ads_industry_province_15min i INNER JOIN wd ON i.data_date=wd.dd "
            "WHERE i.data_date<'2026-01-01' AND i.industry!='' "
            "AND i.industry NOT LIKE '%总计%' AND i.industry NOT LIKE '%合计%' "
            "GROUP BY ind HAVING mild_wan>0 AND hot_wan>0 ORDER BY (hot_wan-mild_wan)/mild_wan DESC")  # nosec B608 - 常量 SQL
        out["byIndustry"] = [{
            "industry": r["ind"], "hotWan": _num(r["hot_wan"]), "mildWan": _num(r["mild_wan"]),
            "upliftPct": r2((_num(r["hot_wan"]) - _num(r["mild_wan"])) / _num(r["mild_wan"]) * 100) if _num(r["mild_wan"]) > 0 else 0,
            "users": int(_num(r["users"]))} for r in rk]
    return out


def adjustable_load_characteristic(bucket=2):
    """可调负荷外特性分析:以负荷外特性为基准面,分析注册可调容量对温度驱动负荷增量的覆盖能力。
    口径:注册可调容量(按各户所选方案中最大基线容量去重归一,与「可调能力总览」plan_split 同口径)固定;
    全省峰值负荷随温度上升 → 可调率(=可调容量/峰值负荷)收紧。以「平衡点」(负荷最低温桶)为基准,
    给出高温/低温段可调率、高温增量覆盖率(可调÷高温增量)与收紧速率;并按「粗门类 industry1」
    对齐行业宽表,识别高敏感低覆盖行业(危险区),量化迎峰度夏 DR 缺口。仅真实历史(<2026),
    与负荷外特性(load_characteristic)同温桶口径。"""
    try:
        bk = max(1, min(5, int(bucket)))
    except Exception:
        bk = 2
    # 1) 注册可调容量:逐户取所选方案中最大基线容量归一,汇总 总量 / 方案构成 / 分行业。
    rows = ch_rows(
        "SELECT industry1 i1, industry2 i2, has(plans,'%s') hp, has(plans,'%s') hd, has(plans,'%s') hm, "  # nosec B608 - 方案名为内置常量
        "toFloat64(cap_base_peak) cp, toFloat64(cap_base_dr) cd, toFloat64(cap_base_maint) cm "
        "FROM dws_adjustable_scenario_user" % (PLAN_PEAK, PLAN_DR, PLAN_MAINT))
    pk = dr = mt = 0.0
    pk_u = dr_u = mt_u = 0
    ind_adj = {}   # 行业名 -> [可调万kW, 户数];同时按粗门类(industry1)与细类(industry2)归集
    for r in rows:
        cands = []
        if _num(r["hp"]): cands.append((PLAN_PEAK, _num(r["cp"])))
        if _num(r["hd"]): cands.append((PLAN_DR, _num(r["cd"])))
        if _num(r["hm"]): cands.append((PLAN_MAINT, _num(r["cm"])))
        if not cands:
            continue
        plan, cap = max(cands, key=lambda x: x[1])
        if cap <= 0:
            continue
        w = cap / 10000.0
        if plan == PLAN_PEAK:
            pk += w; pk_u += 1
        elif plan == PLAN_DR:
            dr += w; dr_u += 1
        else:
            mt += w; mt_u += 1
        # 行业宽表(ads_industry_province_15min.industry)在不同数仓采用粗门类或细类口径,
        # 故同时按 industry1/industry2 归集;每户去重后各计一次(两列相同只计一次,杜绝重复)。
        names = set()
        for col in ("i1", "i2"):
            nm = (r.get(col) or "").strip()
            if nm and "总计" not in nm and "合计" not in nm and "全社会" not in nm:
                names.add(nm)
        for nm in names:
            e = ind_adj.setdefault(nm, [0.0, 0]); e[0] += w; e[1] += 1
    adj_total = r2(pk + dr + mt)

    # 2) 温度-负荷曲线(真实历史,排除 2026 模拟;与负荷外特性同口径)
    trows = ch_rows(
        "WITH wd AS (SELECT toDate(data_date_time) dd, avg(temperature) t FROM ods_weather_data GROUP BY dd), "  # nosec B608 - 常量 SQL
        "ld AS (SELECT data_date dd, max(current_load) peak, avg(current_load) mean FROM ads_province_15min "
        "WHERE data_date<'2026-01-01' GROUP BY dd) "
        "SELECT toInt32(round(wd.t/%d)*%d) tb, count() days, round(avg(ld.peak)/10000,1) peak_wan, "
        "round(avg(ld.mean)/10000,1) mean_wan FROM ld INNER JOIN wd ON ld.dd=wd.dd GROUP BY tb ORDER BY tb" % (bk, bk))
    pts = []
    for r in trows:
        if _num(r["days"]) <= 0:
            continue
        peak = _num(r["peak_wan"])
        rate = r2(adj_total / peak * 100) if peak > 0 else 0
        pts.append({"temp": int(_num(r["tb"])), "days": int(_num(r["days"])),
                    "peakWan": peak, "meanWan": _num(r["mean_wan"]),
                    "adjWan": adj_total, "adjRatePct": rate})
    if len(pts) < 3:
        return {"error": "样本不足", "bucket": bk}

    # 3) 汇总关键指标:平衡点(峰值负荷最低温桶) → 高温/低温段可调率 / 增量覆盖率 / 收紧速率
    balance = min(pts, key=lambda p: p["peakWan"])
    balance_temp = balance["temp"]; balance_peak = balance["peakWan"]; balance_rate = r2(balance["adjRatePct"])
    hot = [p for p in pts if p["temp"] >= 28]
    cold = [p for p in pts if p["temp"] <= 0]
    hot_peak = max((p["peakWan"] for p in hot), default=balance_peak)
    cold_peak = max((p["peakWan"] for p in cold), default=balance_peak)
    hot_rate = r2(adj_total / hot_peak * 100) if hot_peak > 0 else 0
    cold_rate = r2(adj_total / cold_peak * 100) if cold_peak > 0 else 0
    hot_uplift = r2(max(hot_peak - balance_peak, 0.0))
    cold_uplift = r2(max(cold_peak - balance_peak, 0.0))
    hot_cov = r2(adj_total / hot_uplift * 100) if hot_uplift > 0 else 0
    cold_cov = r2(adj_total / cold_uplift * 100) if cold_uplift > 0 else 0
    hot_temp_max = max((p["temp"] for p in hot), default=balance_temp)
    tighten = r2((balance_rate - hot_rate) / (hot_temp_max - balance_temp)) if hot_temp_max > balance_temp else 0

    # 4) 分行业覆盖率矩阵:温度增量(高温段 vs 温和段) vs 注册可调容量,识别"高敏感低覆盖"危险区
    ind_rows = ch_rows(
        "WITH wd AS (SELECT toDate(data_date_time) dd, avg(temperature) t FROM ods_weather_data GROUP BY dd) "
        "SELECT i.industry ind, round(avgIf(i.current_load, wd.t>=28)/10000,1) hot_wan, "
        "round(avgIf(i.current_load, wd.t>=12 AND wd.t<=18)/10000,1) mild_wan "
        "FROM ads_industry_province_15min i INNER JOIN wd ON i.data_date=wd.dd "
        "WHERE i.data_date<'2026-01-01' AND i.industry!='' "
        "AND i.industry NOT LIKE '%总计%' AND i.industry NOT LIKE '%合计%' "
        "GROUP BY ind HAVING mild_wan>0 AND hot_wan>0")   # nosec B608 - 常量 SQL
    by_industry = []
    for r in ind_rows:
        ind = r["ind"]; hot_w = _num(r["hot_wan"]); mild_w = _num(r["mild_wan"])
        uplift = r2(max(hot_w - mild_w, 0.0))
        uplift_pct = r2((hot_w - mild_w) / mild_w * 100) if mild_w > 0 else 0
        adj_w, adj_u = ind_adj.get(ind, [0.0, 0])
        adj_w = r2(adj_w)
        coverage = r2(adj_w / uplift * 100) if uplift > 0 else 0
        adj_rate = r2(adj_w / hot_w * 100) if hot_w > 0 else 0
        if uplift_pct > 15 and coverage < 100:
            zone = "danger"
        elif uplift_pct > 15:
            zone = "safe"
        elif coverage < 100:
            zone = "low-pri"
        else:
            zone = "surplus"
        by_industry.append({"industry": ind, "hotWan": hot_w, "mildWan": mild_w,
                            "upliftWan": uplift, "upliftPct": uplift_pct,
                            "adjWan": adj_w, "adjUsers": adj_u,
                            "coveragePct": coverage, "adjRatePct": adj_rate, "zone": zone})
    by_industry.sort(key=lambda x: x["upliftWan"], reverse=True)

    return {
        "bucket": bk,
        "points": pts,
        "summary": {
            "adjWan": adj_total,
            "balanceTemp": balance_temp, "balanceRatePct": balance_rate,
            "hotRatePct": hot_rate, "coldRatePct": cold_rate,
            "rateSwingPct": r2(balance_rate - min(hot_rate, cold_rate)),
            "tighteningSensPctPerC": tighten,
            "hotUpliftWan": hot_uplift, "coldUpliftWan": cold_uplift,
            "hotCoveragePct": hot_cov, "coldCoveragePct": cold_cov,
        },
        "byPlan": [
            {"plan": PLAN_PEAK, "wan": r2(pk), "users": pk_u},
            {"plan": PLAN_DR, "wan": r2(dr), "users": dr_u},
            {"plan": PLAN_MAINT, "wan": r2(mt), "users": mt_u},
        ],
        "byIndustry": by_industry,
    }


# ---------------- HTTP 服务 ----------------
# ================= 15 分钟快照预计算（命中即秒显） =================
# 后台守护线程每 15 分钟把"各页面打开即用的默认(省级/全量)负载"重算一遍，
# 同时写内存 + ClickHouse 中间表 ads_page_snapshot(重启可秒级回种)。
# 端点优先返回快照；下钻/带参请求或快照过期则实时计算(线程挂了也不影响可用性)。
SNAP_REFRESH = int(os.environ.get("SNAP_REFRESH", "900"))   # 刷新周期(秒)，默认 15 分钟
SNAP_TTL     = int(os.environ.get("SNAP_TTL", "1800"))      # 快照保鲜上限(秒)，超过则端点回退实时算
SNAP_TABLE   = os.environ.get("SNAP_TABLE", "ads_page_snapshot")  # 可配置:避免多后端共用同一张表互相覆盖
SNAP_SEED    = os.environ.get("SNAP_SEED", "1") == "1"            # 是否启动时从中间表回种(陈旧则应关闭)
_SNAP = {"ts": 0.0, "data": {}}
_SNAP_LOCK = threading.Lock()

def _is_all3(sc):
    """场景集等价于全量三方案(含未传参=后端默认全量)。"""
    return (sc is None) or (sorted(sc) == sorted(PLANS_ALL))

def _snap_producers():
    """(key, 生产函数)——预算页面打开默认请求 + 11 地市城市级下钻；区县级/分页/非全量场景仍实时算。"""
    prod = [
        ("dashboard",            dashboard),
        ("weather",              weather_stats),
        ("fc_core|province",     lambda: forecast_core("province", None, None)),
        ("fc_curve|province",    lambda: forecast_curve("province", None, None)),
        ("fc_rank|max",          lambda: forecast_city_rank("max")),
        ("fc_rank|avg",          lambda: forecast_city_rank("avg")),
        ("fc_industry|province", lambda: forecast_industry("province", None, None)),
        ("cap_overlap|prov",     lambda: capacity_overlap(None, None)),
        ("cap_industry|all",     lambda: capacity_industry(PLANS_ALL)),
        ("cap_region|prov|all",  lambda: capacity_region(PLANS_ALL, None, None)),
        ("cap_summary|prov|all", lambda: capacity_summary(PLANS_ALL, None)),
        ("cap_users|prov|all|1", lambda: capacity_userdetail(PLANS_ALL, None, 1, 20)),
    ]
    for c in REGIONS[1:]:    # 11 地市的城市级下钻(c=c 绑定循环变量)
        prod += [
            ("fc_core|city|" + c,          (lambda c=c: forecast_core("city", c, None))),
            ("fc_curve|city|" + c,         (lambda c=c: forecast_curve("city", c, None))),
            ("fc_industry|city|" + c,      (lambda c=c: forecast_industry("city", c, None))),
            ("cap_overlap|city|" + c,      (lambda c=c: capacity_overlap(None, c))),
            ("cap_region|city|" + c + "|all",  (lambda c=c: capacity_region(PLANS_ALL, None, c))),
            ("cap_summary|city|" + c + "|all", (lambda c=c: capacity_summary(PLANS_ALL, c))),
            ("cap_users|city|" + c + "|all|1", (lambda c=c: capacity_userdetail(PLANS_ALL, c, 1, 20))),
        ]
    return prod

def snap_get(key):
    """取快照；缺失或已过期返回 None → 调用方实时计算。"""
    with _SNAP_LOCK:
        if _SNAP["data"] and (time.time() - _SNAP["ts"] < SNAP_TTL):
            return _SNAP["data"].get(key)
    return None

def snap_status():
    with _SNAP_LOCK:
        ts = _SNAP["ts"]; keys = list(_SNAP["data"].keys())
    return {"updated_at": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(ts)) if ts else None,
            "age_sec": round(time.time() - ts, 1) if ts else None,
            "refresh_sec": SNAP_REFRESH, "ttl_sec": SNAP_TTL,
            "fresh": bool(ts and time.time() - ts < SNAP_TTL),
            "count": len(keys), "keys": keys, "table": "%s.%s" % (CH_DB, SNAP_TABLE)}

def _ensure_snap_table():
    try:
        ch("CREATE TABLE IF NOT EXISTS %s (cache_key String, payload String, updated_at DateTime) "
           "ENGINE = ReplacingMergeTree(updated_at) ORDER BY cache_key" % SNAP_TABLE, fmt="")
    except Exception as e:
        print("[snap] 建中间表失败(忽略，仍走内存): %s" % e, flush=True)

def _persist_snapshot(data, ts_str):
    """写 ClickHouse 中间表(JSONEachRow，payload 为各端点 JSON 字符串)。失败不影响内存服务。"""
    try:
        lines = [json.dumps({"cache_key": k, "payload": json.dumps(v, ensure_ascii=False),
                             "updated_at": ts_str}, ensure_ascii=False) for k, v in data.items()]
        ch("INSERT INTO %s FORMAT JSONEachRow\n%s" % (SNAP_TABLE, "\n".join(lines)))
    except Exception as e:
        print("[snap] 写中间表失败(忽略): %s" % e, flush=True)

def _seed_from_table():
    """启动时从中间表回种内存，让重启后首批请求也能秒显(随后后台线程会立即重算覆盖)。
    注:中间表若因权限写不进去(本实例以只读账号连 CH),表里就是一份永不更新的旧数据,
    回种等于把陈旧结果当成当前值端出去——此时应置 SNAP_SEED=0 关闭回种。"""
    if not SNAP_SEED:
        print("[snap] 已关闭中间表回种(SNAP_SEED=0)，首批请求走实时计算", flush=True)
        return
    try:
        rows = ch_rows("SELECT cache_key, payload FROM %s FINAL" % SNAP_TABLE)  # nosec B608 - SNAP_TABLE 为常量
        data = {}
        for r in rows:
            try: data[r["cache_key"]] = json.loads(r["payload"])
            except Exception: pass
        if data:
            with _SNAP_LOCK:
                _SNAP["data"] = data; _SNAP["ts"] = time.time()
            print("[snap] 从中间表回种 %d 项快照" % len(data), flush=True)
    except Exception as e:
        print("[snap] 回种失败(忽略): %s" % e, flush=True)

def build_snapshot():
    """重算全部默认负载 → 写内存 + 中间表。先强制刷新资源池拿到最新宽表。"""
    global _POOL
    _POOL = None            # 让 load_pool 重新拉宽表(每 15 分钟拿到最新数据)
    load_pool()
    data = {}
    for key, fn in _snap_producers():
        try:
            data[key] = fn()
        except Exception as e:
            data[key] = {"error": "snapshot build failed: %s" % e}
    ts = time.time(); ts_str = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(ts))
    with _SNAP_LOCK:
        _SNAP["data"] = data; _SNAP["ts"] = ts
    _persist_snapshot(data, ts_str)
    return len(data)

def _snap_loop():
    while True:
        try:
            n = build_snapshot()
            print("[snap] 快照已刷新：%d 项 @ %s" %
                  (n, time.strftime("%H:%M:%S")), flush=True)
        except Exception as e:
            print("[snap] 刷新异常(保留上次快照): %s" % e, flush=True)
        time.sleep(SNAP_REFRESH)

def start_snapshot():
    _ensure_snap_table()
    _seed_from_table()
    threading.Thread(target=_snap_loop, daemon=True).start()


# ============ 重计算接口(evaluate/scan/sweep/compare/solve)抗压:结果TTL缓存 + 并发限流 ============
# 这些接口 CPU 密集(按 2097 户遍历),高并发会饱和。① 相同参数结果缓存(TTL 60s)秒回;
# ② 信号量限同时重算数,避免 GIL 抖动导致全部超时(超出的请求排队等待而非失败)。
_HEAVY_SEM = threading.BoundedSemaphore(max(2, (os.cpu_count() or 4) - 1))
_HEAVY_CACHE = {}; _HEAVY_CLK = threading.Lock(); _HEAVY_TTL = 60
# 计算端点每 IP 速率限制(抗 DoS):滑动 60s 窗口,超阈值 429。
_RATE = {}; _RATE_LK = threading.Lock()
_RATE_MAX = int(os.environ.get("VPP_COMPUTE_RATE_PER_MIN", "60"))


def _compute_rate_ok(ip):
    now = time.time()
    with _RATE_LK:
        dq = _RATE.get(ip)
        if dq is None:
            dq = _RATE[ip] = deque()
        while dq and now - dq[0] > 60:
            dq.popleft()
        if len(dq) >= _RATE_MAX:
            return False
        dq.append(now)
        return True
def heavy_call(name, fn, req):
    try:
        key = name + ':' + hashlib.md5(json.dumps(req, sort_keys=True, ensure_ascii=False).encode("utf-8"), usedforsecurity=False).hexdigest()
    except Exception:
        key = None
    now = time.time()
    if key:
        with _HEAVY_CLK:
            hit = _HEAVY_CACHE.get(key)
            if hit and now - hit[0] < _HEAVY_TTL:
                return hit[1]
    with _HEAVY_SEM:                      # 限同时重算数;超出者在此排队
        if key:                          # 双重检查:排队期间可能已有同参结果
            with _HEAVY_CLK:
                hit = _HEAVY_CACHE.get(key)
                if hit and time.time() - hit[0] < _HEAVY_TTL:
                    return hit[1]
        result = fn(req)
    if key:
        with _HEAVY_CLK:
            _HEAVY_CACHE[key] = (time.time(), result)
            if len(_HEAVY_CACHE) > 200:   # 上限,清最旧
                for k in sorted(_HEAVY_CACHE, key=lambda x: _HEAVY_CACHE[x][0])[:80]:
                    _HEAVY_CACHE.pop(k, None)
    return result


# 匿名可读白名单:仅聚合/非敏感视图,供大屏投屏与公开看板;其余接口一律需登录。
# ---------------- 自治控制环:健康日志读取(只读 vpp_health_log) ----------------
def _health_rows(sql):
    try:
        return ch_rows(sql)
    except Exception:
        return []


def health_latest():
    """最近一圈控制环的探测结果汇总 + 总体结论。"""
    cid = _health_rows(
        "SELECT cycle_id, max(ts) t FROM vpp_health_log WHERE phase='monitor' "
        "GROUP BY cycle_id ORDER BY t DESC LIMIT 1")
    if not cid:
        return {"cycle_id": None, "overall": "NODATA", "ts": None, "checks": []}
    c = cid[0]["cycle_id"]
    checks = _health_rows(
        "SELECT check_name, target, status, metric, detail FROM vpp_health_log "
        "WHERE cycle_id='%s' AND phase='monitor' ORDER BY check_name, target" % c)
    sset = {r["status"] for r in checks}
    overall = "FAIL" if "FAIL" in sset else ("WARN" if "WARN" in sset else "PASS")
    actions = _health_rows(
        "SELECT check_name, target, status, action, applied FROM vpp_health_log "
        "WHERE cycle_id='%s' AND phase IN ('plan','execute') AND action!='' ORDER BY check_name" % c)
    return {"cycle_id": c, "ts": cid[0]["t"], "overall": overall,
            "counts": {s: sum(1 for r in checks if r["status"] == s) for s in ("PASS", "WARN", "FAIL", "INFO")},
            "checks": checks, "actions": actions}


def health_timeline(limit=60):
    """最近 N 圈的总体状态时间线(用于趋势图)。"""
    rows = _health_rows(
        "SELECT cycle_id, max(ts) t, "
        "maxIf(1,status='FAIL') f, maxIf(1,status='WARN') w "
        "FROM vpp_health_log WHERE phase='monitor' GROUP BY cycle_id ORDER BY t DESC LIMIT %d" % int(limit))
    out = []
    for r in rows:
        ov = "FAIL" if int(r.get("f", 0)) else ("WARN" if int(r.get("w", 0)) else "PASS")
        out.append({"cycle_id": r["cycle_id"], "ts": r["t"], "overall": ov})
    out.reverse()
    return out


_ANON_GET = {
    "/api/sim/health", "/api/whoami", "/api/logout", "/api/sim/meta", "/api/sim/scene_table", "/api/sim/pool_compact",
    "/api/sense/weather-live",   # 公开气象实况，无平台数据；投屏页免登也要用
    "/api/sense/weather-extreme",  # 同上：纯气象派生，无平台数据
    "/api/sim/dashboard", "/api/sim/weather",
    "/api/capacity/summary", "/api/capacity/region", "/api/capacity/industry", "/api/capacity/overlap", "/api/capacity/potential",
    "/api/capacity/history", "/api/capacity/history-summary", "/api/capacity/history-monthly", "/api/capacity/history-calendar", "/api/capacity/history-events",
    "/api/capacity/adj-characteristic",
    "/api/forecast/core", "/api/forecast/city-rank", "/api/forecast/curve", "/api/forecast/industry",
    "/api/electricity/industry",
    "/api/forecast/curve-rich", "/api/forecast/adjustable-curve", "/api/forecast/ultrashort", "/api/algo/showcase", "/api/meta/algorithms",
    # P0(2026-07-02 同步): /api/user/archetype 按户号返回单户画像,移出匿名白名单(须登录)。
    "/api/forecast/load-characteristic",
    "/api/forecast/county-rank", "/api/forecast/error-heatmap",
    # P0(2026-07-02 同步): 单户级端点(按户号返回真实档案/画像/负荷曲线)移出匿名白名单,
    #   否则可匿名枚举任意户号批量抓取 PII。需登录方可访问(见 do_GET 鉴权闸)。
    #   "/api/electricity/user-info", "/api/electricity/user-profile", "/api/electricity/user-curve",
    "/api/health/latest", "/api/health/timeline",
}
# 匿名可 POST:登录接口本身 + 大屏投屏的全省聚合扫描(结果缓存+并发限流,无 PII)。
_ANON_POST = {"/api/login", "/api/sim/scan"}


class Handler(http.server.BaseHTTPRequestHandler):
    def _sec(self):
        # 安全响应头 + 受限 CORS(仅放行内网/本机来源，非通配)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
        self.send_header("Access-Control-Expose-Headers", "X-Refresh-Token")  # 允许前端读取滑动续期下发的新 token
        o = self.headers.get("Origin")
        if o and re.match(r'^(tauri://localhost|https?://tauri\.localhost|https?://(localhost|127\.0\.0\.1|100\.116\.130\.126|100\.89\.16\.98)(:\d+)?)$', o):
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
            self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")

    def _send(self, obj, code=200, cookie=None):
        self._status = code
        # 角色化脱敏:非 admin(含未登录)一律走遮蔽。放在响应序列化的唯一出口,
        # 新增接口自动覆盖,不必逐个端点打补丁——这是本副本与上游的核心差异。
        # 户号(userNo/user_no)按既定口径全角色可见,不在遮蔽范围内。
        try:
            obj = vpp_mask.apply_role(obj, self._role() == ROLE_ADMIN)
        except Exception as _e:
            print("[mask] apply_role 异常: %r" % (_e,), flush=True)
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        rt = getattr(self, "_refresh_token", None)
        if rt:
            self.send_header("X-Refresh-Token", rt)   # localStorage/桌面端读取并更新
            if not cookie:                            # 浏览器 cookie 端顺延有效期(登录/登出已自带 cookie,不覆盖)
                self.send_header("Set-Cookie", "vpp_auth=%s; Path=/; Max-Age=%d; SameSite=Lax; HttpOnly" % (rt, _TOKEN_TTL))
        self._sec()
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        try:   # 访问日志:每个 API 响应一条(方法/路径/状态/延迟/用户/IP)
            vpp_log.log_request(getattr(self, "command", "?"), self.path, code,
                                (time.time() - getattr(self, "_t0", time.time())) * 1000.0,
                                ip=self.client_address[0], user=(AUTH_USER if self._auth_ok() else None))
        except Exception:
            pass

    def _body(self):
        n = int(self.headers.get("Content-Length", 0) or 0)
        if not n: return {}
        if n > 65536:   # 请求体上限 64KB，防滥用
            try: self.rfile.read(n)
            except: pass
            return {}
        try: return json.loads(self.rfile.read(n).decode("utf-8"))
        except: return {}

    def log_message(self, *a): pass

    def handle_one_request(self):
        self._t0 = time.time(); self._status = 0
        return http.server.BaseHTTPRequestHandler.handle_one_request(self)

    def do_OPTIONS(self): self._send({})

    def do_GET(self):
        u = urllib.parse.urlparse(self.path); p = u.path
        q = urllib.parse.parse_qs(u.query)
        def g(k, d=None):
            v = q.get(k); return v[0] if v else d
        def gscen():
            s = g("scenarios"); return [x for x in s.split(",") if x] if s else None
        try:
            if p.startswith("/api/") and p != "/api/logout": self._maybe_refresh()  # 滑动续期
            # 鉴权闸:非白名单 GET 必须登录;user-detail 仅放行投屏小样本(page1 且 size≤30),
            # 想拉全量 2097 户/导出/翻页一律需登录,堵批量外泄。
            if p.startswith("/api/") and p not in _ANON_GET:
                teaser = False
                if p == "/api/capacity/user-detail":
                    try: teaser = str(g("page", 1)) == "1" and int(g("size", 20) or 20) <= 30
                    except Exception: teaser = False
                elif p == "/api/electricity/user-data":
                    teaser = True   # 用电看板·用户明细:匿名只读放行,非登录由 mask_userdetail 脱敏(企业名/户号);实时负荷/当日用电为非PII真值
                if not teaser and not self._auth_ok():
                    self._send({"error": "unauthorized", "msg": "需要登录"}, 401); return
            if p == "/api/sim/health": self._send({"ok": True})   # 不再回显 CH host/内部路径
            elif p == "/api/whoami":
                _r = self._role()
                self._send({"user": ({ROLE_ADMIN: AUTH_USER, ROLE_VIEW: VIEW_USER}.get(_r)), "role": _r})
            elif p == "/api/logout": self._send({"ok": True}, cookie="vpp_auth=; Path=/; Max-Age=0")
            elif p == "/api/sim/meta": self._send(meta())
            elif p == "/api/sim/scene_table": self._send(scene_table())
            elif p == "/api/sim/pool_compact": self._send(pool_compact())
            # ── 解算工作台 · 算例台账(只读) ─────────────────────────────
            # 六个解算页共用同一套台账,靠 algo 区分;均需登录(不在 _ANON_GET 里)。
            elif p == "/api/lab/groups": self._send(lab_store.groups(g("algo", "")))
            elif p == "/api/lab/cases":
                self._send(lab_store.cases(g("algo", ""), group=g("group"), q=g("q"), scene=g("scene"),
                                           pub=g("pub"), dfrom=g("from"), dto=g("to"),
                                           page=g("page", 1), size=g("size", 10)))
            elif p == "/api/lab/case":
                _c = lab_store.case_get(int(g("id", 0) or 0))
                self._send(_c or {"error": "not found"}, 200 if _c else 404)
            elif p == "/api/lab/runs":
                self._send(lab_store.runs(g("algo", ""), g("case_id"), g("limit", 50)))
            # ── 导入的数据集(只读):运营商/二级用户/负荷类型/电碳因子/仿真场景 ──
            elif p == "/api/lab/ds": self._send(lab_store.ds_list(g("kind", "")))
            elif p == "/api/lab/ds/rows":
                try:
                    self._send(lab_store.ds_rows(int(g("id", 0) or 0), g("limit", 500), g("offset", 0)))
                except ValueError as _ve:
                    self._send({"error": "not found", "msg": str(_ve)}, 404)
            elif p == "/api/sim/cache": self._send(snap_status())
            elif p == "/api/sim/dashboard": self._send(snap_get("dashboard") or dashboard())
            elif p == "/api/sim/weather": self._send(snap_get("weather") or weather_stats())
            elif p == "/api/sense/weather-live": self._send(weather_live())
            elif p == "/api/sense/weather-extreme":
                self._send(weather_extreme(g("limit", 200)))
            elif p.startswith("/api/sim/user/"): self._send(user_profile(urllib.parse.unquote(p.split("/api/sim/user/")[1])))
            elif p == "/api/capacity/summary":
                sc = gscen(); city = g("city")
                key = ("cap_summary|prov|all" if not city and _is_all3(sc)
                       else "cap_summary|city|" + city + "|all" if city and _is_all3(sc) else None)
                self._send((snap_get(key) if key else None) or capacity_summary(sc, city))
            elif p == "/api/capacity/region":
                sc = gscen(); city = g("city"); prov = g("province")
                key = ("cap_region|prov|all" if not city and not prov and _is_all3(sc)
                       else "cap_region|city|" + city + "|all" if city and not prov and _is_all3(sc) else None)
                self._send((snap_get(key) if key else None) or capacity_region(sc, prov, city))
            elif p == "/api/capacity/overlap":
                city = g("city"); prov = g("province")
                key = ("cap_overlap|prov" if not city and not prov
                       else "cap_overlap|city|" + city if city and not prov else None)
                self._send((snap_get(key) if key else None) or capacity_overlap(prov, city))
            elif p == "/api/capacity/history-summary":
                self._send(capacity_history_summary(g("scenes"), g("from"), g("to"), g("city")))
            elif p == "/api/capacity/history-monthly":
                self._send(capacity_history_monthly(g("scenes"), g("from"), g("to"), g("city")))
            elif p == "/api/capacity/history-calendar":
                self._send(capacity_history_calendar(g("scenes"), g("from"), g("to"), g("city")))
            elif p == "/api/capacity/history-events":
                self._send(capacity_history_events(g("scenes"), g("from"), g("to"), g("city")))
            elif p == "/api/capacity/history":
                self._send(capacity_history(g("limit", "6"), g("city")))
            elif p == "/api/capacity/industry":
                sc = gscen()
                self._send((snap_get("cap_industry|all") if _is_all3(sc) else None) or capacity_industry(sc))
            elif p == "/api/capacity/potential":
                self._send(capacity_potential(g("scenario", "heat"), g("city")))
            elif p == "/api/capacity/user-events":
                self._send(capacity_user_events(g("userNo") or g("u"), g("size", "20")))
            elif p == "/api/capacity/adj-characteristic":
                self._send(adjustable_load_characteristic(g("bucket", "2")))
            elif p == "/api/capacity/user-detail":
                sc = gscen(); city = g("city"); pg = g("page", 1); sz = g("size", 20); nm = g("name")
                first = str(pg) == "1" and str(sz) == "20" and _is_all3(sc) and not nm
                key = ("cap_users|prov|all|1" if first and not city
                       else "cap_users|city|" + city + "|all|1" if first and city else None)
                resp = (snap_get(key) if key else None) or capacity_userdetail(sc, city, pg, sz, nm)
                # 未登录(投屏小样本)→ 企业名/户号脱敏;登录用户看真名
                if not self._auth_ok(): resp = mask_userdetail(resp)
                self._send(resp)
            elif p == "/api/electricity/user-data":
                resp = electricity_userdata(g("city"), g("county"), g("industry"),
                                            g("page", 1), g("size", 20), g("name"),
                                            g("sort", "consumption"), g("asc") == "1")
                if not self._auth_ok():   # 仅隐企业名(用 maskName 覆盖),户号保留供下钻查该户真实数据
                    resp = dict(resp); resp["records"] = [dict(r, userName=(r.get("maskName") or _mask_name(r.get("userName"))), masked=True) for r in resp.get("records", [])]
                self._send(resp)
            elif p == "/api/electricity/industry":
                self._send(electricity_industry(g("city"), g("county")))
            elif p == "/api/electricity/user-info":
                self._send(electricity_user_info(g("userNo") or g("user_no") or g("no")))
            elif p == "/api/electricity/user-profile":
                self._send(electricity_user_profile(g("userNo") or g("user_no") or g("no")))
            elif p == "/api/electricity/user-curve":
                self._send(electricity_user_curve(g("userNo") or g("user_no") or g("no")))
            elif p == "/api/forecast/core":
                lv = g("level", "province"); city = g("city"); cty = g("county"); per = g("period", "day")
                key = ("fc_core|province" if per == "day" and lv == "province" and not city and not cty
                       else "fc_core|city|" + city if per == "day" and lv == "city" and city and not cty else None)
                self._send((snap_get(key) if key else None) or forecast_core(lv, city, cty, per))
            elif p == "/api/forecast/city-rank":
                m = g("metric", "max")
                self._send(snap_get("fc_rank|" + m) or forecast_city_rank(m))
            elif p == "/api/forecast/curve":
                lv = g("level", "province"); city = g("city"); cty = g("county")
                key = ("fc_curve|province" if lv == "province" and not city and not cty
                       else "fc_curve|city|" + city if lv == "city" and city and not cty else None)
                self._send((snap_get(key) if key else None) or forecast_curve(lv, city, cty))
            elif p == "/api/forecast/curve-rich":
                self._send(algo_curves.curve_rich(g("level", "province"), g("city"), g("county"), g("industry")))
            elif p == "/api/forecast/adjustable-curve":
                self._send(algo_curves.adjustable_curve(g("level", "province"), g("city"), g("county"), g("industry")))
            elif p == "/api/forecast/ultrashort":
                self._send(algo_curves.ultrashort(g("level", "province"), g("city"), g("county"), g("industry"), g("cur")))
            elif p == "/api/user/archetype":
                self._send(algo_curves.user_archetype(g("userNo") or g("user_no")))
            elif p == "/api/algo/showcase":
                self._send(algo_curves.algo_showcase())
            elif p == "/api/meta/algorithms":
                self._send(algo_curves.meta_algorithms())
            elif p == "/api/health/latest":
                self._send(health_latest())
            elif p == "/api/health/timeline":
                self._send(health_timeline(int(g("limit", "60") or 60)))
            elif p == "/api/forecast/industry":
                lv = g("level", "city"); city = g("city"); cty = g("county")
                key = ("fc_industry|province" if lv == "province" and not city and not cty
                       else "fc_industry|city|" + city if lv == "city" and city and not cty else None)
                self._send((snap_get(key) if key else None) or forecast_industry(lv, city, cty))
            elif p == "/api/forecast/load-characteristic":
                self._send(load_characteristic(g("level", "province"), g("dim"), int(g("bucket", "2") or 2)))
            elif p == "/api/forecast/county-rank":
                self._send(forecast_county_rank(g("city")))
            elif p == "/api/forecast/error-heatmap":
                self._send(snap_get("fc_errheat") or forecast_error_heatmap())
            elif p.startswith("/api/"): self._send({"error": "not found", "path": p}, 404)
            else: self._serve_static(p)
        except Exception as e:
            vpp_log.log_error(self.path, e, ip=self.client_address[0]); self._send({"error": str(e)}, 500)

    def _serve_static(self, p):
        rel = urllib.parse.unquote(p.lstrip("/")) or "index.html"
        full = os.path.normpath(os.path.join(FRONTEND_DIR, rel))
        if not full.startswith(os.path.normpath(FRONTEND_DIR)):
            self._send({"error": "forbidden"}, 403); return
        if os.path.isdir(full): full = os.path.join(full, "index.html")
        if not os.path.isfile(full):
            self._send({"error": "not found", "path": p}, 404); return
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text") or "javascript" in ctype or "json" in ctype or "svg" in ctype:
            ctype += "; charset=utf-8"
        with open(full, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self._sec()
        if full.endswith((".html", ".htm")):   # HTML 内联了页面逻辑，禁缓存确保浏览器拿最新版(避免 Safari 顽固缓存)
            self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
            self.send_header("Pragma", "no-cache"); self.send_header("Expires", "0")
        else:
            self.send_header("Cache-Control", "public, max-age=300")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _auth_ok(self):
        # 桌面端(Tauri)跨源用 Authorization: Bearer 头;浏览器用 cookie
        a = self.headers.get("Authorization", "") or ""
        if a.startswith("Bearer "):
            return check_token(a[7:].strip())
        m = re.search(r'vpp_auth=([0-9]+\.[0-9a-f]{32})', self.headers.get("Cookie", "") or "")
        return bool(m and check_token(m.group(1)))

    def _role(self):
        """当前请求的角色:admin / user / None(未登录)。"""
        a = self.headers.get("Authorization", "") or ""
        if a.startswith("Bearer "):
            r = token_role(a[7:].strip())
            if r:
                return r
        m = re.search(r'vpp_auth=([0-9]+\.[a-z]+\.[0-9a-f]{32})', self.headers.get("Cookie", "") or "")
        return token_role(m.group(1)) if m else None

    def _req_token(self):
        a = self.headers.get("Authorization", "") or ""
        if a.startswith("Bearer "):
            return a[7:].strip()
        m = re.search(r'vpp_auth=([0-9]+\.[0-9a-f]{32})', self.headers.get("Cookie", "") or "")
        return m.group(1) if m else None

    def _maybe_refresh(self):
        # 滑动续期:仅对"有效(未过期)且已够旧"的 token 重签一枚,经 _send 随响应下发(X-Refresh-Token + 续期 cookie)。
        # 已过期/无效的 token 不会被续(check_token 直接 False)——仍需重新登录,符合预期。
        tok = self._req_token()
        if not tok or not check_token(tok):
            return
        try:
            ts = int(tok.split(".", 1)[0]); age = time.time() - ts
        except Exception:
            return
        if age >= _TOKEN_REFRESH_AFTER:
            self._refresh_token = make_token(AUTH_USER)

    def do_POST(self):
        p = urllib.parse.urlparse(self.path).path
        req = self._body()
        try:
            if p.startswith("/api/") and p not in ("/api/login", "/api/logout"): self._maybe_refresh()  # 滑动续期
            if p == "/api/login":
                ip = self.client_address[0]
                c, t0 = _LOGIN_FAILS.get(ip, (0, 0))
                if c >= 8 and (time.time() - t0) < 300:
                    self._send({"ok": False, "msg": "登录尝试过于频繁，请 5 分钟后再试"}, 429); return
                _u, _p = req.get("username"), str(req.get("password") or "")
                _role = None
                if _u == AUTH_USER and hmac.compare_digest(_p, AUTH_PASS):
                    _role = ROLE_ADMIN
                elif VIEW_PASS and _u == VIEW_USER and hmac.compare_digest(_p, VIEW_PASS):
                    _role = ROLE_VIEW
                if _role:
                    _LOGIN_FAILS.pop(ip, None)
                    tok = make_token(_role)
                    vpp_log.log_audit("login", user=_u, ip=ip, result="success")
                    self._send({"ok": True, "token": tok, "user": _u, "role": _role},
                               cookie="vpp_auth=%s; Path=/; Max-Age=%d; SameSite=Lax; HttpOnly" % (tok, _TOKEN_TTL))
                else:
                    _LOGIN_FAILS[ip] = (c + 1, time.time())
                    vpp_log.log_audit("login", user=req.get("username"), ip=ip, result="fail")
                    self._send({"ok": False, "msg": "用户名或密码错误"})
                return
            # 鉴权闸:除登录与投屏聚合扫描外,所有 POST 计算/导出接口需登录
            if p not in _ANON_POST and not self._auth_ok():
                self._send({"error": "unauthorized", "msg": "需要登录"}, 401); return
            # ── 解算工作台 · 算例台账(写) ─────────────────────────────
            # 走独立分支:这些是轻量 CRUD,绝不能进 heavy_call —— 那里带结果缓存,
            # 同参数的"删除"第二次会命中缓存直接返回成功而实际没执行。
            if p.startswith("/api/lab/"):
                _who = {ROLE_ADMIN: AUTH_USER, ROLE_VIEW: VIEW_USER}.get(self._role()) or ""
                try:
                    if p == "/api/lab/seed":
                        r = lab_store.seed(req.get("algo") or "", req.get("groups") or [], req.get("cases") or [])
                    elif p == "/api/lab/case/save":
                        r = lab_store.case_save(req, _who)
                    elif p == "/api/lab/case/copy":
                        r = lab_store.case_copy(int(req.get("id") or 0), _who, req.get("name"))
                    elif p == "/api/lab/case/delete":
                        r = lab_store.case_delete(int(req.get("id") or 0))
                    elif p == "/api/lab/case/publish":
                        r = lab_store.case_publish(int(req.get("id") or 0), req.get("pub"))
                    elif p == "/api/lab/group/save":
                        r = lab_store.group_save(req.get("algo") or "", req.get("name") or "",
                                                 req.get("parent") or "", req.get("id"))
                    elif p == "/api/lab/group/delete":
                        r = lab_store.group_delete(req.get("algo") or "", int(req.get("id") or 0))
                    elif p == "/api/lab/run/archive":
                        r = lab_store.run_archive(req, _who)
                    elif p == "/api/lab/ds/save":
                        r = lab_store.ds_save(req, _who)
                    elif p == "/api/lab/ds/delete":
                        r = lab_store.ds_delete(int(req.get("id") or 0))
                    else:
                        self._send({"error": "not found", "path": p}, 404); return
                except ValueError as ve:
                    self._send({"ok": False, "msg": str(ve)}, 400); return
                if p != "/api/lab/seed":
                    vpp_log.log_audit("lab", user=_who, ip=self.client_address[0],
                                      result="%s id=%s" % (p.rsplit("/", 1)[-1], r.get("id", req.get("id"))))
                self._send(r); return
            # 计算端点每 IP 限流(抗 DoS):缓存命中不消耗,真重算受 _HEAVY_SEM 并发 + 此处速率双重保护
            if p.startswith("/api/sim/") and p not in ("/api/sim/health", "/api/sim/meta", "/api/sim/scene_table", "/api/sim/pool_compact", "/api/sim/cache",
                    "/api/sim/dashboard", "/api/sim/weather") and not _compute_rate_ok(self.client_address[0]):
                self._send({"error": "rate_limited", "msg": "计算请求过于频繁，请稍后再试"}, 429); return
            if p == "/api/sim/report_pdf":
                pdf, err = report_pdf(req)
                if err:
                    self._send({"error": err}, 501); return
                self.send_response(200)
                self.send_header("Content-Type", "application/pdf")
                self.send_header("Content-Disposition", 'attachment; filename="vpp_sim_report.pdf"')
                self._sec()
                self.send_header("Content-Length", str(len(pdf)))
                self.end_headers()
                self.wfile.write(pdf)
                return
            fn = {"/api/sim/evaluate": evaluate, "/api/sim/preview": preview, "/api/sim/report": report,
                  "/api/sim/scan": scan, "/api/sim/sweep": sweep, "/api/sim/compare": compare,
                  "/api/sim/solve": solve}.get(p)
            if fn: self._send(heavy_call(p, fn, req))   # 结果缓存+并发限流,抗高并发
            else: self._send({"error": "not found", "path": p}, 404)
        except Exception as e:
            vpp_log.log_error(self.path, e, ip=self.client_address[0]); self._send({"error": str(e)}, 500)


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    request_queue_size = 256   # 提高 accept 积压上限,防高并发瞬时连接被拒/重置
    allow_reuse_address = True


if __name__ == "__main__":
    print("[sim-api] 加载资源池 ...", flush=True)
    try:
        n = len(load_pool())
        print("[sim-api] 资源池就绪：%d 户（ClickHouse %s/%s）" % (n, CH_HOST, CH_DB), flush=True)
    except Exception as e:
        print("[sim-api] 警告：资源池加载失败：%s（请确认能连到 ClickHouse）" % e, flush=True)
    _boot_mask()
    print("[sim-api] 前端静态目录：%s" % FRONTEND_DIR, flush=True)
    try:
        start_snapshot()   # 启动 15 分钟快照预计算(内存+中间表)，页面打开即秒显
        print("[sim-api] 快照预计算已启动：每 %d 秒刷新，中间表 %s.%s" % (SNAP_REFRESH, CH_DB, SNAP_TABLE), flush=True)
    except Exception as e:
        print("[sim-api] 快照预计算启动失败(忽略，端点回退实时算)：%s" % e, flush=True)
    print("[sim-api] B/S 服务监听 http://0.0.0.0:%d  → 浏览器打开根路径即原型，/api/* 为接口" % PORT, flush=True)
    Server(("0.0.0.0", PORT), Handler).serve_forever()  # nosec B104 - 服务端本意监听,暴露面由部署/防火墙控制
