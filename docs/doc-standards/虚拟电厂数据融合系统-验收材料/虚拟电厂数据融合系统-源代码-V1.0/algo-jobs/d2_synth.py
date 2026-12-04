#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""④D2 原型 96 点形态 + 下沉合成(离线,不碰主流程)。
① 各原型归一化 96 点负荷形态:每户平均日曲线 / 其均值 = 形态(均值=1),按 user_archetype 分配取原型内均值。
② 下沉合成验证:县级负荷 ≈ Σ(县内用户 原型形态 × 用户规模),与"真实(Σ用户实测曲线)"比 皮尔逊相关 + WAPE,
   看 8 原型的粗近似能否重建县级负荷形态(下沉/长尾合成的底座)。
结果:原型 96 形态写 vpp_algo_params(module='archetype_shapes'),县级合成精度回报。无第三方依赖。"""
import json, urllib.request, urllib.parse, os, datetime, math

CH = os.environ.get("CH_URL", "http://127.0.0.1:8123")
DB = os.environ.get("CH_DB", "zhejiang_vpp_data")
USER = os.environ.get("CH_USER", ""); PASS = os.environ.get("CH_PASS", "")
LOG = os.environ.get("D2_LOG", "/opt/vpp_algo/d2_synth.log")
REPORT_ONLY = os.environ.get("D2_REPORT_ONLY", "") == "1"
SLOTS = ["min%02d%02d" % (h, m) for h in range(24) for m in (0, 15, 30, 45)]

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

def pearson(a, b):
    n = len(a); ma = sum(a)/n; mb = sum(b)/n
    cov = sum((a[i]-ma)*(b[i]-mb) for i in range(n))
    va = math.sqrt(sum((x-ma)**2 for x in a)); vb = math.sqrt(sum((x-mb)**2 for x in b))
    return cov/(va*vb) if va>0 and vb>0 else 0.0

def main():
    t0 = datetime.datetime.now()
    # 1) user→archetype
    ap = rows("SELECT params FROM vpp_algo_params WHERE module='user_archetype' ORDER BY version DESC LIMIT 1")
    if not ap: log("缺 user_archetype,先跑 cluster_users.py"); return
    assign = {u: c for u, c, _lt in json.loads(ap[0]["params"])["assignment"]}
    # 2) 每户平均 96 曲线
    avgcols = ", ".join("avg(toFloat64(%s)) %s" % (c, c) for c in SLOTS)
    prof = {}
    for r in rows("SELECT user_no un, %s FROM ods_load_data GROUP BY user_no" % avgcols):
        v = [float(r[c]) for c in SLOTS]; prof[r["un"]] = v
    log("载入 %d 户平均日曲线" % len(prof))
    # 3) 原型 96 形态(归一化,均值=1)
    arch_sum = {}; arch_n = {}
    for un, v in prof.items():
        c = assign.get(un);
        if c is None: continue
        m = sum(v)/96.0
        if m <= 0: continue
        shape = [x/m for x in v]
        if c not in arch_sum: arch_sum[c] = [0.0]*96; arch_n[c] = 0
        for j in range(96): arch_sum[c][j] += shape[j]
        arch_n[c] += 1
    arch_shape = {c: [round(arch_sum[c][j]/arch_n[c], 4) for j in range(96)] for c in arch_sum}
    log("算出 %d 个原型 96 点形态" % len(arch_shape))
    # 4) user→county + 下沉合成验证
    cty = {}
    for r in rows("SELECT user_no un, any(county) c FROM ods_user_profile_data GROUP BY un"):
        if r.get("c"): cty[r["un"]] = r["c"]
    by_cty = {}
    for un, county in cty.items():
        if un in prof and un in assign: by_cty.setdefault(county, []).append(un)
    corrs = []; wapes = []; n_eval = 0
    for county, us in by_cty.items():
        if len(us) < 5: continue
        synth = [0.0]*96; actual = [0.0]*96
        for un in us:
            c = assign[un]; sh = arch_shape.get(c)
            if not sh: continue
            scale = sum(prof[un])/96.0
            for j in range(96):
                synth[j] += sh[j]*scale; actual[j] += prof[un][j]
        if sum(actual) <= 0: continue
        r = pearson(synth, actual)
        wp = sum(abs(synth[j]-actual[j]) for j in range(96)) / sum(actual) * 100.0
        corrs.append(r); wapes.append(wp); n_eval += 1
    corrs.sort(); wapes.sort()
    med_corr = corrs[len(corrs)//2] if corrs else 0
    med_wape = wapes[len(wapes)//2] if wapes else 0
    lib = {"desc": "8 原型归一化 96 点负荷形态(均值=1);下沉合成=Σ(户 原型形态×规模)",
           "n_archetypes": len(arch_shape), "shapes": arch_shape,
           "downscale_eval": {"counties": n_eval, "median_pearson": round(med_corr, 3),
                              "median_wape_pct": round(med_wape, 2)},
           "built_at": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")}
    if not REPORT_ONLY:
        rr = rows("SELECT version FROM vpp_algo_params WHERE module='archetype_shapes' ORDER BY version DESC LIMIT 1")
        vv = (int(rr[0]["version"]) + 1) if rr else 1
        q("INSERT INTO vpp_algo_params (module,params,metric,version) FORMAT JSONEachRow\n" +
          json.dumps({"module": "archetype_shapes", "params": json.dumps(lib, ensure_ascii=False),
                      "metric": round(med_corr, 4), "version": vv}, ensure_ascii=False))
        log("写库 archetype_shapes v%d" % vv)
    log("=== D2 下沉合成验证:%d 县 · 中位皮尔逊相关 %.3f · 中位WAPE %.2f%% · %ds ==="
        % (n_eval, med_corr, med_wape, (datetime.datetime.now()-t0).seconds))
    # 原型形态峰谷时刻摘要
    for c in sorted(arch_shape):
        sh = arch_shape[c]; mxi = max(range(96), key=lambda j: sh[j]); mni = min(range(96), key=lambda j: sh[j])
        log("  原型#%d 形态:峰 %02d:%02d(×%.2f) 谷 %02d:%02d(×%.2f)"
            % (c, mxi//4, (mxi%4)*15, sh[mxi], mni//4, (mni%4)*15, sh[mni]))

if __name__ == "__main__":
    main()
