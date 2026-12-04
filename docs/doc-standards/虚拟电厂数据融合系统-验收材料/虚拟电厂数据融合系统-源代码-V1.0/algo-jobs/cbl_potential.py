#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""②B1 可调响应基线(CBL)+ B2 置信区间。
对每个削峰/填谷调控事件,用「非事件日同时段」反事实基线(Customer Baseline Load)估真实响应量:
  削峰响应 = 基线 - 事件中实际;填谷响应 = 实际 - 基线。
基线 = 该用户在**非事件日**的 96 点平均负荷曲线(CH 内 avg 聚合),取事件窗口覆盖的时段均值。
按 (用户, plan_type) 聚合出 可调潜力中位数 + P10/P90 区间。结果写 vpp_algo_params(module='adjustable_cbl'):
省级各 plan_type 的真实响应总量与区间,并与现行静态容量对比。无第三方依赖。"""
import json, urllib.request, urllib.parse, os, datetime, statistics

CH = os.environ.get("CH_URL", "http://127.0.0.1:8123")
DB = os.environ.get("CH_DB", "zhejiang_vpp_data")
USER = os.environ.get("CH_USER", ""); PASS = os.environ.get("CH_PASS", "")
LOG = os.environ.get("CBL_LOG", "/opt/vpp_algo/cbl_potential.log")
REPORT_ONLY = os.environ.get("CBL_REPORT_ONLY", "") == "1"
SLOTS = ["min%02d%02d" % (h, m) for h in range(24) for m in (0, 15, 30, 45)]  # 96 列

def q(sql):
    qs = urllib.parse.urlencode({"database": DB, "user": USER, "password": PASS})
    return urllib.request.urlopen(urllib.request.Request(CH + "/?" + qs, data=sql.encode()), timeout=180).read().decode()

def rows(sql):
    return [json.loads(l) for l in q(sql + " FORMAT JSONEachRow").splitlines() if l.strip()]

def log(m):
    line = "[%s] %s" % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), m); print(line)
    try:
        with open(LOG, "a") as f: f.write(line + "\n")
    except Exception: pass

def load_profiles():
    """每用户非事件日的 96 点平均负荷(kW)。排除该用户有调控事件的日期。"""
    avgcols = ", ".join("avg(toFloat64(%s)) %s" % (c, c) for c in SLOTS)
    sql = ("SELECT user_no un, %s FROM ods_load_data "
           "WHERE (user_no, data_date) NOT IN (SELECT user_no, data_date FROM ods_adjustable_capacity) "
           "GROUP BY user_no" % avgcols)
    prof = {}
    for r in rows(sql):
        prof[r["un"]] = [float(r[c]) for c in SLOTS]
    return prof

def load_events():
    sql = ("SELECT user_no un, plan_type pt, adjust_type adj, toFloat64(actual_load_kw) akw, "
           "  toUInt16(substring(plan_start_time,12,2))*4 + intDiv(toUInt16(substring(plan_start_time,15,2)),15) AS s0, "
           "  toUInt16(substring(plan_end_time,12,2))*4 + intDiv(toUInt16(substring(plan_end_time,15,2)),15) AS s1 "
           "FROM ods_adjustable_capacity WHERE actual_load_kw > 0")
    return rows(sql)

def main():
    t0 = datetime.datetime.now()
    prof = load_profiles(); log("载入 %d 用户非事件日基线曲线" % len(prof))
    evs = load_events(); log("载入 %d 条有效事件" % len(evs))
    # 按 plan_type 聚响应量;同时按 (user,plan) 收集做潜力分布
    by_plan = {}             # plan_type -> list of 事件响应kw
    by_userplan = {}         # (user,plan) -> list of 事件响应kw
    matched = skipped = 0
    for e in evs:
        un = e["un"]; p = prof.get(un)
        if not p: skipped += 1; continue
        s0 = int(e["s0"]); s1 = int(e["s1"])
        if s1 <= s0: s1 = min(96, s0 + 1)
        s0 = max(0, min(95, s0)); s1 = max(s0 + 1, min(96, s1))
        base = sum(p[s0:s1]) / (s1 - s0)        # 窗口内基线均值 kW
        act = float(e["akw"])
        adj = e.get("adj") or ""
        resp = (base - act) if ("削峰" in adj or "填谷" not in adj) else (act - base)
        # 仅计正响应(削峰确实降了/填谷确实升了);异常负值置 0
        resp = max(0.0, resp)
        pt = e["pt"]
        by_plan.setdefault(pt, []).append(resp)
        by_userplan.setdefault((un, pt), []).append(resp)
        matched += 1
    log("匹配 %d 事件,跳过 %d(无基线)" % (matched, skipped))
    # 省级 plan_type 汇总:真实响应总量(各用户中位响应 × 户,万千瓦)+ 区间
    plan_summary = []
    user_potential = {}      # (user,plan) -> {p50,p10,p90,n}
    for (un, pt), rs in by_userplan.items():
        rs2 = sorted(rs)
        p50 = statistics.median(rs2)
        p10 = rs2[max(0, int(len(rs2) * 0.1))]; p90 = rs2[min(len(rs2) - 1, int(len(rs2) * 0.9))]
        user_potential[(un, pt)] = {"p50": p50, "p10": p10, "p90": p90, "n": len(rs2)}
    for pt in by_plan:
        ups = [(k, v) for k, v in user_potential.items() if k[1] == pt]
        tot_p50 = sum(v["p50"] for _, v in ups) / 1e4   # 万千瓦
        tot_p10 = sum(v["p10"] for _, v in ups) / 1e4
        tot_p90 = sum(v["p90"] for _, v in ups) / 1e4
        plan_summary.append({"plan_type": pt, "users": len(ups), "events": len(by_plan[pt]),
                             "potential_p50_wan": round(tot_p50, 2), "p10_wan": round(tot_p10, 2),
                             "p90_wan": round(tot_p90, 2)})
    plan_summary.sort(key=lambda x: -x["potential_p50_wan"])
    # B3 协同去重:一户同窗口不能多方案并计 → 每户取其各方案 P50 响应的最大值,求和=净可调(万千瓦)。
    user_max = {}
    for (un, pt), v in user_potential.items():
        if v["p50"] > user_max.get(un, 0.0): user_max[un] = v["p50"]
    net_dedup_wan = round(sum(user_max.values()) / 1e4, 2)
    # 每户 firm 容量(P10,可靠可兑现)= 该户各方案 P10 的最大值。供 ③C1 缺口最优分配用。
    user_firm = {}
    for (un, pt), v in user_potential.items():
        if v["p10"] > user_firm.get(un, 0.0): user_firm[un] = v["p10"]
    firm_sorted = sorted(([un, round(kw, 2)] for un, kw in user_firm.items() if kw > 0), key=lambda x: -x[1])
    if not REPORT_ONLY:
        rr = rows("SELECT version FROM vpp_algo_params WHERE module='adjustable_user_firm' ORDER BY version DESC LIMIT 1")
        vv = (int(rr[0]["version"]) + 1) if rr else 1
        firm_lib = {"desc": "每户 firm 可调容量(kW,CBL P10 去重)", "n": len(firm_sorted), "users_firm": firm_sorted}
        q("INSERT INTO vpp_algo_params (module,params,metric,version) FORMAT JSONEachRow\n" +
          json.dumps({"module": "adjustable_user_firm", "params": json.dumps(firm_lib, ensure_ascii=False),
                      "metric": round(sum(x[1] for x in firm_sorted) / 1e4, 2), "version": vv}, ensure_ascii=False))
        log("写库 adjustable_user_firm v%d(%d户,firm合计%.1f万kW)" % (vv, len(firm_sorted), sum(x[1] for x in firm_sorted) / 1e4))
    gross_wan = round(sum(s["potential_p50_wan"] for s in plan_summary), 2)
    log("B3 去重:毛可调 %.1f 万kW(各方案相加,重复计) → 净可调 %.1f 万kW(每户取最大,%d户)"
        % (gross_wan, net_dedup_wan, len(user_max)))
    lib = {"method": "CBL(非事件日同窗口反事实基线)", "n_users": len(prof), "n_events": matched,
           "plan_summary": plan_summary, "gross_potential_wan": gross_wan,
           "net_dedup_wan": net_dedup_wan, "dedup_users": len(user_max),
           "built_at": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")}
    if not REPORT_ONLY:
        r = rows("SELECT version FROM vpp_algo_params WHERE module='adjustable_cbl' ORDER BY version DESC LIMIT 1")
        ver = (int(r[0]["version"]) + 1) if r else 1
        body = json.dumps({"module": "adjustable_cbl", "params": json.dumps(lib, ensure_ascii=False),
                           "metric": round(sum(p["potential_p50_wan"] for p in plan_summary), 2), "version": ver}, ensure_ascii=False)
        q("INSERT INTO vpp_algo_params (module,params,metric,version) FORMAT JSONEachRow\n" + body)
        log("写库 adjustable_cbl v%d" % ver)
    log("=== CBL 可调潜力(真实响应,%ds)===" % (datetime.datetime.now() - t0).seconds)
    for s in plan_summary:
        log("  %-8s %4d户/%5d事件  P50 %.1f万kW  [P10 %.1f, P90 %.1f]"
            % (s["plan_type"], s["users"], s["events"], s["potential_p50_wan"], s["p10_wan"], s["p90_wan"]))

if __name__ == "__main__":
    main()
