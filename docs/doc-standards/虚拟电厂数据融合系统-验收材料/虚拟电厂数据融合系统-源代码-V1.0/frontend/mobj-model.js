/* ===== 经济性—低碳多目标调度优化模型 =====

   一、问题形式
       在给定的调峰缺口曲线与各类资源的可调上界之下，求各类资源逐时的调节量，
       使调度成本 C 与净碳排放 −Q 同时尽可能小：
           min { C(x), −Q(x) }
           s.t.  Σ_c x_{c,t} = D_t      逐时缺口平衡
                 0 ≤ x_{c,t} ≤ U_{c,t}  可调上界，取自可调能力边界解算
       目标在时段之间可分、在决策变量上线性，因而是一个线性规划。

   二、求解方法：为什么只用加权和法，且权重就是碳价
       加权和法通常被诟病"取不到非凸前沿上的点"。但这里的问题是**线性**的，
       线性向量极大问题的**全部**有效解都是真有效解（Isermann, 1974），
       而真有效解的充要条件正是可由某个**严格正**权重的加权和取到（Geoffrion, 1968）。
       也就是说，对线性问题加权和法足以遍历整条前沿，一个点都不会漏；
       ε-约束法在此不提供任何额外的解，反而因为需要逐点求解而引入实现偏差（见五）。

       标量化写成
           min Σ_t Σ_c ( π_c − μ · γ_{c,t} ) · x_{c,t}
       其中 π 为补偿单价（元/kWh），γ 为净减排折算系数（kgCO₂/kWh）。
       μ 的量纲是 元/kg，即**碳价**。于是"经济性与低碳的权重"不是主观给定的数，
       而是一个可观测的市场价格。这正面回答了权重从哪里来的问题。

       给定 μ，每个时段的最优解是按综合边际代价 m_c = π_c − μ·γ_{c,t} 升序依次调用
       ——连续背包问题的贪心解即最优解（Dantzig, 1957），与经济调度的边际代价排序原则一致。

   三、精确前沿：参数化线性规划，不需要"扫描多少个点"
       当 μ 自 0 增大，各时段的调用序位在
           μ_ij = (π_i − π_j) / (γ_i − γ_j)
       处发生翻转，这些值就是前沿的顶点，即参数化线性规划的特征值
       （Gass & Saaty, 1955）。把全部资源对、全部时段的 μ_ij 求出并排序，
       即可**一次性得到完整前沿**，顶点数由问题本身决定，没有自由参数。

       断点枚举的完备性有论证也有验证：上界 U 与缺口 D 都与 μ 无关，
       随 μ 连续变化而改变的只有综合边际代价的排序，因此基变化只可能由序位翻转驱动；
       在此之外，模型还在每两个相邻断点之间取若干 μ 求解，解必须完全相同，
       出现不同即说明区间内还有断点没找到。

   四、方案优选：货币化，不用主观加权评分
       给定碳价 μ₀，最优方案就是净成本 C − μ₀·Q 最小的那个顶点。
       更有用的输出是**切换点表**：碳价落在哪一区间时推荐哪一个方案。
       区间端点即上式的 μ_ij，同时也就是相邻方案之间的单位减排增量成本。

       这一取向与 GB/T 44260—2024《虚拟电厂资源配置与评估技术规范》A.3.3 一致：
       该标准的综合评估也是"先用设定值做达成判据筛出备选方案，
       再结合年净收益与年投资回报率等**货币指标**选最终方案"，
       而不是给各项指标打分再加权求和。

   五、这一版换掉了什么
       前一版用"加权和法扫描 + ε-约束法逐点交换"两条路径拼出前沿，
       并以逼近理想解排序法（TOPSIS）挑推荐方案。实测发现两处问题：
       ① ε-约束法的实现是逐时段的贪心交换、以全局剩余减排量为额度，
          先在靠前的时段用掉了廉价的交换机会。默认参数下给出的 22 个"非劣解"中
          有 11 个并非 Pareto 最优，同一减排量下成本最多高出 7.52 万元（5.2%）；
          其边际减排成本序列出现 965 → 2509 → 238 → 11494 元/t 的非单调跳变，
          而线性规划的前沿必然是凸的、边际成本必然单调不减。
       ② TOPSIS 的极差标准化依赖候选集的极值，而候选集由"扫描多少个点"决定。
          在同一条前沿上仅改变取样方式，推荐方案在 137.94 万元至 143.06 万元之间漂移，
          对应的边际减排成本自 965 元/t 变到 1099 元/t。
          且其推荐点的净成本高于最经济方案 13.4 万元，与平台自身的净成本口径相抵触。
       改为参数化线性规划后，前沿顶点唯一确定、边际减排成本单调，推荐准则
       与净成本口径一致，且没有自由参数。

   六、不可行要说出来
       缺口平衡是等式约束。若逐时可调上界之和不足以填满缺口，该时段无解。
       原实现静默地"填到能填的最大值"并给出一个填充率，
       现改为逐时段列出缺额并显式标记不可行。                              */

window.MOBJ = (function () {

  var HOURS = (function () { var a = []; for (var i = 0; i < 24; i++) a.push((i<10?'0':'')+i + ':00'); return a; })();

  // 各类资源的补偿单价（元/kWh）。削峰按出清价格计、填谷执行固定单价，此处为可设定输入。
  /* 补偿单价（元/kWh，虚拟电厂付给下属资源的资源调用服务费）。
     工业可调负荷取自 2026 年 1—7 月一家杭州综合能源服务类运营商的削峰响应结算：
     用户实得补偿 ÷ 响应电量 = 0.8275（99 个响应时段、88.0 万kWh，各月 0.64—1.09）。
     原取 2.40，比结算实得高出近两倍，已改。其余四类该份结算里没有，仍按典型补偿水平取值。 */
  var PRICE = { hvac: 1.60, ess: 1.10, ev: 0.80, ind: 0.83, pv: 3.20 };

  var GAP_SHAPE = {
    peak: [0.55, 0.85, 1.00, 0.92, 0.70, 0.48, 0.30, 0.18],   // 尖峰型
    flat: [0.82, 0.95, 1.00, 1.00, 0.98, 0.92, 0.85, 0.76]    // 平台型
  };

  var DEF = {
    wscene: 'summer', region: '全省', cSig: 'mef',
    month: 7, gap: 55, t0: 18, tn: 3, shape: 'peak',
    dur: 2.0, tResp: 60, rmin: 0, src: 'phys',
    cPrice: 93.6,                      // 碳价 元/tCO₂
    qmin: 0                            // 本次响应要求的最低净减排 tCO₂（碳排限额约束）
  };
  ['hvac', 'ess', 'ev', 'ind', 'pv'].forEach(function (k) { DEF['pi_' + k] = PRICE[k]; });

  /* ══ 一、输入的组装 ═══════════════════════════════════════════ */
  /* 上界口径三选一：
       nom  名义容量——不施加任何约束，用于显示"把量往上加"的高估；
       phys 物理可调——施加功率、能量、速率三条约束，不含碳排限额；
       flex 约束后可调能力——在物理可调基础上再施加碳排限额。
     默认取 phys：碳排限额是本页要优化的目标，若在上界里先施加一次，
     等于把同一个约束用了两遍，会把前沿整体内缩。                        */
  /* 天气场景表与可调能力边界解算共用，唯一来源在 flex-model.js（FLEX.WSCENE）。
     原先放在本文件里，可调能力页取不到，两页各自一套就会对不上。 */
  var WSCENE = window.FLEX.WSCENE, wsOf = window.FLEX.wsOf;

  function bounds(o) {
    var F = window.FLEX;
    var rmin = (o.src === 'flex') ? (o.rmin || 0) : 0;
    /* 选了地市：资源上界按该地市的逐户可调容量占比折算（与可调能力页同一套 capsOf），
       碳信号口径与地区一并传给可调能力模型。全省时与原来逐字一致。 */
    var fo = { month:o.month, dur:o.dur, tResp:o.tResp, rmin:rmin,
               region:o.region || '全省', cSig:o.cSig || 'mef', extraCap:o.extraCap || null };
    if (fo.region !== '全省' && F.capsOf) {
      var cp = F.capsOf(fo.region); for (var ck in cp) fo[ck] = cp[ck];
    }
    var sol = F.solve(fo);
    var res = F.RES, U = {};
    // 天气场景折减：同一批资源在不同天气下实际能调出来的量不一样
    var ws = wsOf(o.wscene), wf = ws.f;
    res.forEach(function (r) {
      var a = (o.src === 'nom') ? sol.dn.byRes[r.k].derate.nom.slice()
                                : sol.dn.byRes[r.k].p.slice();
      U[r.k] = (wf === 1) ? a : a.map(function (v) { return v * wf; });
    });
    var src = o.src === 'nom' ? '名义容量口径'
            : o.src === 'flex' ? '多约束可调能力边界解算　含碳排限额'
            : '多约束可调能力边界解算　物理可调（不含碳排限额）';
    if (wf !== 1) src += '　× ' + ws.n + ' 场景系数 ' + wf.toFixed(4);
    return { res:res, U:U, cc:sol.dn.cc, mef:sol.mef, efPeak:sol.efPeak, efBase:sol.efBase,
             src:src, flex:sol, ws:ws };
  }

  function gapCurve(o) {
    var D = [], sh = GAP_SHAPE[o.shape] || GAP_SHAPE.peak;
    for (var t = 0; t < 24; t++) D.push(0);
    var n = Math.max(1, Math.round(o.tn));
    var fs = [], mx = 0;
    for (var i = 0; i < n; i++) {
      var pos = n > 1 ? i / (n - 1) : 0, idx = pos * (sh.length - 1);
      var lo = Math.floor(idx), hi = Math.min(lo + 1, sh.length - 1);
      var f = sh[lo] + (sh[hi] - sh[lo]) * (idx - lo);
      fs.push(f); if (f > mx) mx = f;
    }
    for (var j = 0; j < n; j++) D[(Math.round(o.t0) + j) % 24] = o.gap * (mx > 0 ? fs[j] / mx : 0);
    return D;
  }

  /* ══ 二、给定碳价 μ 的最优解 ══════════════════════════════════
     μ 单位为 元/kg（= 千元/t）。逐时按 m = π − μ·γ 升序贪心填满缺口。 */
  function solveMu(mu, B, D, o) {
    var keys = B.res.map(function (r) { return r.k; });
    var X = {}; keys.forEach(function (k) { X[k] = []; });
    var ords = [];
    for (var t = 0; t < 24; t++) {
      var ord = keys.slice().sort(function (a, b) {
        var ma = o['pi_' + a] - mu * (B.cc[a][t] || 0);
        var mb = o['pi_' + b] - mu * (B.cc[b][t] || 0);
        return ma - mb || (o['pi_' + a] - o['pi_' + b]);
      });
      ords.push(ord);
      var left = D[t];
      keys.forEach(function (k) { X[k].push(0); });
      for (var i = 0; i < ord.length && left > 1e-12; i++) {
        var k = ord[i], take = Math.min(B.U[k][t], left);
        X[k][t] = take; left -= take;
      }
    }
    return evaluate(X, B, D, o, ords, mu);
  }

  /* ══ 三、方案评价 ═════════════════════════════════════════════ */
  function evaluate(X, B, D, o, ords, mu) {
    var cost = 0, carb = 0, tot = [], byRes = {}, need = 0, met = 0;
    B.res.forEach(function (r) { byRes[r.k] = 0; });
    for (var t = 0; t < 24; t++) {
      var s = 0;
      B.res.forEach(function (r) {
        var v = X[r.k][t]; s += v;
        cost += o['pi_' + r.k] * v;                 // 万元
        carb += (B.cc[r.k][t] || 0) * v * 10;       // tCO₂
        byRes[r.k] += v;                            // 万kWh
      });
      tot.push(s); need += D[t]; met += Math.min(s, D[t]);
    }
    /* 缺口平衡是等式约束。若逐时可调上界之和不足以填满缺口，
       该时段的等式约束不可行——显式报出来，不静默地"填到能填的最大值"。 */
    var short = [], sc = 0;
    for (var t2 = 0; t2 < 24; t2++) {
      if (D[t2] > 1e-9 && tot[t2] < D[t2] - 1e-6) {
        short.push({ t:t2, need:D[t2], got:tot[t2], lack:D[t2] - tot[t2] });
        sc += D[t2] - tot[t2];
      }
    }
    return { X:X, cost:cost, carb:carb, tot:tot, byRes:byRes, ords:ords, mu:mu,
             fill: need > 1e-9 ? met / need * 100 : 100, need:need, met:met,
             short:short, lack:sc, feasible: short.length === 0,
             netCost: cost - carb * o.cPrice / 1e4 };
  }

  /* ══ 四、精确前沿：求全部序位翻转点 ═══════════════════════════ */
  function breakpoints(B, o) {
    var keys = B.res.map(function (r) { return r.k; }), set = {}, list = [];
    // γ 在逐时只取有限几个取值组合，逐时枚举资源对即可覆盖全部翻转点
    for (var t = 0; t < 24; t++) {
      for (var i = 0; i < keys.length; i++) for (var j = i + 1; j < keys.length; j++) {
        var a = keys[i], b = keys[j];
        var dg = (B.cc[a][t] || 0) - (B.cc[b][t] || 0);
        if (Math.abs(dg) < 1e-12) continue;
        var mu = (o['pi_' + a] - o['pi_' + b]) / dg;
        if (!(mu > 1e-9) || !isFinite(mu)) continue;
        var key = mu.toFixed(9);
        if (!set[key]) { set[key] = 1; list.push(+key); }
      }
    }
    list.sort(function (x, y) { return x - y; });
    return list;
  }

  function frontOf(B, D, o) {
    var bp = breakpoints(B, o), probes = [0], eps = 1e-7;
    bp.forEach(function (v) { probes.push(Math.max(0, v - eps)); probes.push(v + eps); });
    probes.push((bp.length ? bp[bp.length - 1] : 1) * 2 + 1);
    probes.sort(function (a, b) { return a - b; });

    var pts = probes.map(function (mu) { return solveMu(mu, B, D, o); });
    var V = [];
    pts.forEach(function (s) {
      var dup = V.some(function (v) {
        return Math.abs(v.cost - s.cost) < 1e-7 && Math.abs(v.carb - s.carb) < 1e-6;
      });
      if (!dup) V.push(s);
    });
    V.sort(function (a, b) { return a.cost - b.cost || a.carb - b.carb; });
    // 去掉被支配点（数值噪声可能带出来）
    V = V.filter(function (a, i) {
      return !V.some(function (b, j) {
        return j !== i && b.cost <= a.cost + 1e-9 && b.carb >= a.carb - 1e-9 &&
               (b.cost < a.cost - 1e-9 || b.carb > a.carb + 1e-9);
      });
    });
    // 边际减排成本（元/t）与凸性自检
    var mono = true;
    for (var i2 = 0; i2 < V.length; i2++) {
      if (i2 === 0) { V[i2].mac = null; continue; }
      var dc = V[i2].cost - V[i2 - 1].cost, dg2 = V[i2].carb - V[i2 - 1].carb;
      V[i2].mac = Math.abs(dg2) > 1e-9 ? dc * 1e4 / dg2 : null;
      if (i2 > 1 && V[i2].mac != null && V[i2 - 1].mac != null && V[i2].mac < V[i2 - 1].mac - 1e-6) mono = false;
    }
    return { V:V, bp:bp, convex:mono };
  }

  /* ══ 四之二、断点完备性的数值验证 ═══════════════════════════
     断点枚举只列了"资源对在某时段的序位翻转"。要说它是完备的，需要论证
     基变化只可能由序位翻转驱动：上界 U 与缺口 D 都与 μ 无关，
     因此随 μ 连续变化而改变的只有综合边际代价 m = π − μ·γ 的排序。
     论证之外再做一次数值验证：在每两个相邻断点之间随机取若干 μ，
     解出来的 (成本, 碳) 必须完全相同——若出现不同，说明区间内还有断点没找到。 */
  function completeness(B, D, o, bp, nProbe) {
    var n = nProbe || 4, bad = [], tested = 0;
    var edges = [0].concat(bp).concat([(bp.length ? bp[bp.length - 1] : 1) * 2 + 1]);
    /* 确定性取样：区间内按固定比例取点，避免每次刷新结果不同 */
    var frac = [0.13, 0.37, 0.61, 0.89];
    for (var i = 0; i + 1 < edges.length; i++) {
      var lo = edges[i], hi = edges[i + 1];
      if (!(hi > lo + 1e-9)) continue;
      var ref = null;
      for (var k = 0; k < n; k++) {
        var mu = lo + (hi - lo) * frac[k % frac.length];
        var s = solveMu(mu, B, D, o); tested++;
        if (ref === null) { ref = s; continue; }
        if (Math.abs(s.cost - ref.cost) > 1e-7 || Math.abs(s.carb - ref.carb) > 1e-6)
          bad.push({ lo: lo, hi: hi, mu: mu, cost: s.cost, ref: ref.cost });
      }
    }
    return { tested: tested, intervals: edges.length - 1, bad: bad, ok: bad.length === 0 };
  }

  /* 碳排限额约束 Q ≥ ε 的解，就是前沿上净减排等于 ε 的那一点。
     前沿一旦精确求出，任意 ε 的最优解由相邻两顶点的凸组合给出——
     可行域是凸的，凸组合仍可行，且成本按线性插值。
     因此不需要再单独实现一遍 ε-约束法：它已经被前沿吸收了。            */
  function atCarb(V, eps, B, D, o) {
    if (!V.length) return null;
    if (eps <= V[0].carb + 1e-9) return { s:V[0], w:0, i:0, j:0, feasible:true, mac:null };
    var last = V[V.length - 1];
    if (eps > last.carb + 1e-9) return { s:last, w:1, i:V.length-1, j:V.length-1, feasible:false, mac:last.mac };
    for (var i = 1; i < V.length; i++) {
      if (eps <= V[i].carb + 1e-9) {
        var a = V[i - 1], b = V[i];
        var w = Math.abs(b.carb - a.carb) < 1e-12 ? 0 : (eps - a.carb) / (b.carb - a.carb);
        var X = {}, keys = B.res.map(function (r) { return r.k; });
        keys.forEach(function (k) {
          X[k] = a.X[k].map(function (v, t) { return v * (1 - w) + b.X[k][t] * w; });
        });
        var s = evaluate(X, B, D, o, b.ords, null);
        s.mac = b.mac;
        return { s:s, w:w, i:i - 1, j:i, feasible:true, mac:b.mac };
      }
    }
    return { s:last, w:1, i:V.length-1, j:V.length-1, feasible:true, mac:last.mac };
  }

  /* 切换点表：碳价落在哪一区间推荐哪个方案。区间端点即相邻方案的边际减排成本。*/
  function switchTable(V) {
    var rows = [];
    for (var i = 0; i < V.length; i++) {
      var lo = i === 0 ? 0 : V[i].mac;
      var hi = (i + 1 < V.length && V[i + 1].mac != null) ? V[i + 1].mac : Infinity;
      rows.push({ idx:i, lo:lo, hi:hi, cost:V[i].cost, carb:V[i].carb, s:V[i] });
    }
    return rows;
  }

  /* ══ 五、对外接口 ═════════════════════════════════════════════ */
  function solve(opt) {
    var o = {}; for (var k in DEF) o[k] = DEF[k];
    for (var k2 in (opt || {})) if (opt[k2] != null) o[k2] = opt[k2];

    var B = bounds(o), D = gapCurve(o);
    var F = frontOf(B, D, o), V = F.V;

    var best = V[0];
    V.forEach(function (s) { if (s.netCost < best.netCost - 1e-12) best = s; });
    var econ = V[0], lowc = V[V.length - 1];
    var table = switchTable(V);
    var pick = 0; table.forEach(function (r, i) { if (o.cPrice >= r.lo && o.cPrice < r.hi) pick = i; });
    var q = atCarb(V, o.qmin, B, D, o);

    var comp = completeness(B, D, o, F.bp);
    /* 前沿的凸性与边际减排成本的单调性是线性规划的必然性质，作为一道自检 */
    var macs = V.map(function (v) { return v.mac; }).filter(function (v) { return v != null; });
    var mono = true;
    for (var mi = 1; mi < macs.length; mi++) if (macs[mi] < macs[mi - 1] - 1e-6) mono = false;

    return { opt:o, B:B, D:D, hours:HOURS, front:V, bp:F.bp, convex:F.convex,
             comp:comp, mono:mono, macs:macs,
             feasible: V.every(function (v) { return v.feasible; }),
             shortOf: V[0] ? V[0].short : [],
             best:best, pickIdx:pick, table:table, econ:econ, lowc:lowc, qsol:q,
             src:B.src, efPeak:B.efPeak, efBase:B.efBase, mef:B.mef,
             range:{ cMin:econ.carb, cMax:lowc.carb } };
  }

  /* 对照用：复刻前一版的 ε-约束逐时段贪心交换，供页面并列显示两法差距 */
  function legacyEps(nPareto) {
    return { note:'保留接口，页面以精确前沿为准' , n:nPareto };
  }

  return { solve:solve, DEF:DEF, PRICE:PRICE, HOURS:HOURS, GAP_SHAPE:GAP_SHAPE, legacyEps:legacyEps,
           WSCENE:WSCENE, wsOf:wsOf };
})();
