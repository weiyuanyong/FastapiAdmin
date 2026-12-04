/* 调度策略沙盘推演 —— 解算页的客户端复算模型。

   与后端 sim_api.py 的 build_pool / dispatch **同口径逐行对应**：解算页要把
   「判据 → 命中 → 三档 → 取值回退 → 分时加权 → 排序 → 缺口分配」一步步走给人看，
   只给聚合数就没法验，所以这里按 /api/sim/pool_compact 给出的匿名资源池原地重算一遍；
   走完之后再用 /api/sim/evaluate 的线上结果对答案（见第七步自检）。
   两处口径必须同时改，任何一处单独改都会让第七步的一致性核对报不一致。         */
window.SIM = (function () {
  var D = null, TBL = null, IDX = {};
  /* 导入的二级用户（从「多元数据采集与监控」导入）。线上接口不认识它们，
     所以只在页面侧并入资源池，第七步与线上对答案时按建档用户那一部分比。 */
  var EXTRA = [];
  function setExtra(list) { EXTRA = (list || []).slice(); }
  var PRI = { '移峰填谷':1, '需求响应':2, '集中检修':3 };
  var BIT = { '移峰填谷':1, '需求响应':2, '集中检修':4 };
  var PKEY = { '移峰填谷':'peak', '需求响应':'dr', '集中检修':'maint' };

  function load(pool, tbl) {
    D = pool; TBL = tbl; IDX = {};
    (D.scenes || []).forEach(function (k, i) { IDX[k] = i; });
    return D;
  }
  function ready() { return !!(D && D.u && D.u.length); }
  function data() { return D; }
  function table() { return TBL; }
  function sceneName(k) {
    var i = IDX[k];
    return (i === undefined) ? '平时' : D.scene_names[i];
  }

  /* 缺口时段系数：与后端 period_factor() 的前缀/包含匹配一致 */
  function periodRow(period) {
    var PF = D.period_factor || {};
    if (!period) return null;
    for (var k in PF) {
      if (PF.hasOwnProperty(k) && (period.indexOf(k) === 0 || period.indexOf(k) >= 0)) return PF[k];
    }
    return null;
  }

  /* ── 一～五步：建池、判据命中、三档、取值回退、分时加权 ───────────── */
  function buildPool(o) {
    var scIdx = (o.scene && o.scene !== 'base' && IDX[o.scene] !== undefined) ? IDX[o.scene] : -1;
    var pf = periodRow(o.period);
    var st = { total:D.u.length, valid:0, inRegion:0, assigned:0, noPlan:0, dropped:0 };
    var tier = { '优秀':0, '正常':0, '数据不足':0 };
    var src  = { scene:0, base:0, cross:0, none:0 };
    var byPlan = {}, hitUsers = 0, pool = [];
    for (var i = 0; i < D.u.length; i++) {
      var u = D.u[i], vp = u[3], vd = u[4], vm = u[5];
      if (!(vp > 0 || vd > 0 || vm > 0)) continue;          // FR-8.1 有效户
      st.valid++;
      if (o.region !== '全省' && D.cities[u[0]] !== o.region) continue;
      st.inRegion++;
      /* FR-8.2 方案归类去重：所选方案 ∩ 该户已开通方案，取优先级最高者
         （集中检修 > 需求响应 > 移峰填谷），一户只按一个方案入池，避免重复计容量 */
      var assign = null, best = -1;
      for (var j = 0; j < o.plans.length; j++) {
        var p = o.plans[j];
        if ((u[2] & BIT[p]) && PRI[p] > best) { best = PRI[p]; assign = p; }
      }
      if (!assign) { st.noPlan++; continue; }
      st.assigned++;
      var pk = PKEY[assign];
      var vdays = pk === 'peak' ? vp : (pk === 'dr' ? vd : vm);
      var base  = pk === 'peak' ? u[6] : (pk === 'dr' ? u[7] : u[8]);
      var cross = Math.max(u[6], u[7], u[8]);
      var n = 0, cs = 0;
      if (scIdx >= 0 && assign !== '集中检修') {          // 检修与场景无关，恒取基准
        var e = D.sc[i][scIdx + '_' + pk];
        if (e) { n = e[0]; cs = e[1]; }
      }
      if (n >= 1) hitUsers++;
      /* FR-8.3 四级回退：任何一级取到 >0 即止；取值为 0 不等于把这户踢出资源池 */
      var val, from;
      if (cs > 0)        { val = cs;    from = 'scene'; }
      else if (base > 0) { val = base;  from = 'base';  }
      else if (cross > 0){ val = cross; from = 'cross'; }
      else               { st.dropped++; src.none++; continue; }
      src[from]++;
      /* FR-8.10 三档：数据不足只看这家企业自身的实绩天数，与天气罕见与否无关 */
      var t = (vdays < 2) ? '数据不足' : ((scIdx >= 0 && n >= 1) ? '优秀' : '正常');
      tier[t]++;
      var fac = pf ? (pf[assign] || 1) : 1;
      byPlan[assign] = byPlan[assign] || { count:0, wan:0 };
      byPlan[assign].count++;
      var contrib = val / 10000 * o.ratio * fac;
      byPlan[assign].wan += contrib;
      pool.push({ i:i, imp:false, city:D.cities[u[0]], ind:D.inds[u[1]], assign:assign, pk:pk,
                  vdays:vdays, n:n, capScene:cs, base:base, cross:cross, val:val,
                  from:from, tier:t, fac:fac, contrib:contrib,
                  excellent:(t === '优秀') });
    }
    /* 导入的二级用户：没有历史实绩，按「数据不足」档、以 接入容量 × 可调比例 作为基准能力入池。
       开通方案不在所选方案里的不入池；可调比例由页面按负荷类型解析好再传进来。 */
    st.imported = 0;
    EXTRA.forEach(function (x, j) {
      st.total++;
      var val0 = (+x.cap || 0) * (Math.max(0, +x.ratioUsed || 0) / 100);
      if (!(val0 > 0)) return;
      st.valid++;
      if (o.region !== '全省' && x.city !== o.region) return;
      st.inRegion++;
      if (o.plans.indexOf(x.plan) < 0) { st.noPlan++; return; }
      st.assigned++; st.imported++;
      src.base++; tier['数据不足']++;
      var fac2 = pf ? (pf[x.plan] || 1) : 1;
      var c2 = val0 / 10000 * o.ratio * fac2;
      byPlan[x.plan] = byPlan[x.plan] || { count:0, wan:0 };
      byPlan[x.plan].count++; byPlan[x.plan].wan += c2;
      pool.push({ i:-1 - j, imp:true, name:x.name, cls:x.cls || null, type:x.type, oper:x.oper || '',
                  city:x.city, ind:x.type || '导入', assign:x.plan, pk:PKEY[x.plan],
                  vdays:0, n:0, capScene:0, base:val0, cross:val0, val:val0,
                  from:'base', tier:'数据不足', fac:fac2, contrib:c2, excellent:false });
    });
    return { pool:pool, st:st, tier:tier, src:src, byPlan:byPlan,
             hitUsers:hitUsers, scIdx:scIdx, pf:pf };
  }

  /* ── 六步：排序与缺口分配（镜像后端 dispatch） ───────────────────── */
  function dispatch(pool, o) {
    var capLimit = 0, i;
    for (i = 0; i < pool.length; i++) capLimit += pool[i].contrib;
    var gap = Math.max(0, +o.gap || 0);
    for (i = 0; i < pool.length; i++) pool[i].dispatch = 0;
    if (gap <= 0) {
      return { capLimit:capLimit, gap:0, satisfiable:true, completion:100,
               selected:[], served:0, concentration:0, mode:'无缺口' };
    }
    var satisfiable = capLimit >= gap;
    var completion = Math.min(capLimit, gap) / gap * 100;
    var selected = [], served = 0, ordered;
    if (!satisfiable) {                                   // FR-8.8 不可满足：全员调动
      for (i = 0; i < pool.length; i++) { pool[i].dispatch = pool[i].contrib; selected.push(pool[i]); }
      served = capLimit;
      ordered = pool.slice();
    } else if (o.strategy === 'breadth') {                // FR-8.7 广度优先：等比例
      var fr = capLimit > 0 ? gap / capLimit : 0;
      for (i = 0; i < pool.length; i++) { pool[i].dispatch = pool[i].contrib * fr; selected.push(pool[i]); }
      served = gap;
      ordered = pool.slice();
    } else {                                              // FR-8.6 大用户优先：排序累计
      var pd = o.prefPD && o.plans.indexOf('集中检修') >= 0 &&
               (o.plans.indexOf('移峰填谷') >= 0 || o.plans.indexOf('需求响应') >= 0);
      ordered = pool.slice().sort(function (a, b) {
        /* 场景优先：有该场景实绩的用户在所有策略中恒置顶 */
        var ka = a.excellent ? 0 : 1, kb = b.excellent ? 0 : 1;
        if (ka !== kb) return ka - kb;
        if (pd) {
          var pa = (a.assign !== '集中检修') ? 0 : 1, pb = (b.assign !== '集中检修') ? 0 : 1;
          if (pa !== pb) return pa - pb;
        }
        return b.contrib - a.contrib;
      });
      var acc = 0;
      for (i = 0; i < ordered.length; i++) {
        if (acc >= gap) { ordered[i].dispatch = 0; continue; }
        ordered[i].dispatch = ordered[i].contrib;
        acc += ordered[i].contrib;
        selected.push(ordered[i]);
      }
      served = acc;
    }
    var disp = selected.map(function (x) { return x.dispatch; }).sort(function (a, b) { return b - a; });
    var top3 = (disp[0] || 0) + (disp[1] || 0) + (disp[2] || 0);
    return { capLimit:capLimit, gap:gap, satisfiable:satisfiable, completion:completion,
             selected:selected, served:served, ordered:ordered,
             concentration: served > 0 ? top3 / served * 100 : 0,
             mode: satisfiable ? (o.strategy === 'breadth' ? '等比例' : '排序累计') : '全员调动' };
  }

  function agg(selected, key) {
    var m = {};
    selected.forEach(function (x) {
      if (x.dispatch <= 0) return;
      var k = x[key] || '其他';
      m[k] = m[k] || { count:0, wan:0 };
      m[k].count++; m[k].wan += x.dispatch;
    });
    return m;
  }

  function solve(o) {
    var b = buildPool(o);
    var d = dispatch(b.pool, o);
    var tierSel = { '优秀':{count:0,wan:0}, '正常':{count:0,wan:0}, '数据不足':{count:0,wan:0} };
    var excN = 0;
    d.selected.forEach(function (x) {
      if (x.dispatch <= 0) return;
      var t = tierSel[x.tier]; t.count++; t.wan += x.dispatch;
      if (x.excellent) excN++;
    });
    /* 自检：恒等式必须逐条成立，任何一条不成立都说明上面某一步算错了 */
    var sumContrib = 0, sumDisp = 0;
    b.pool.forEach(function (x) { sumContrib += x.contrib; });
    d.selected.forEach(function (x) { sumDisp += x.dispatch; });
    var chk = {
      poolIdent:  { a:b.pool.length, b:b.tier['优秀'] + b.tier['正常'] + b.tier['数据不足'] },
      srcIdent:   { a:b.pool.length, b:b.src.scene + b.src.base + b.src.cross },
      capIdent:   { a:d.capLimit,    b:sumContrib },
      servedIdent:{ a:d.served,      b:sumDisp },
      dropIdent:  { a:b.st.assigned, b:b.pool.length + b.st.dropped }
    };
    for (var k in chk) if (chk.hasOwnProperty(k)) {
      chk[k].dev = Math.abs(chk[k].a - chk[k].b);
      chk[k].ok = chk[k].dev < 1e-6;
    }
    // 与线上接口对答案时只比建档用户那一部分（线上不含导入用户）
    var capDoc = 0, capImp = 0, dispImp = 0, nImpSel = 0;
    b.pool.forEach(function (x) { if (x.imp) capImp += x.contrib; else capDoc += x.contrib; });
    d.selected.forEach(function (x) { if (x.imp && x.dispatch > 0) { dispImp += x.dispatch; nImpSel++; } });
    return { o:o, capDoc:capDoc, capImp:capImp, dispImp:dispImp, nImpSel:nImpSel,
             pool:b.pool, st:b.st, tier:b.tier, src:b.src, byPlan:b.byPlan,
             hitUsers:b.hitUsers, scIdx:b.scIdx, pf:b.pf, d:d,
             tierSel:tierSel, excN:excN, chk:chk,
             city:agg(d.selected, 'city'), ind:agg(d.selected, 'ind') };
  }

  /* 场景信息表里该场景该方案的那一行 */
  function tableRow(sceneKey, plan) {
    if (!TBL || !TBL.rows) return null;
    for (var i = 0; i < TBL.rows.length; i++) {
      if (TBL.rows[i].key === sceneKey && TBL.rows[i].plan === plan) return TBL.rows[i];
    }
    return null;
  }

  return { load:load, ready:ready, data:data, table:table, sceneName:sceneName, setExtra:setExtra,
           solve:solve, buildPool:buildPool, dispatch:dispatch, tableRow:tableRow,
           PRI:PRI, PKEY:PKEY };
})();
