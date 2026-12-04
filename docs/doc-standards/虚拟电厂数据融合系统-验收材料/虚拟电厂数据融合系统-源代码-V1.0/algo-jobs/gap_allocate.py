#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""③C1 缺口最优分配(离线版,不碰现网求解主流程)。
对比两种满足缺口的分配:
  ① 铭牌优先(现行口径近似):按 dws_adjustable_scenario_user 去重容量(greatest(peak,dr,maint))降序累计;
  ② firm 优先(置信,本迭代):按 CBL P10 firm 容量降序累计——只用"可靠可兑现"的容量满足缺口。
暴露「铭牌高估」:铭牌选中的那批户,其 firm(可靠)覆盖往往低于缺口 → 实际可能不达标。
并出边际曲线(累计 firm vs 户数)。结果写 vpp_algo_params(module='gap_allocation')。无第三方依赖。"""
import json, urllib.request, urllib.parse, os, datetime

CH = os.environ.get("CH_URL", "http://127.0.0.1:8123")
DB = os.environ.get("CH_DB", "zhejiang_vpp_data")
USER = os.environ.get("CH_USER", ""); PASS = os.environ.get("CH_PASS", "")
LOG = os.environ.get("GA_LOG", "/opt/vpp_algo/gap_allocate.log")
REPORT_ONLY = os.environ.get("GA_REPORT_ONLY", "") == "1"
GAPS = [float(x) for x in os.environ.get("GA_GAPS", "300,500,800,1000").split(",")]  # 万千瓦

def q(sql):
    qs = urllib.parse.urlencode({"database": DB, "user": USER, "password": PASS})
    return urllib.request.urlopen(urllib.request.Request(CH + "/?" + qs, data=sql.encode()), timeout=120).read().decode()

def rows(sql):
    return [json.loads(l) for l in q(sql + " FORMAT JSONEachRow").splitlines() if l.strip()]

def log(m):
    line = "[%s] %s" % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), m); print(line)
    try:
        with open(LOG, "a") as f: f.write(line + "\n")
    except Exception: pass

def alloc(users, capkey, gap_kw):
    """按 capkey 降序累计到 gap_kw(kW)。返回 选中户数, 累计该容量, 选中用户集。"""
    s = sorted(users, key=lambda u: -u[capkey])
    acc = 0.0; sel = []
    for u in s:
        if acc >= gap_kw: break
        sel.append(u["un"]); acc += u[capkey]
    return len(sel), acc, set(sel)

def main():
    t0 = datetime.datetime.now()
    # firm(P10)每户
    fp = rows("SELECT params FROM vpp_algo_params WHERE module='adjustable_user_firm' ORDER BY version DESC LIMIT 1")
    if not fp: log("缺 adjustable_user_firm,先跑 cbl_potential.py"); return
    firm = {u: kw for u, kw in json.loads(fp[0]["params"])["users_firm"]}
    # 铭牌去重容量每户
    nm = {}
    for r in rows("SELECT user_no un, greatest(toFloat64(cap_base_peak),toFloat64(cap_base_dr),toFloat64(cap_base_maint)) cap FROM dws_adjustable_scenario_user"):
        c = float(r["cap"]);
        if c > nm.get(r["un"], 0.0): nm[r["un"]] = c
    users = [{"un": u, "firm": firm.get(u, 0.0), "nameplate": nm.get(u, 0.0)} for u in set(firm) | set(nm)]
    tot_firm = sum(u["firm"] for u in users) / 1e4; tot_nm = sum(u["nameplate"] for u in users) / 1e4
    log("用户池 %d · 铭牌合计 %.1f 万kW · firm合计 %.1f 万kW(可靠率 %.0f%%)"
        % (len(users), tot_nm, tot_firm, tot_firm / tot_nm * 100 if tot_nm else 0))
    results = []
    for g in GAPS:
        gkw = g * 1e4
        n_nm, served_nm, sel_nm = alloc(users, "nameplate", gkw)
        n_fm, served_fm, sel_fm = alloc(users, "firm", gkw)
        # 铭牌选中户的真实 firm 覆盖(可靠兑现)
        firm_of_nm = sum(firm.get(u, 0.0) for u in sel_nm) / 1e4
        cover = min(1.0, firm_of_nm / g) if g > 0 else 1.0
        results.append({"gap_wan": g, "nameplate": {"users": n_nm, "served_wan": round(served_nm/1e4,1)},
                        "firm": {"users": n_fm, "served_wan": round(served_fm/1e4,1) if served_fm < gkw else g,
                                 "satisfiable": served_fm >= gkw},
                        "nameplate_real_firm_wan": round(firm_of_nm, 1), "nameplate_real_cover_pct": round(cover*100, 1)})
    lib = {"method": "firm(CBL P10)优先 vs 铭牌优先 缺口分配", "pool": len(users),
           "total_nameplate_wan": round(tot_nm, 1), "total_firm_wan": round(tot_firm, 1),
           "by_gap": results, "built_at": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")}
    if not REPORT_ONLY:
        rr = rows("SELECT version FROM vpp_algo_params WHERE module='gap_allocation' ORDER BY version DESC LIMIT 1")
        vv = (int(rr[0]["version"]) + 1) if rr else 1
        q("INSERT INTO vpp_algo_params (module,params,metric,version) FORMAT JSONEachRow\n" +
          json.dumps({"module": "gap_allocation", "params": json.dumps(lib, ensure_ascii=False),
                      "metric": round(tot_firm, 2), "version": vv}, ensure_ascii=False))
        log("写库 gap_allocation v%d" % vv)
    log("=== 缺口分配:firm 优先 vs 铭牌优先(%ds)===" % (datetime.datetime.now()-t0).seconds)
    for r in results:
        log("  缺口%4.0f万kW: 铭牌选%4d户(报满%.0f) 但真实firm仅%.0f万kW=%.0f%%可靠%s | firm优先需%4d户%s"
            % (r["gap_wan"], r["nameplate"]["users"], r["gap_wan"], r["nameplate_real_firm_wan"],
               r["nameplate_real_cover_pct"], "⚠未达标" if r["nameplate_real_cover_pct"]<100 else "✓",
               r["firm"]["users"], "" if r["firm"]["satisfiable"] else "(firm不足,缺口超总可靠容量)"))

if __name__ == "__main__":
    main()
