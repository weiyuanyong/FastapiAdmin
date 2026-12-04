#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""分层负荷预测拟合器(Iteration 1)· CH 内算版。
对 省/市/县/行业 每个 scope,在 **ClickHouse 内** 一次性把整条 w1 网格的 WAPE 算出来
(约束 w2=1-w1 → pred=wa+w1*(pd-wa),幅值保持、L1诚实),只回传每 scope 的 66 元误差数组+分母,
Python 取 argmin。计算下推、回传极小,适配共用 CH。WAPE=Σ|实-预|/Σ实(不被聚合误差抵消"奖励学昨日")。
结果按 scope 版本化写回 vpp_algo_params:
  省→module='forecast'(后端原样消费);市/县/行业→'forecast@city:名'/'forecast@county:名'/'forecast@industry:名'。
凭据由 EnvironmentFile(/opt/vpp_algo/.ch_algo.env)注入。无第三方依赖。"""
import json, urllib.request, urllib.parse, os, datetime

CH = os.environ.get("CH_URL", "http://127.0.0.1:8123")
DB = os.environ.get("CH_DB", "zhejiang_vpp_data")
USER = os.environ.get("CH_USER", "")
PASS = os.environ.get("CH_PASS", "")
NDAYS = int(os.environ.get("FH_NDAYS", "14"))
GN = 66                      # w1 网格点数:0,0.02,...,1.30
LOG = os.environ.get("FH_LOG", "/opt/vpp_algo/forecast_hier.log")
REPORT_ONLY = os.environ.get("FH_REPORT_ONLY", "") == "1"

def q(sql):
    qs = urllib.parse.urlencode({"database": DB, "user": USER, "password": PASS})
    return urllib.request.urlopen(urllib.request.Request(CH + "/?" + qs, data=sql.encode()), timeout=180).read().decode()

def rows(sql):
    return [json.loads(l) for l in q(sql + " FORMAT JSONEachRow").splitlines() if l.strip()]

def log(msg):
    line = "[%s] %s" % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), msg)
    print(line)
    try:
        with open(LOG, "a") as f: f.write(line + "\n")
    except Exception: pass

LEVELS = [  # (level, module前缀, scope键表达式, 表)
    ("province", "forecast",           "''",       "ads_province_15min"),
    ("city",     "forecast@city:",     "city",     "ads_province_city_15min"),
    ("county",   "forecast@county:",   "county",   "ads_province_city_county_15min"),
    ("industry", "forecast@industry:", "industry", "ads_industry_province_15min"),
]

def fit_level(keyexpr, table):
    """一条 SQL:CH 内 sumForEach 把每个 w1 的 Σ|误差| 与基线一起算好,每 scope 一行。"""
    sql = (
        "WITH arrayMap(i -> i*0.02, range(0,%d)) AS G "
        "SELECT k, "
        "  sumForEach(arrayMap(w -> abs(w*pd + (1-w)*wa - cur), G)) AS num_by_w, "
        "  sum(cur) AS den, "
        "  sum(abs(0.6*pd + 0.4*wa - cur)) AS base_num, "
        "  quantile(0.8)(abs(0.6*pd + 0.4*wa - cur)/cur) AS band "
        "FROM ( "
        "  SELECT %s AS k, data_date d, time_point tp, "
        "    sum(current_load) cur, sum(prev_day_current_load) pd, sum(this_week_avg_load) wa "
        "  FROM %s WHERE data_date >= today()-%d "
        "  GROUP BY k,d,tp HAVING cur>0 AND pd>0 AND wa>0 ) "
        "GROUP BY k HAVING den>0 AND count()>=96" % (GN, keyexpr, table, NDAYS))
    return rows(sql)

def cur_ver(module):
    r = rows("SELECT version FROM vpp_algo_params WHERE module='%s' ORDER BY version DESC LIMIT 1" % module.replace("'", "''"))
    return int(r[0]["version"]) if r else 0

def write_params(module, params, metric, version):
    body = json.dumps({"module": module, "params": json.dumps(params, ensure_ascii=False),
                       "metric": round(metric, 4), "version": version}, ensure_ascii=False)
    q("INSERT INTO vpp_algo_params (module,params,metric,version) FORMAT JSONEachRow\n" + body)

def main():
    t0 = datetime.datetime.now()
    tot = improved = wrote = 0
    agg_base = agg_opt = 0.0
    report = []
    for level, prefix, keyexpr, table in LEVELS:
        data = fit_level(keyexpr, table)
        log("%s: %d 个 scope" % (level, len(data)))
        for r in data:
            den = float(r["den"]);
            if den <= 0: continue
            nbw = [float(x) for x in r["num_by_w"]]
            wapes = [n / den * 100.0 for n in nbw]
            bi = min(range(len(wapes)), key=lambda i: wapes[i])
            w1 = round(bi * 0.02, 2); w2 = round(1.0 - w1, 2)
            wopt = round(wapes[bi], 3); base = round(float(r["base_num"]) / den * 100.0, 3)
            band = max(0.01, round(float(r["band"]), 4))
            params = {"w_prevday": w1, "w_weekavg": w2, "band_pct": band, "band_div": 0.5}
            module = "forecast" if level == "province" else (prefix + str(r["k"]))
            tot += 1; agg_base += base; agg_opt += wopt
            if wopt < base - 1e-6: improved += 1
            if level in ("province",) or len(report) < 22:
                report.append((level, str(r["k"])[:14], base, wopt, w1, w2))
            if not REPORT_ONLY:
                write_params(module, params, wopt, cur_ver(module) + 1); wrote += 1
    if tot:
        log("=== 汇总:%d scope · 平均WAPE 基线0.6/0.4 %.3f → 分层优化 %.3f(降 %.3f)· 改善 %d/%d · 写库 %d · %ds ==="
            % (tot, agg_base/tot, agg_opt/tot, (agg_base-agg_opt)/tot, improved, tot, wrote, (datetime.datetime.now()-t0).seconds))
    for lvl, k, base, w, w1, w2 in report:
        log("  %-9s %-14s WAPE %.2f→%.2f  w=%.2f/%.2f" % (lvl, k, base, w, w1, w2))

if __name__ == "__main__":
    main()
