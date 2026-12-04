#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""用户负荷形态聚类(④ Iteration 1)。
用 dws_user_feature_radar 的 6 维特征(规模/峰值/峰段=log10量纲 + 日内/日间平稳 + 周期性),
z-标准化后 K-means 聚成 K 个「典型负荷形态」原型。产出原型库(中心+规模+主导行业)写回
vpp_algo_params(module='user_clusters',DDL-free),作为分层下沉与长尾区间预测的底座。
每用户→原型 可由消费方按最近中心即时判定(本脚本也回报分布)。无第三方依赖,纯 Python K-means。"""
import json, urllib.request, urllib.parse, os, math, random, datetime

CH = os.environ.get("CH_URL", "http://127.0.0.1:8123")
DB = os.environ.get("CH_DB", "zhejiang_vpp_data")
USER = os.environ.get("CH_USER", ""); PASS = os.environ.get("CH_PASS", "")
K = int(os.environ.get("CL_K", "8")); ITERS = 40; RESTARTS = 6
LOG = os.environ.get("CL_LOG", "/opt/vpp_algo/cluster_users.log")
REPORT_ONLY = os.environ.get("CL_REPORT_ONLY", "") == "1"
random.seed(42)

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

def load_features():
    # 每用户取最新一条 radar + 行业(join 档案)。6 维:log10规模/峰值/峰段 + v4/v5/v6
    sql = ("SELECT r.user_no un, "
           "  toFloat64(r.v1_daily_elec_kwh_lg10) f1, toFloat64(r.v2_daily_max_load_lg10) f2, "
           "  toFloat64(r.v3_peak_period_elec_kwh_lg10) f3, toFloat64(r.v4_daily_stability) f4, "
           "  toFloat64(r.v5_daily_stability) f5, toFloat64(r.v6_weekly_periodicity) f6, "
           "  any(p.industry1) ind "
           "FROM (SELECT user_no, argMax(v1_daily_elec_kwh_lg10,data_date) v1_daily_elec_kwh_lg10, "
           "        argMax(v2_daily_max_load_lg10,data_date) v2_daily_max_load_lg10, "
           "        argMax(v3_peak_period_elec_kwh_lg10,data_date) v3_peak_period_elec_kwh_lg10, "
           "        argMax(v4_daily_stability,data_date) v4_daily_stability, "
           "        argMax(v5_daily_stability,data_date) v5_daily_stability, "
           "        argMax(v6_weekly_periodicity,data_date) v6_weekly_periodicity "
           "      FROM dws_user_feature_radar GROUP BY user_no) r "
           "LEFT JOIN ods_user_profile_data p ON p.user_no = r.user_no "
           "GROUP BY un,f1,f2,f3,f4,f5,f6")
    data = rows(sql)
    X, ids, inds = [], [], []
    for r in data:
        v = [float(r["f%d" % i]) for i in range(1, 7)]
        if any(math.isnan(x) or math.isinf(x) for x in v): continue
        X.append(v); ids.append(r["un"]); inds.append(r.get("ind") or "未知")
    return X, ids, inds

def zstd(X):
    n, d = len(X), len(X[0])
    mu = [sum(r[j] for r in X) / n for j in range(d)]
    sd = [math.sqrt(sum((r[j] - mu[j]) ** 2 for r in X) / n) or 1.0 for j in range(d)]
    Z = [[(r[j] - mu[j]) / sd[j] for j in range(d)] for r in X]
    return Z, mu, sd

def dist2(a, b): return sum((a[j] - b[j]) ** 2 for j in range(len(a)))

def kmeans(Z, k):
    n, d = len(Z), len(Z[0])
    best = None
    for _ in range(RESTARTS):
        cent = [Z[i][:] for i in random.sample(range(n), k)]
        assign = [0] * n
        for _it in range(ITERS):
            changed = False
            for i in range(n):
                bi, bd = 0, dist2(Z[i], cent[0])
                for c in range(1, k):
                    dd = dist2(Z[i], cent[c])
                    if dd < bd: bd, bi = dd, c
                if assign[i] != bi: assign[i] = bi; changed = True
            for c in range(k):
                pts = [Z[i] for i in range(n) if assign[i] == c]
                if pts: cent[c] = [sum(p[j] for p in pts) / len(pts) for j in range(d)]
            if not changed: break
        inertia = sum(dist2(Z[i], cent[assign[i]]) for i in range(n))
        if best is None or inertia < best[0]: best = (inertia, cent, assign)
    return best[1], best[2]

def main():
    t0 = datetime.datetime.now()
    X, ids, inds = load_features()
    log("载入 %d 用户 × 6 维特征" % len(X))
    if len(X) < K * 5: log("样本不足"); return
    Z, mu, sd = zstd(X)
    cent, assign = kmeans(Z, K)
    DIMS = ["规模", "峰值", "峰段", "日内平稳", "日间平稳", "周期性"]
    archetypes = []
    for c in range(K):
        idx = [i for i in range(len(X)) if assign[i] == c]
        if not idx: continue
        center_orig = [round(sum(X[i][j] for i in idx) / len(idx), 3) for j in range(6)]
        center_z = [round(cent[c][j], 3) for j in range(6)]
        ic = {}
        for i in idx: ic[inds[i]] = ic.get(inds[i], 0) + 1
        top = sorted(ic.items(), key=lambda kv: -kv[1])[:3]
        archetypes.append({"id": c, "size": len(idx), "center_orig": center_orig, "center_z": center_z,
                           "top_industries": [{"name": n, "n": v} for n, v in top]})
    archetypes.sort(key=lambda a: -a["size"])
    lib = {"k": K, "dims": DIMS, "feat_cols": ["v1_lg10", "v2_lg10", "v3_lg10", "v4", "v5", "v6"],
           "zmean": [round(x, 4) for x in mu], "zstd": [round(x, 4) for x in sd],
           "archetypes": archetypes, "n_users": len(X),
           "built_at": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")}
    if not REPORT_ONLY:
        r = rows("SELECT version FROM vpp_algo_params WHERE module='user_clusters' ORDER BY version DESC LIMIT 1")
        ver = (int(r[0]["version"]) + 1) if r else 1
        body = json.dumps({"module": "user_clusters", "params": json.dumps(lib, ensure_ascii=False),
                           "metric": round(best_silhouette(Z, assign, cent), 4), "version": ver}, ensure_ascii=False)
        q("INSERT INTO vpp_algo_params (module,params,metric,version) FORMAT JSONEachRow\n" + body)
        log("写库 user_clusters v%d" % ver)
    # ===== D1:每户→原型分配 + 长尾区间。长尾=规模(v1)底部25%,小用户给区间不给点。 =====
    scales = sorted(X[i][0] for i in range(len(X)))
    lt_thr = scales[int(len(scales) * 0.25)]   # 规模 25 分位
    # 每原型:各维原始标准差(做区间带宽)+ 规模分位
    arch_band = {}
    for a in archetypes:
        idx = [i for i in range(len(X)) if assign[i] == a["id"]]
        stds = [round((sum((X[i][j] - a["center_orig"][j]) ** 2 for i in idx) / max(1, len(idx))) ** 0.5, 3) for j in range(6)]
        arch_band[a["id"]] = stds
    assignment = []
    lt_n = 0
    for i in range(len(X)):
        is_lt = 1 if X[i][0] <= lt_thr else 0; lt_n += is_lt
        assignment.append([ids[i], assign[i], is_lt])
    d1 = {"desc": "每户→原型分配 + 长尾标记(规模v1底部25%)。长尾户用 原型形态×自身规模 的概率区间(带宽=原型各维标准差 arch_band)。",
          "longtail_threshold_v1lg10": round(lt_thr, 3), "longtail_users": lt_n,
          "arch_band_std": arch_band, "assignment": assignment, "n": len(X)}
    if not REPORT_ONLY:
        rr = rows("SELECT version FROM vpp_algo_params WHERE module='user_archetype' ORDER BY version DESC LIMIT 1")
        vv = (int(rr[0]["version"]) + 1) if rr else 1
        q("INSERT INTO vpp_algo_params (module,params,metric,version) FORMAT JSONEachRow\n" +
          json.dumps({"module": "user_archetype", "params": json.dumps(d1, ensure_ascii=False),
                      "metric": lt_n, "version": vv}, ensure_ascii=False))
        log("写库 user_archetype v%d(%d户分配,其中长尾 %d 户给区间)" % (vv, len(X), lt_n))
    log("=== %d 原型 · %d 用户 · %ds ===" % (len(archetypes), len(X), (datetime.datetime.now() - t0).seconds))
    for a in archetypes:
        co = a["center_orig"]
        log("  原型#%d  %4d户(%.0f%%)  规模%.2f 峰值%.2f 峰段%.2f 日内%.2f 日间%.2f 周期%.2f  主导:%s"
            % (a["id"], a["size"], a["size"] * 100.0 / len(X), co[0], co[1], co[2], co[3], co[4], co[5],
               "/".join("%s(%d)" % (t["name"][:6], t["n"]) for t in a["top_industries"])))

def best_silhouette(Z, assign, cent):
    # 轻量轮廓近似:平均(到本簇中心距 / 到最近异簇中心距),越小越好 → 取 1-比值 作分
    n = len(Z); s = 0.0
    for i in range(n):
        own = dist2(Z[i], cent[assign[i]]) ** 0.5
        others = [dist2(Z[i], cent[c]) ** 0.5 for c in range(len(cent)) if c != assign[i]]
        nb = min(others) if others else own
        s += (nb - own) / max(nb, own, 1e-9)
    return s / n

if __name__ == "__main__":
    main()
