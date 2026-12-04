#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""①A2 日类型相似日(v1:工作日/周末)。
现行预测全局一套权重;周末的"昨日"是周五(工作日)→错配。本迭代按 (scope × 日类型) 分参:
日类型由星期判(dow∈6,7=周末,否则工作日;节假日待 2026 日历补齐再加)。WAPE 网格全在 CH 内 sumForEach 算。
验证:周末样本下,用「周末专属权重」vs「全局权重」的 WAPE 提升。仅当周末专属更优才写 forecast@<scope>@dt:weekend。
凭据 EnvironmentFile。无第三方依赖。"""
import json, urllib.request, urllib.parse, os, datetime

CH = os.environ.get("CH_URL", "http://127.0.0.1:8123")
DB = os.environ.get("CH_DB", "zhejiang_vpp_data")
USER = os.environ.get("CH_USER", ""); PASS = os.environ.get("CH_PASS", "")
NDAYS = int(os.environ.get("DT_NDAYS", "35"))
GN = 66
LOG = os.environ.get("DT_LOG", "/opt/vpp_algo/daytype.log")
REPORT_ONLY = os.environ.get("DT_REPORT_ONLY", "") == "1"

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

LEVELS = [("forecast", "''", "ads_province_15min"),
          ("forecast@city:", "city", "ads_province_city_15min"),
          ("forecast@industry:", "industry", "ads_industry_province_15min")]

def fit_level(keyexpr, table):
    # 真实 2023-01 ~ 2025-06(节假日表覆盖段),join ods_holidays_data 出 3 类日型:
    # workday=1→工作日;workday=0且有名→节假日;workday=0无名→周末。
    sql = ("WITH arrayMap(i -> i*0.02, range(0,%d)) AS G "
           "SELECT k, dt, sumForEach(arrayMap(w -> abs(w*pd + (1-w)*wa - cur), G)) num_by_w, sum(cur) den "
           "FROM (SELECT %s AS k, "
           "        multiIf(h.workday=1,'workday', h.name!='','holiday', toDayOfWeek(t.data_date) IN (6,7),'weekend','workday') dt, "
           "        t.data_date d, t.time_point tp, "
           "        sum(t.current_load) cur, sum(t.prev_day_current_load) pd, sum(t.this_week_avg_load) wa "
           "      FROM %s t LEFT JOIN ods_holidays_data h ON h.data_date=t.data_date "
           "      WHERE t.data_date BETWEEN '2023-01-08' AND '2025-06-02' "
           "      GROUP BY k,dt,d,tp HAVING cur>0 AND pd>0 AND wa>0) "
           "GROUP BY k,dt HAVING den>0 AND count()>=96" % (GN, keyexpr, table))
    return rows(sql)

def best(nbw, den):
    wapes = [n/den*100.0 for n in nbw]
    bi = min(range(len(wapes)), key=lambda i: wapes[i])
    return round(bi*0.02, 2), round(wapes[bi], 3), wapes

def main():
    t0 = datetime.datetime.now()
    wrote = 0
    SPECIAL = ["holiday", "weekend"]
    gain = {dt: [0.0, 0.0, 0, 0] for dt in SPECIAL}  # wape_global, wape_dt, n_scope, n_improved
    samples = {dt: [] for dt in SPECIAL}
    for prefix, keyexpr, table in LEVELS:
        data = fit_level(keyexpr, table)
        byk = {}
        for r in data:
            byk.setdefault(r["k"], {})[r["dt"]] = ([float(x) for x in r["num_by_w"]], float(r["den"]))
        for k, dts in byk.items():
            # 全局(三类合并)最优权重
            gden = sum(v[1] for v in dts.values())
            if gden <= 0: continue
            gnbw = [sum(dts[d][0][i] for d in dts) for i in range(GN)]
            gw, _gwape, _ = best(gnbw, gden)
            gi = int(round(gw/0.02))
            for dt in SPECIAL:
                if dt not in dts: continue
                snbw, sden = dts[dt]
                sw, swape, _ = best(snbw, sden)
                sg = round(snbw[gi]/sden*100.0, 3)  # 该日型样本下用全局权重的 WAPE
                gain[dt][0] += sg; gain[dt][1] += swape; gain[dt][2] += 1
                module = ("forecast" if prefix == "forecast" else (prefix + str(k))) + "@dt:" + dt
                if swape < sg - 1e-6:
                    gain[dt][3] += 1
                    if not REPORT_ONLY:
                        params = {"w_prevday": sw, "w_weekavg": round(1.0-sw, 2), "band_pct": 0.03, "band_div": 0.5}
                        rr = rows("SELECT version FROM vpp_algo_params WHERE module='%s' ORDER BY version DESC LIMIT 1" % module.replace("'", "''"))
                        vv = (int(rr[0]["version"]) + 1) if rr else 1
                        q("INSERT INTO vpp_algo_params (module,params,metric,version) FORMAT JSONEachRow\n" +
                          json.dumps({"module": module, "params": json.dumps(params, ensure_ascii=False),
                                      "metric": swape, "version": vv}, ensure_ascii=False))
                        wrote += 1
                    if len(samples[dt]) < 10:
                        nm = ("省" if prefix == "forecast" else str(k))[:14]
                        samples[dt].append((nm, sg, swape, sw))
    log("=== A2 日类型分参(真实2023-2025,%ds)· 写库 %d ===" % ((datetime.datetime.now()-t0).seconds, wrote))
    for dt in SPECIAL:
        g = gain[dt]; n = g[2] or 1
        log("【%s】%d scope · 平均WAPE 全局%.3f→专属%.3f(降%.3f pp)· 改善 %d" % (
            {"holiday": "节假日", "weekend": "周末"}[dt], g[2], g[0]/n, g[1]/n, (g[0]-g[1])/n, g[3]))
        for nm, sg, sw_, w in samples[dt]:
            log("    %-14s %.2f→%.2f  w_prevday=%.2f" % (nm, sg, sw_, w))

if __name__ == "__main__":
    main()
