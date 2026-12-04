#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""①A3 超短期 15min–4h 在线残差校正 · 离线拟合+验证。
残差 r_t = 实测_t - 日前基线_t(基线=该scope预测权重 w1*昨日+w2*周均)。
在线模型:AR(1) 持续衰减——未来 k 步残差 r̂[+k]=φ^k·r_now,超短预测=基线+r̂。
φ=残差日内滞后1自相关(OLS过原点,clamp 0..0.985)。按 scope 拟合并**验证**:
对 cur=24..88,比 base+φ^k·r_cur 与 纯base 在 h=1/4/16 步的 WAPE,看提升。
结果写 vpp_algo_params(module='ultrashort':各scope φ + 提升)。供后端 /api/forecast/ultrashort 在线消费。无第三方依赖。"""
import json, urllib.request, urllib.parse, os, datetime

CH = os.environ.get("CH_URL", "http://127.0.0.1:8123")
DB = os.environ.get("CH_DB", "zhejiang_vpp_data")
USER = os.environ.get("CH_USER", ""); PASS = os.environ.get("CH_PASS", "")
NDAYS = int(os.environ.get("US_NDAYS", "14"))
LOG = os.environ.get("US_LOG", "/opt/vpp_algo/ultrashort.log")
REPORT_ONLY = os.environ.get("US_REPORT_ONLY", "") == "1"

def q(sql):
    qs = urllib.parse.urlencode({"database": DB, "user": USER, "password": PASS})
    return urllib.request.urlopen(urllib.request.Request(CH + "/?" + qs, data=sql.encode()), timeout=150).read().decode()

def rows(sql):
    return [json.loads(l) for l in q(sql + " FORMAT JSONEachRow").splitlines() if l.strip()]

def log(m):
    line = "[%s] %s" % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), m); print(line)
    try:
        with open(LOG, "a") as f: f.write(line + "\n")
    except Exception: pass

LEVELS = [  # (module前缀, scope键表达式, 表)
    ("forecast", "''", "ads_province_15min"),
    ("forecast@city:", "city", "ads_province_city_15min"),
    ("forecast@industry:", "industry", "ads_industry_province_15min"),
]

def get_weights():
    w = {}
    for r in rows("SELECT module, params FROM vpp_algo_params WHERE module LIKE 'forecast%' ORDER BY version DESC LIMIT 1 BY module"):
        try:
            p = json.loads(r["params"]); w[r["module"]] = (float(p.get("w_prevday", 0.4)), float(p.get("w_weekavg", 0.6)))
        except Exception: pass
    return w

def load_days(keyexpr, table):
    sql = ("SELECT %s AS k, toString(data_date) d, time_point tp, "
           "  sum(current_load) cur, sum(prev_day_current_load) pd, sum(this_week_avg_load) wa "
           "FROM %s WHERE data_date >= today()-%d GROUP BY k,d,tp HAVING cur>0" % (keyexpr, table, NDAYS))
    by = {}
    for r in rows(sql):
        by.setdefault((r["k"], r["d"]), []).append((int(r["tp"]), float(r["cur"]), float(r["pd"]), float(r["wa"])))
    return by

def main():
    t0 = datetime.datetime.now()
    W = get_weights()
    HSTEPS = [1, 4, 16]  # 15min / 1h / 4h
    scope_phi = {}
    agg = {h: [0.0, 0.0, 0.0] for h in HSTEPS}  # h -> [sum_base_wape, sum_corr_wape, n]
    nscope = 0
    for prefix, keyexpr, table in LEVELS:
        by = load_days(keyexpr, table)
        # 按 scope 聚合各天
        scopes = {}
        for (k, d), pts in by.items():
            scopes.setdefault(k, []).append(sorted(pts))
        for k, days in scopes.items():
            mod = "forecast" if prefix == "forecast" else (prefix + str(k))
            w1, w2 = W.get(mod, W.get("forecast", (0.4, 0.6)))
            # 残差序列(按天)
            resid_days = []
            for pts in days:
                if len(pts) < 90: continue
                cur = [p[1] for p in pts]; base = [w1 * p[2] + w2 * p[3] for p in pts]
                r = [cur[i] - base[i] for i in range(len(pts))]
                resid_days.append((cur, base, r))
            if len(resid_days) < 3: continue
            # φ = 日内 OLS 过原点 自相关
            num = den = 0.0
            for _, _, r in resid_days:
                for i in range(len(r) - 1): num += r[i] * r[i + 1]; den += r[i] * r[i]
            phi = max(0.0, min(0.985, num / den)) if den > 0 else 0.0
            scope_phi[mod] = round(phi, 4); nscope += 1
            # 验证:cur 24..88,预测 h 步
            for cur_arr, base_arr, r in resid_days:
                n = len(r)
                for cur in range(24, min(89, n - 16)):
                    rc = r[cur]
                    for h in HSTEPS:
                        t = cur + h
                        if t >= n: continue
                        act = cur_arr[t]
                        if act <= 0: continue
                        pred_base = base_arr[t]
                        pred_corr = base_arr[t] + (phi ** h) * rc
                        agg[h][0] += abs(pred_base - act) / act
                        agg[h][1] += abs(pred_corr - act) / act
                        agg[h][2] += 1
    lib = {"desc": "超短期残差 AR(1) 衰减:超短预测=日前基线+φ^k·r_now", "n_scopes": nscope,
           "scope_phi": scope_phi, "horizons": {}, "built_at": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")}
    for h in HSTEPS:
        n = agg[h][2] or 1
        bw = agg[h][0] / n * 100; cw = agg[h][1] / n * 100
        lib["horizons"]["h%d" % h] = {"base_wape": round(bw, 3), "corr_wape": round(cw, 3), "gain_pp": round(bw - cw, 3), "n": int(agg[h][2])}
    if not REPORT_ONLY:
        rr = rows("SELECT version FROM vpp_algo_params WHERE module='ultrashort' ORDER BY version DESC LIMIT 1")
        vv = (int(rr[0]["version"]) + 1) if rr else 1
        q("INSERT INTO vpp_algo_params (module,params,metric,version) FORMAT JSONEachRow\n" +
          json.dumps({"module": "ultrashort", "params": json.dumps(lib, ensure_ascii=False),
                      "metric": lib["horizons"]["h4"]["gain_pp"], "version": vv}, ensure_ascii=False))
        log("写库 ultrashort v%d" % vv)
    log("=== A3 超短期校正验证(%d scope,%ds)===" % (nscope, (datetime.datetime.now()-t0).seconds))
    for h in HSTEPS:
        H = lib["horizons"]["h%d" % h]
        log("  +%2d步(%s): 纯基线WAPE %.2f%% → 校正后 %.2f%%(降 %.2f pp)"
            % (h, {1: "15min", 4: "1h", 16: "4h"}[h], H["base_wape"], H["corr_wape"], H["gain_pp"]))
    pv = scope_phi.get("forecast")
    log("  省级 φ=%.3f(越大残差越持续);各 scope φ 已存库供后端在线用" % (pv if pv else 0))

if __name__ == "__main__":
    main()
