#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""每小时算法迭代优化器:读 CH 历史 → 优化 负荷预测/可调预测 参数 → 写回 CH vpp_algo_params(版本+1)。
- forecast:2D 网格搜 w_prevday/w_weekavg 最小化 MAPE;band 由残差分位定。仅当 MAPE 改善才升级。
- adjustable:由近 N 天归一化日负荷形态推导 peak_w(峰时高)/valley_w(谷时高),使削峰/填谷对齐真实峰谷。
无第三方依赖(urllib)。日志写 tools/algo_opt_history.log。"""
import json, urllib.request, urllib.parse, datetime, os, sys

# P0(2026-06-29):统一到现网库 zhejiang_vpp_data + 走 CH 写账号(加固后必须带凭据)。
# 凭据由 systemd EnvironmentFile=/opt/vpp_algo/.ch_algo.env 注入(CH_URL/CH_DB/CH_USER/CH_PASS)。
CH = os.environ.get("CH_URL", "http://127.0.0.1:8123")
DB = os.environ.get("CH_DB", "zhejiang_vpp_data")
USER = os.environ.get("CH_USER", "")
PASS = os.environ.get("CH_PASS", "")
NDAYS = 14
LOG = os.environ.get("ALGO_OPT_LOG", os.path.join(os.path.dirname(__file__), "algo_opt_history.log"))

def q(sql):
    qs = urllib.parse.urlencode({"database": DB, "user": USER, "password": PASS})
    req = urllib.request.Request(CH + "/?" + qs, data=sql.encode())
    return urllib.request.urlopen(req, timeout=40).read().decode()

def rows(sql):
    return [json.loads(l) for l in q(sql + " FORMAT JSONEachRow").splitlines() if l.strip()]

def num(x):
    try: return float(x)
    except: return 0.0

def log(msg):
    line = "[%s] %s" % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), msg)
    print(line)
    with open(LOG, "a") as f: f.write(line + "\n")

def cur_params(module):
    # 取「真·最新版本」(ORDER BY version DESC),避免 FINAL 在 ORDER BY(module,version) 下
    # 返回多版本行、r[0] 取到非最大版本 → 误增重复版本号。
    r = rows("SELECT params, metric, version FROM vpp_algo_params WHERE module='%s' ORDER BY version DESC LIMIT 1" % module)
    if not r: return None, 0.0, 0
    return json.loads(r[0]["params"]), num(r[0]["metric"]), int(r[0]["version"])

def write_params(module, params, metric, version):
    body = json.dumps({"module": module, "params": json.dumps(params, ensure_ascii=False),
                       "metric": round(metric, 4), "version": version}, ensure_ascii=False)
    q("INSERT INTO vpp_algo_params (module,params,metric,version) FORMAT JSONEachRow\n" + body)

# ---------- 取近 N 天省级 15min 历史 ----------
def load_hist():
    dates = [r["d"] for r in rows("SELECT DISTINCT toString(data_date) d FROM ads_province_15min ORDER BY d DESC LIMIT %d" % NDAYS)]
    if not dates: return [], []
    inlist = ",".join("'%s'" % d for d in dates)
    pts = rows("SELECT time_point, current_load cur, prev_day_current_load pd, this_week_avg_load wa "
               "FROM ads_province_15min WHERE data_date IN (%s) AND current_load>0 ORDER BY data_date,time_point" % inlist)
    return dates, pts

# ---------- 负荷预测优化:网格搜 w1/w2 最小化 MAPE ----------
def opt_forecast(pts):
    samples = [(num(p["cur"]), num(p["pd"]), num(p["wa"])) for p in pts if num(p["cur"]) > 0 and num(p["pd"]) > 0 and num(p["wa"]) > 0]
    if len(samples) < 50: return None
    def mape(w1, w2):
        s = 0.0
        for cur, pd, wa in samples:
            pred = w1 * pd + w2 * wa
            s += abs(pred - cur) / cur
        return s / len(samples) * 100.0
    best = None
    g = [i / 100.0 for i in range(0, 121, 4)]  # 0..1.2 step .04
    for w1 in g:
        for w2 in g:
            m = mape(w1, w2)
            if best is None or m < best[0]: best = (m, round(w1, 2), round(w2, 2))
    bm, bw1, bw2 = best
    # band:用最优权重的相对残差 80 分位
    errs = sorted(abs((bw1 * pd + bw2 * wa) - cur) / cur for cur, pd, wa in samples)
    band_pct = round(errs[int(len(errs) * 0.8)], 4)
    return {"w_prevday": bw1, "w_weekavg": bw2, "band_pct": max(0.01, band_pct), "band_div": 0.5}, round(bm, 3)

# ---------- 可调预测优化:由真实日负荷形态推导时段权重 ----------
def opt_adjustable(pts):
    hour_sum = [0.0] * 24; hour_n = [0] * 24
    for p in pts:
        tp = int(p["time_point"]); h = (tp // 4) % 24 if tp <= 96 else 0
        v = num(p["cur"])
        if v > 0: hour_sum[h] += v; hour_n[h] += 1
    shape = [hour_sum[h] / hour_n[h] if hour_n[h] else 0 for h in range(24)]
    lo, hi = min(shape), max(shape)
    rng = (hi - lo) or 1.0
    peak_w = [round(0.05 + 0.95 * (shape[h] - lo) / rng, 3) for h in range(24)]   # 峰时(高负荷)权重高
    valley_w = [round(0.05 + 0.95 * (hi - shape[h]) / rng, 3) for h in range(24)] # 谷时(低负荷)权重高
    peakiness = round((hi - lo) / (hi or 1) * 100, 2)  # 峰谷差率%作指标
    return {"peak_w": peak_w, "valley_w": valley_w, "maint_factor": 0.5}, peakiness

def main():
    dates, pts = load_hist()
    if not pts:
        log("无历史数据,跳过"); return
    log("载入 %d 天 / %d 点 历史" % (len(dates), len(pts)))
    # 负荷预测:已移交 forecast_hier.py(分层 WAPE 优化,省/市/县/行业各自分参),本脚本不再写 forecast,避免两者互相覆盖。
    log("forecast 由 forecast_hier 接管(分层WAPE),本脚本跳过")
    # 可调预测(随负荷形态滚动更新)
    adj = opt_adjustable(pts)
    if adj:
        params, peakiness = adj
        _, _, ver = cur_params("adjustable")
        write_params("adjustable", params, peakiness, ver + 1)
        log("adjustable 更新 v%d→v%d  峰谷差率 %.2f%%  时段权重已由真实负荷形态重算" % (ver, ver + 1, peakiness))

if __name__ == "__main__":
    main()
