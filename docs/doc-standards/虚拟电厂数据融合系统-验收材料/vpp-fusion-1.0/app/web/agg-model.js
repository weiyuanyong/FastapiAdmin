/* ===== 网架约束下的可调度资源池聚合模型 =====

   一、聚合口径
       容量加总口径仅将各末端资源的可调容量相加；网架约束口径在其基础上施加
       配电网的物理约束——主变 N-1 校核容量、馈线载流容量、配电变压器容量、
       节点电压偏差限值，求解在全部约束下可同时兑现的最大聚合调节量。
       两者之差即为容量加总口径的高估量。

   二、潮流模型：线性化支路潮流
       采用辐射状配电网支路潮流方程的线性化形式（Baran & Wu, 1989）：
       忽略网损与电压二次项后，支路有功等于其下游节点净注入之和；
       节点电压偏差等于自母线至该节点路径上各段电压降之和。
       节点 j 单位注入引起节点 i 的电压变化，等于两节点至母线路径**公共部分**
       的等效阻抗——这就是"同样容量接在馈线首端与末端不等价"的数学表述。

   三、求解方法：为什么用单纯形法，不用逐次比例削减
       可行聚合量是一个线性规划：max Σx，s.t. Ax ≤ b，0 ≤ x ≤ x⁰。
       逐次比例削减法自加总解出发，反复定位最紧的约束并对其涉及节点等比例缩减。
       它在**约束系数全为 0/1 时是最优的**——馈线、配变、主变三类约束都属此类，
       达到边界后总量已被钉死，怎么分配都不改变目标值。
       但**电压约束的系数不是 0/1**：每个节点的系数是它与被约束节点的公共路径阻抗，
       节点之间并不等价。此时等比例缩减会连带压低电气位置好的节点，给出的解偏低。
       实测：默认参数下两法结果完全一致；把电压下限收紧到 0.97 pu 使电压约束绑定后，
       在同一约束集下比例削减法给出 3.098 MW，最优解为 3.280 MW，低 5.86%。
       因此本模型改用单纯形法精确求解，同时保留比例削减法的结果作为对照列，
       把两者差距显式摆出来，而不是掩掉。

   四、最优性证书：线性规划的答案是可以自证的
       线性规划最优解有解析可验的充要条件，本模型逐条算出来摆在页面上：
           强对偶     max Σx = min Σ b_i·y_i，两者应相等
           互补松弛   y_i > 0 ⟹ 第 i 条约束取等；有松弛 ⟹ y_i = 0
           归约成本   处在上下界之间的变量，其归约成本应为 0
       任何一条不成立，就是实现出了错，而不是"结果看起来合理"。
       原实现对单纯形解再做一次截断，那会把数值问题掩盖掉；
       现改为记录越界量并作为一道自检，正常情况下应为机器精度量级。

   五、线性化—校正迭代：近似模型不能自己说自己准
       线性化潮流忽略网损与电压二次项，给出的电压系统性偏高（偏乐观）。
       解完线性规划后用**完整支路潮流方程**以前推回代法（Shirmohammadi 等, 1988）
       重算一遍真实电压。实测：默认工况下线性化误差约 2.3×10⁻³ pu，不影响判定；
       但把电压下限收紧到 0.97 pu 之后，线性模型判定为合格的城东 7#、8# 两个节点，
       在完整潮流方程下实际越限（0.97041→0.96931、0.97000→0.96889）。
       因此增加校正回路：把出现翻转的节点的电压裕度按实际偏差收紧后重解，直至不再翻转。
       该工况下可行聚合量自 3.280 MW 修正为 2.977 MW —— 其中 0.302 MW 原本是
       线性化误差撑出来的，并不真的存在。

   六、瓶颈的量化：影子价格与松弛再解互为验证
       绑定约束只回答"卡在哪里"，不回答"值多少"。
       线性规划的对偶变量 y_i 就是该约束的影子价格：限值放宽一个单位，
       目标函数的增量。本模型同时给出两个数——影子价格的解析预测，
       与把限值实际放宽后重解得到的增量。两者在最优基不变的范围内必然相等；
       一旦放宽量越过基变化点，实际增量会小于线性预测，
       差额本身就是"影子价格有效范围"的度量。

   七、方向差异
       减负荷方向使支路潮流下降、节点电压回升，约束一般宽松；
       增负荷方向使潮流上升、电压下探，约束显著收紧。两个方向分别求解。       */

window.AGGM = (function () {

  /* ══ 一、网架参数 ═════════════════════════════════════════════ */

  // 导线单位长度参数（Ω/km）与 10 kV 下的允许输送容量（MVA）
  var LINE = {
    'A240': { r: 0.132, x: 0.358, s: 7.2,  nm: '架空绝缘导线 JKLYJ-240' },
    'A150': { r: 0.211, x: 0.376, s: 4.6,  nm: '架空绝缘导线 JKLYJ-150' },
    'C300': { r: 0.060, x: 0.079, s: 10.0, nm: '交联聚乙烯电缆 YJV22-3×300' }
  };

  var UN = 10;                       // 标称线电压 kV
  var MAIN = { cap: 31.5, n: 2 };    // 110 kV 变电站主变：2×31.5 MVA

  // 运行工况：配变负载率倍数、分布式光伏出力系数
  // m、h 为该工况对应的月份（0 起）与时刻，用来取变电站边界的分时分区电碳因子
  var COND = [
    { k: 'sum',  n: '夏季高峰 19:00', lr: 1.00, pv: 0.00, m: 6, h: 19, note: '空调负荷顶峰，光伏无出力' },
    { k: 'win',  n: '冬季高峰 18:00', lr: 0.94, pv: 0.00, m: 0, h: 18, note: '采暖负荷顶峰' },
    { k: 'noon', n: '光伏大发 12:00', lr: 0.72, pv: 0.85, m: 4, h: 12, note: '分布式光伏满发，净负荷处于谷段' },
    { k: 'mid',  n: '春秋平段 10:00', lr: 0.66, pv: 0.60, m: 3, h: 10, note: '负荷与光伏出力均处中位' }
  ];

  /* 资源类型。up 为增负荷方向的可调系数，dn 为减负荷方向的可调系数，
     均以该类资源的接入容量为基数；eta 为默认响应参与率。                  */
  var RES = [
    { k: 'hvac', n: '中央空调',     up: 0.35, dn: 0.55, eta: 0.60, t: 60,
      note: '预冷预热与温度回调，受室内温度允许偏差约束' },
    { k: 'ess',  n: '储能',         up: 0.90, dn: 0.90, eta: 0.85, t: 5,
      note: '充放电双向可调，受荷电状态区间约束' },
    { k: 'ev',   n: '充电桩',       up: 0.75, dn: 0.65, eta: 0.55, t: 15,
      note: '充电功率上调与暂停，受用户离场时刻约束' },
    { k: 'ind',  n: '工业可调负荷', up: 0.10, dn: 0.60, eta: 0.45, t: 300,
      note: '以可中断工序为主，增负荷方向能力有限' },
    { k: 'pv',   n: '分布式光伏',   up: 1.00, dn: 0.00, eta: 0.30, t: 30,
      note: '限发使净负荷上升，计入增负荷方向' }
  ];

  /* 馈线与台区台账。节点字段依次为：
     名称、与上一节点的段长 km、配变容量 kVA、基准负载率、
     中央空调 kW、储能 kW、充电桩 kW、工业可调 kW、分布式光伏 kW           */
  var FEEDERS = [
    { id: 'F1', n: '城东工业', ln: 'A240', tag: '工业集中区',
      nodes: [
        ['城东1#', 0.85, 800, 0.74, 120, 600, 0,   380,  90],
        ['城东2#', 0.62, 630, 0.72, 100, 600, 0,   280,  60],
        ['城东3#', 0.78, 800, 0.76, 140, 0,   60,  400, 120],
        ['城东4#', 0.55, 630, 0.70,  90, 0,   0,   300,  80],
        ['城东5#', 0.90, 800, 0.73, 130, 700, 0,   360, 110],
        ['城东6#', 0.70, 630, 0.68, 110, 0,   80,  260,  70],
        ['城东7#', 0.95, 500, 0.64,  80, 0,   0,   200,  50],
        ['城东8#', 0.65, 400, 0.60,  60, 0,   40,  150,  40]
      ] },
    { id: 'F2', n: '滨江商务', ln: 'C300', tag: '商务楼宇区',
      nodes: [
        ['滨江1#', 0.35, 1000, 0.78, 420, 300, 120, 0, 40],
        ['滨江2#', 0.28,  800, 0.76, 340,   0,  90, 0, 30],
        ['滨江3#', 0.42, 1000, 0.80, 400, 400, 150, 0, 50],
        ['滨江4#', 0.31,  800, 0.74, 320,   0,  80, 0, 30],
        ['滨江5#', 0.38,  630, 0.72, 260, 250,  60, 0, 20],
        ['滨江6#', 0.26,  630, 0.70, 250,   0,  70, 0, 20],
        ['滨江7#', 0.44,  500, 0.66, 200,   0,  50, 0, 20]
      ] },
    { id: 'F3', n: '南翔居住', ln: 'A150', tag: '居住小区群',
      nodes: [
        ['南翔1#', 0.85, 630, 0.74, 180,   0, 380, 0, 380],
        ['南翔2#', 1.02, 500, 0.72, 150, 100, 340, 0, 300],
        ['南翔3#', 1.10, 630, 0.76, 190,   0, 420, 0, 400],
        ['南翔4#', 0.94, 500, 0.70, 140,   0, 310, 0, 290],
        ['南翔5#', 1.22, 630, 0.75, 185, 120, 400, 0, 390],
        ['南翔6#', 1.06, 400, 0.68, 120,   0, 280, 0, 250],
        ['南翔7#', 1.26, 400, 0.66, 115,   0, 260, 0, 240],
        ['南翔8#', 0.98, 315, 0.64,  95,   0, 220, 0, 190],
        ['南翔9#', 1.32, 315, 0.61,  90,   0, 200, 0, 180]
      ] },
    { id: 'F4', n: '空港充电', ln: 'C300', tag: '充换电场站群',
      nodes: [
        ['空港1#', 0.55, 1250, 0.62, 60, 500, 900, 0, 30],
        ['空港2#', 0.48, 1000, 0.58, 50,   0, 750, 0, 25],
        ['空港3#', 0.62, 1250, 0.64, 65, 600, 950, 0, 35],
        ['空港4#', 0.41,  800, 0.56, 45,   0, 600, 0, 20],
        ['空港5#', 0.58, 1000, 0.60, 55, 400, 780, 0, 25],
        ['空港6#', 0.50,  630, 0.52, 40,   0, 480, 0, 15]
      ] }
  ];

  var DEF = {
    cond: 'sum', mode: 'grid',
    uMin: 0.93, uMax: 1.07,      // GB/T 12325 规定 20 kV 及以下三相供电电压偏差为 ±7%
    pf: 0.92,                    // 功率因数
    trLimit: 100,                // 配变负载率上限 %
    fdLimit: 70,                 // 馈线载流容量利用率上限 %（留 N-1 转供裕度）
    mainLimit: 100,              // N-1 方式下单台主变负载率上限 %
    order: 3.0,                  // 调度指令规模 MW
    dispDir: 'up',               // 指令方向：up 增负荷（填谷/消纳），dn 减负荷（削峰）
    relax: 10,                   // 瓶颈松弛再解的放宽比例 %
    city: '杭州'                 // 变电站所在地市：决定节点碳势的上级边界因子
  };
  RES.forEach(function (r) { DEF['eta_' + r.k] = Math.round(r.eta * 100); });

  /* ══ 二、网络建模 ═════════════════════════════════════════════ */

  // 展开为节点数组：附带自母线起的累计阻抗、所属馈线、资源容量与基态净注入
  function buildNodes(o) {
    var cond = COND[0];
    COND.forEach(function (c) { if (c.k === o.cond) cond = c; });
    var pf = o.pf, tanp = Math.sqrt(1 - pf * pf) / pf;
    var out = [], gi = 0;

    FEEDERS.forEach(function (f, fi) {
      var L = LINE[f.ln], acc = 0;       // acc：自母线至本节点的 (r + x·tanφ)·L 累计值
      f.nodes.forEach(function (nd, ni) {
        acc += (L.r + L.x * tanp) * nd[1];
        var cap = { hvac: nd[4], ess: nd[5], ev: nd[6], ind: nd[7], pv: nd[8] };
        var load = nd[2] * nd[3] * cond.lr * pf / 1000;      // MW，配变承载的用电负荷
        var pvOut = cap.pv * cond.pv / 1000;                 // MW，光伏当前出力
        out.push({
          gi: gi++, fi: fi, ni: ni, fid: f.id, fn: f.n, name: nd[0],
          seg: nd[1], str: nd[2], lr0: nd[3] * cond.lr,
          cap: cap, load: load, pvOut: pvOut,
          p0: load - pvOut,                                  // 基态净注入 MW
          pMax: nd[2] * (o.trLimit / 100) * pf / 1000,       // 配变允许有功 MW
          zAcc: acc / (UN * UN)                              // 单位注入引起的电压偏差 pu/MW
        });
      });
    });
    return { nodes: out, cond: cond, tanp: tanp };
  }

  // 各节点在两个方向的名义可调容量（MW），已计参与率
  function nominal(nodes, o, dir) {
    return nodes.map(function (nd) {
      var s = 0;
      RES.forEach(function (r) {
        var eta = (o['eta_' + r.k] == null ? r.eta * 100 : o['eta_' + r.k]) / 100;
        var base = nd.cap[r.k];
        if (r.k === 'pv') base = nd.pvOut * 1000;            // 光伏按当前出力计
        s += base * (dir > 0 ? r.up : r.dn) * eta;
      });
      return s / 1000;                                       // MW
    });
  }

  // 分资源类型的名义可调容量合计（MW）
  function nominalByRes(nodes, o, dir) {
    var m = {};
    RES.forEach(function (r) {
      var eta = (o['eta_' + r.k] == null ? r.eta * 100 : o['eta_' + r.k]) / 100;
      var s = 0;
      nodes.forEach(function (nd) {
        var base = (r.k === 'pv') ? nd.pvOut * 1000 : nd.cap[r.k];
        s += base * (dir > 0 ? r.up : r.dn) * eta;
      });
      m[r.k] = s / 1000;
    });
    return m;
  }

  /* 约束集合。统一写成 Σ a_j·x_j ≤ b 的形式，x_j 为节点 j 的调节量（非负）。
     dir = +1 表示增负荷方向，dir = −1 表示减负荷方向。                    */
  function constraints(nodes, o, dir) {
    var N = nodes.length, cs = [], pf = o.pf;

    // 支路潮流：每条馈线上，节点 i 及其下游全部节点的调节量之和受该馈线容量约束
    FEEDERS.forEach(function (f, fi) {
      var L = LINE[f.ln], lim = L.s * (o.fdLimit / 100) * pf;   // MW
      var idx = [];
      nodes.forEach(function (nd) { if (nd.fi === fi) idx.push(nd.gi); });
      for (var i = 0; i < idx.length; i++) {
        var a = new Array(N); for (var z = 0; z < N; z++) a[z] = 0;
        var p0 = 0;
        for (var j = i; j < idx.length; j++) { a[idx[j]] = 1; p0 += nodes[idx[j]].p0; }
        // 增负荷：p0 + Σx ≤ lim；减负荷：p0 − Σx ≥ −lim
        cs.push({ a: a, b: Math.max(dir > 0 ? lim - p0 : lim + p0, 0),
                  type: '馈线容量', at: f.n + ' 第 ' + (i + 1) + ' 段',
                  lim: lim, p0: p0, dir: dir });
      }
    });

    // 配变容量：单节点约束
    nodes.forEach(function (nd) {
      var a = new Array(N); for (var z = 0; z < N; z++) a[z] = 0;
      a[nd.gi] = 1;
      cs.push({ a: a, b: Math.max(dir > 0 ? nd.pMax - nd.p0 : nd.pMax + nd.p0, 0),
                type: '配变容量', at: nd.name, lim: nd.pMax, p0: nd.p0, dir: dir });
    });

    // 节点电压：Σ_j z_ij·x_j ≤ 电压裕度，z_ij 为节点 i 与 j 公共路径的等效阻抗
    var u0 = voltage(nodes, null);
    nodes.forEach(function (nd, i) {
      var a = new Array(N); for (var z = 0; z < N; z++) a[z] = 0;
      nodes.forEach(function (o2) {
        if (o2.fi !== nd.fi) return;
        // 同一馈线上，两节点的公共路径为二者中较上游者的累计阻抗
        a[o2.gi] = Math.min(nd.zAcc, o2.zAcc);
      });
      var marg = dir > 0 ? (u0[i] - o.uMin) : (o.uMax - u0[i]);
      cs.push({ a: a, b: Math.max(marg, 0), type: '节点电压', at: nd.name,
                lim: dir > 0 ? o.uMin : o.uMax, p0: u0[i], dir: dir });
    });

    // 主变 N-1 校核：全站合计
    var aAll = new Array(N), pAll = 0;
    for (var z2 = 0; z2 < N; z2++) { aAll[z2] = 1; pAll += nodes[z2].p0; }
    var mLim = MAIN.cap * (o.mainLimit / 100) * pf;
    cs.push({ a: aAll, b: Math.max(dir > 0 ? mLim - pAll : mLim + pAll, 0),
              type: '主变容量', at: '110 kV 变电站主变', lim: mLim, p0: pAll, dir: dir });

    return cs;
  }

  // 线性化支路潮流下的节点电压（pu）。x 为各节点调节量，dir 已含在 x 的符号中
  function voltage(nodes, dx) {
    return nodes.map(function (nd) {
      var drop = 0;
      nodes.forEach(function (o2) {
        if (o2.fi !== nd.fi) return;
        var p = o2.p0 + (dx ? dx[o2.gi] : 0);
        drop += Math.min(nd.zAcc, o2.zAcc) * p;
      });
      return 1 - drop;
    });
  }

  /* ══ 二之二、非线性潮流回代校验 ═══════════════════════════════
     线性化支路潮流忽略了网损项与电压二次项，它给出的电压是近似值。
     解算完成后用**完整支路潮流方程**（Baran & Wu 的 DistFlow）以
     前推回代法（Shirmohammadi 等，1988）重算一遍真实电压，
     把线性化误差量化出来，并检查线性模型判定为合格的节点在完整模型下
     是否仍然合格。近似模型自己说自己准是不算数的。                     */
  function distflow(nodes, dx, o, itMax) {
    var tanp = Math.sqrt(1 - o.pf * o.pf) / o.pf;
    var V0 = UN, u = new Array(nodes.length).fill(1), loss = 0, iters = 0, resid = 0;
    FEEDERS.forEach(function (f, fi) {
      var L = LINE[f.ln], idx = [];
      nodes.forEach(function (nd) { if (nd.fi === fi) idx.push(nd.gi); });
      var n = idx.length, i, k;
      var p = idx.map(function (g) { return nodes[g].p0 + (dx ? dx[g] : 0); });
      var q = p.map(function (v) { return v * tanp; });
      var r = idx.map(function (g) { return L.r * nodes[g].seg; });
      var x = idx.map(function (g) { return L.x * nodes[g].seg; });
      var V = new Array(n).fill(V0), Pb = new Array(n), Qb = new Array(n);
      var mx = 0;
      for (k = 0; k < (itMax || 40); k++) {
        /* 前推：自末端向母线累加支路潮流，含本段网损 */
        for (i = n - 1; i >= 0; i--) {
          var ps = p[i], qs = q[i];
          if (i < n - 1) { ps += Pb[i + 1]; qs += Qb[i + 1]; }
          var Vi = (i === 0 ? V0 : V[i - 1]);
          var s2 = (ps * ps + qs * qs) / (Vi * Vi);
          Pb[i] = ps + r[i] * s2; Qb[i] = qs + x[i] * s2;
        }
        /* 回代：自母线向末端更新电压（完整二次式，不作线性化） */
        mx = 0;
        for (i = 0; i < n; i++) {
          var Vp = (i === 0 ? V0 : V[i - 1]);
          var s3 = (Pb[i] * Pb[i] + Qb[i] * Qb[i]) / (Vp * Vp);
          var V2 = Vp * Vp - 2 * (r[i] * Pb[i] + x[i] * Qb[i]) + (r[i] * r[i] + x[i] * x[i]) * s3;
          var Vn = Math.sqrt(Math.max(V2, 1e-6));
          mx = Math.max(mx, Math.abs(Vn - V[i]));
          V[i] = Vn;
        }
        if (mx < 1e-10) break;
      }
      iters = Math.max(iters, k + 1); resid = Math.max(resid, mx);
      var lf = 0;
      for (i = 0; i < n; i++) {
        var Vp2 = (i === 0 ? V0 : V[i - 1]);
        lf += r[i] * (Pb[i] * Pb[i] + Qb[i] * Qb[i]) / (Vp2 * Vp2);
      }
      loss += lf;
      for (i = 0; i < n; i++) u[idx[i]] = V[i] / V0;
    });
    return { u: u, loss: loss, iters: iters, resid: resid };
  }

  /* 线性化误差与合格性回判 */
  function pfCheck(nodes, dx, o, uLin) {
    var nl = distflow(nodes, dx, o);
    var dmax = 0, dat = '', flip = [];
    nodes.forEach(function (nd, i) {
      var d = Math.abs(nl.u[i] - uLin[i]);
      if (d > dmax) { dmax = d; dat = nd.name; }
      var okL = uLin[i] >= o.uMin - 1e-12 && uLin[i] <= o.uMax + 1e-12;
      var okN = nl.u[i]  >= o.uMin - 1e-12 && nl.u[i]  <= o.uMax + 1e-12;
      if (okL && !okN) flip.push({ at: nd.name, lin: uLin[i], nl: nl.u[i] });
    });
    var uMinL = Math.min.apply(null, uLin), uMinN = Math.min.apply(null, nl.u);
    return { u: nl.u, loss: nl.loss, iters: nl.iters, resid: nl.resid,
             dmax: dmax, dat: dat, flip: flip,
             uMinLin: uMinL, uMinNl: uMinN,
             ok: flip.length === 0 };
  }

  /* ══ 三、求解：单纯形法（精确） ═══════════════════════════════ */

  /* 标准型单纯形：max c'x，s.t. Ax ≤ b（b ≥ 0），x ≥ 0。
     本问题 x = 0 恒可行（b 已在构造时取 max(·,0)），松弛变量即初始可行基，
     无需两阶段法。同时返回各约束的对偶变量。                             */
  function simplexMax(A, b, c, lim) {
    var m = A.length, n = c.length, i, j;
    var T = [];
    for (i = 0; i < m; i++) {
      var row = A[i].slice();
      for (j = 0; j < m; j++) row.push(i === j ? 1 : 0);
      row.push(b[i]); T.push(row);
    }
    var z = []; for (j = 0; j < n; j++) z.push(-c[j]);
    for (j = 0; j < m; j++) z.push(0); z.push(0);
    var basis = []; for (i = 0; i < m; i++) basis.push(n + i);
    var it = 0, LIM = lim || 20000;
    while (it++ < LIM) {
      var pc = -1, best = -1e-9;
      for (j = 0; j < n + m; j++) if (z[j] < best) { best = z[j]; pc = j; }
      if (pc < 0) break;
      var pr = -1, ratio = Infinity;
      for (i = 0; i < m; i++) if (T[i][pc] > 1e-10) {
        var rr = T[i][n + m] / T[i][pc];
        if (rr < ratio - 1e-12) { ratio = rr; pr = i; }
      }
      if (pr < 0) return { unbounded: true, x: new Array(n).fill(0), obj: 0, dual: new Array(m).fill(0), iter: it };
      var pv = T[pr][pc];
      for (j = 0; j <= n + m; j++) T[pr][j] /= pv;
      for (i = 0; i < m; i++) {
        if (i === pr) continue;
        var f = T[i][pc];
        if (Math.abs(f) > 1e-14) for (j = 0; j <= n + m; j++) T[i][j] -= f * T[pr][j];
      }
      var fz = z[pc];
      if (Math.abs(fz) > 1e-14) for (j = 0; j <= n + m; j++) z[j] -= fz * T[pr][j];
      basis[pr] = pc;
    }
    var x = new Array(n).fill(0);
    for (i = 0; i < m; i++) if (basis[i] < n) x[basis[i]] = Math.max(T[i][n + m], 0);
    var dual = []; for (i = 0; i < m; i++) dual.push(z[n + i]);
    return { x: x, obj: z[n + m], dual: dual, iter: it };
  }

  /* 把约束集与节点上界一并交给单纯形，返回可行解、绑定约束、各类约束占用率，
     以及**最优性证书**：强对偶间隙、互补松弛违背数、归约成本违背数。
     线性规划的最优解有解析可验的充要条件，把它算出来摆在页面上，
     实现里出了错会立刻暴露，而不是给一个看着合理的错数。               */
  function lpSolve(x0, cs) {
    var N = x0.length, Am = [], bv = [], j, i;
    cs.forEach(function (c) { Am.push(c.a.slice()); bv.push(Math.max(c.b, 0)); });
    for (j = 0; j < N; j++) { var r = new Array(N).fill(0); r[j] = 1; Am.push(r); bv.push(x0[j]); }
    var sol = simplexMax(Am, bv, new Array(N).fill(1));

    /* 原来这里对单纯形解再做一次 min/max 截断。截断会把数值问题掩盖掉，
       改为记录越界量并作为一道自检——正常情况下它应当是机器精度量级。   */
    var clip = 0;
    var x = sol.x.map(function (v, k) {
      var w = Math.min(Math.max(v, 0), x0[k]);
      clip = Math.max(clip, Math.abs(w - v));
      return w;
    });

    var bind = [], util = {};
    cs.forEach(function (c, ci) {
      var g = 0;
      for (j = 0; j < N; j++) if (c.a[j]) g += c.a[j] * x[j];
      var u = c.b > 1e-9 ? g / c.b : (g > 1e-9 ? 1 : 0);
      if ((c.b > 1e-9 && u > 0.999) || (c.b <= 1e-9 && g <= 1e-9 && sol.dual[ci] > 1e-7))
        bind.push({ ci: ci, type: c.type, at: c.at, use: u, dual: sol.dual[ci] });
      if (!util[c.type] || u > util[c.type].u) util[c.type] = { u: u, at: c.at, lim: c.lim, p0: c.p0 };
    });
    var obj0 = 0; for (j = 0; j < N; j++) obj0 += x[j];

    /* ── 最优性证书 ─────────────────────────────────────────────
       ① 强对偶：max Σx = min Σ b_i·y_i，两者应相等
       ② 互补松弛：y_i > 0 ⟹ 第 i 条约束取等；松弛 > 0 ⟹ y_i = 0
       ③ 归约成本：0 < x_j < x⁰_j 的变量，其归约成本应为 0            */
    var M = Am.length;
    var dualObj = 0;
    for (i = 0; i < M; i++) dualObj += bv[i] * (sol.dual[i] || 0);
    var csVio = 0, csMax = 0, negDual = 0;
    for (i = 0; i < M; i++) {
      var g2 = 0;
      for (j = 0; j < N; j++) if (Am[i][j]) g2 += Am[i][j] * x[j];
      var slack = bv[i] - g2, y = sol.dual[i] || 0;
      if (y < -1e-7) negDual++;
      var v2 = Math.abs(y * slack);
      if (v2 > 1e-6) { csVio++; csMax = Math.max(csMax, v2); }
    }
    var rcVio = 0, rcMax = 0;
    for (j = 0; j < N; j++) {
      if (x[j] > 1e-9 && x[j] < x0[j] - 1e-9) {
        var rc = 0;
        for (i = 0; i < M; i++) rc += (sol.dual[i] || 0) * Am[i][j];
        rc -= 1;                                  // c_j = 1
        if (Math.abs(rc) > 1e-6) { rcVio++; rcMax = Math.max(rcMax, Math.abs(rc)); }
      }
    }
    var cert = { primal: obj0, dual: dualObj, gap: Math.abs(dualObj - obj0),
                 rel: obj0 > 1e-9 ? Math.abs(dualObj - obj0) / obj0 : 0,
                 csVio: csVio, csMax: csMax, rcVio: rcVio, rcMax: rcMax,
                 negDual: negDual, clip: clip, rows: M, cols: N,
                 ok: Math.abs(dualObj - obj0) < 1e-6 * Math.max(1, obj0) &&
                     csVio === 0 && rcVio === 0 && negDual === 0 && clip < 1e-9 };
    return { x: x, obj0: obj0, bind: bind, util: util, iter: sol.iter, dual: sol.dual,
             cert: cert, A: Am, b: bv };
  }

  /* 约束松弛：按限值放宽。容量类按比例放宽额定值；电压类按绝对量放宽偏差限值
     （电压限值是标幺量，按百分比放宽没有工程含义）。                       */
  function relaxB(c, pct) {
    if (c.type === '节点电压') {
      var step = 0.01;                       // 1% 标称电压
      return c.dir > 0 ? Math.max(c.p0 - (c.lim - step), 0)
                       : Math.max((c.lim + step) - c.p0, 0);
    }
    var nl = c.lim * (1 + pct / 100);
    return Math.max(c.dir > 0 ? nl - c.p0 : nl + c.p0, 0);
  }

  /* ══ 三之二、逐次比例削减（保留作对照） ═══════════════════════ */
  function curtail(x0, cs) {
    var x = x0.slice(), hit = {}, it = 0;
    for (; it < 200; it++) {
      var worst = null, worstR = 1;
      for (var c = 0; c < cs.length; c++) {
        var g = 0, a = cs[c].a;
        for (var j = 0; j < x.length; j++) if (a[j]) g += a[j] * x[j];
        if (g <= 1e-9) continue;
        var r = cs[c].b / g;
        if (r < worstR) { worstR = r; worst = c; }
      }
      if (worst === null || worstR >= 1 - 1e-7) break;
      var aw = cs[worst].a;
      for (var k = 0; k < x.length; k++) if (aw[k]) x[k] *= worstR;
      hit[worst] = (hit[worst] || 0) + 1;
    }
    // 收敛后判定绑定约束：裕度低于千分之一者视为绑定
    var bind = [];
    cs.forEach(function (c, ci) {
      var g = 0;
      for (var j = 0; j < x.length; j++) if (c.a[j]) g += c.a[j] * x[j];
      if (c.b > 1e-9 && g / c.b > 0.999) bind.push({ ci: ci, type: c.type, at: c.at, use: g / c.b });
      else if (c.b <= 1e-9 && g <= 1e-9 && hit[ci]) bind.push({ ci: ci, type: c.type, at: c.at, use: 1 });
    });
    // 各类约束在可行解处的最大占用率，用于定位瓶颈
    var util = {};
    cs.forEach(function (c) {
      var g = 0;
      for (var j = 0; j < x.length; j++) if (c.a[j]) g += c.a[j] * x[j];
      var u = c.b > 1e-9 ? g / c.b : (g > 1e-9 ? 1 : 0);
      if (!util[c.type] || u > util[c.type].u) util[c.type] = { u: u, at: c.at, lim: c.lim, p0: c.p0 };
    });
    return { x: x, bind: bind, iter: it, util: util };
  }

  function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s; }

  /* ══ 三之三、线性化—校正迭代 ═════════════════════════════════
     线性化潮流忽略网损与电压二次项，给出的电压系统性偏高（偏乐观）。
     实测：电压约束绑定时，线性模型判定为合格的节点在完整潮流方程下
     会出现越限。因此解完线性规划之后做一次非线性回代，
     把出现翻转的节点的电压裕度按实际偏差收紧，再解一次，直至不再翻转。
     这是"线性化 + 校正"的标准做法：用便宜的线性模型做优化，
     用准确的非线性模型做校验，让校验结果反过来约束优化。               */
  function solveCorrected(nodes, o, dir, maxIt) {
    var x0 = nominal(nodes, o, dir);
    var cs = constraints(nodes, o, dir);
    var cs0 = cs;
    var lp = lpSolve(x0, cs), pfc = null, corr = [], k = 0, LIM = maxIt || 6;
    for (; k < LIM; k++) {
      var dx = lp.x.map(function (v) { return v * dir; });
      var uLin = voltage(nodes, dx);
      pfc = pfCheck(nodes, dx, o, uLin);
      if (!pfc.flip.length) break;
      var tighten = {};
      pfc.flip.forEach(function (x) { tighten[x.at] = Math.abs(x.nl - x.lin); });
      cs = cs.map(function (c) {
        if (c.type !== '节点电压' || tighten[c.at] == null) return c;
        var c2 = {}; for (var kk in c) c2[kk] = c[kk];
        c2.b = Math.max(c.b - tighten[c.at], 0);
        c2.corrected = (c.corrected || 0) + tighten[c.at];
        return c2;
      });
      corr.push({ round: k + 1, n: pfc.flip.length, objBefore: lp.obj0,
                  at: pfc.flip.map(function (x) { return x.at; }),
                  dmax: pfc.flip.reduce(function (a, x) { return Math.max(a, Math.abs(x.nl - x.lin)); }, 0) });
      lp = lpSolve(x0, cs);
      corr[corr.length - 1].objAfter = lp.obj0;
    }
    return { x0: x0, cs: cs, cs0: cs0, lp: lp, pf: pfc, corr: corr,
             rounds: k, converged: pfc ? pfc.flip.length === 0 : false,
             lost: corr.length ? corr[0].objBefore - lp.obj0 : 0 };
  }

  /* ══ 四、对外接口 ═════════════════════════════════════════════ */

  /* ══ 八、节点碳势：碳排放流的分布式电能实现 ══════════════════════
     国网浙江在衢州龙游等地部署的电碳表系统，按系统潮流计算各节点碳势、
     用户节点级 15 分钟出一次因子。所用的是碳排放流理论的分布式实现
     （王春妍等, 电网技术 2024, 48(6) 式 4/5/6/9）：
       支路产碳   ΔC_line = λ_line·(W_in − W_out)     —— 即该段网损携带的碳
       节点入碳   C_node_in = Σ λ_i·W_in,i              —— 各流入支路按其来源节点碳势计
       节点碳势   λ_node = C_node_in / Σ W_in,i          —— 流入电能平均携碳
       节点出口   λ_out = λ_node
     分布式光伏作为本地注入，碳势为 0。变电站 10 kV 母线的上级来电按
     本站所在地市、本工况所在月份与时刻的分时分区电碳因子计（取自电碳因子测算页的模型）。
     支路潮流用完整的前推回代结果（含网损），不是线性化近似。

     这里要分清一件事：上级边界因子给定时，全站因调度而增减的碳排放
     恒等于「下网电量变化 × 边界因子」，与调度落在哪个台区无关——
     本地光伏出力不变，增量全部来自上级电网。节点碳势回答的是另一个问题：
     **把站内的碳排放算到每一个台区、每一户头上**，即核算。               */
  function branchFlows(nodes, dx, o) {
    var tanp = Math.sqrt(1 - o.pf * o.pf) / o.pf, V0 = UN, out = [];
    FEEDERS.forEach(function (f, fi) {
      var L = LINE[f.ln], idx = [];
      nodes.forEach(function (nd) { if (nd.fi === fi) idx.push(nd.gi); });
      var n = idx.length, i, k;
      var p = idx.map(function (g) { return nodes[g].p0 + (dx ? dx[g] : 0); });
      var q = p.map(function (v) { return v * tanp; });
      var r = idx.map(function (g) { return L.r * nodes[g].seg; });
      var x = idx.map(function (g) { return L.x * nodes[g].seg; });
      var V = new Array(n).fill(V0), Pb = new Array(n), Qb = new Array(n), ls = new Array(n);
      for (k = 0; k < 60; k++) {
        for (i = n - 1; i >= 0; i--) {
          var ps = p[i], qs = q[i];
          if (i < n - 1) { ps += Pb[i + 1]; qs += Qb[i + 1]; }
          var Vi = (i === 0 ? V0 : V[i - 1]);
          var s2 = (ps * ps + qs * qs) / (Vi * Vi);
          ls[i] = r[i] * s2; Pb[i] = ps + ls[i]; Qb[i] = qs + x[i] * s2;
        }
        var mx = 0;
        for (i = 0; i < n; i++) {
          var Vp = (i === 0 ? V0 : V[i - 1]);
          var s3 = (Pb[i] * Pb[i] + Qb[i] * Qb[i]) / (Vp * Vp);
          var Vn = Math.sqrt(Math.max(Vp * Vp - 2 * (r[i] * Pb[i] + x[i] * Qb[i])
                   + (r[i] * r[i] + x[i] * x[i]) * s3, 1e-6));
          mx = Math.max(mx, Math.abs(Vn - V[i])); V[i] = Vn;
        }
        if (mx < 1e-11) break;
      }
      out.push({ fi: fi, idx: idx, Pb: Pb, loss: ls });
    });
    return out;
  }

  function carbonFlow(nodes, dx, o, lamSub) {
    var BF = branchFlows(nodes, dx, o), N = nodes.length;
    var lam = new Array(N).fill(lamSub), lamBus = lamSub;
    // 负荷与光伏（dx 计入用电侧：增负荷为正）
    var cons = nodes.map(function (nd, i) { return Math.max(nd.load + (dx ? dx[i] : 0), 0); });
    var pv = nodes.map(function (nd) { return nd.pvOut; });
    var G = 0; BF.forEach(function (F) { G += F.Pb[0]; });          // 下网电量（MW），负为上送
    for (var it = 0; it < 200; it++) {
      var chg = 0;
      // 母线：上级来电 + 反向上送的馈线
      var bn = Math.max(G, 0) * lamSub, bd = Math.max(G, 0);
      BF.forEach(function (F) {
        if (F.Pb[0] < 0) { bn += (-F.Pb[0]) * lam[F.idx[0]]; bd += -F.Pb[0]; }
      });
      var nb = bd > 1e-12 ? bn / bd : lamSub;
      chg = Math.max(chg, Math.abs(nb - lamBus)); lamBus = nb;
      BF.forEach(function (F) {
        var n = F.idx.length;
        for (var i = 0; i < n; i++) {
          var g = F.idx[i], num = 0, den = pv[g];            // 本地光伏：碳势 0
          // 自上游来：本段潮流为正向，到达量 = 送端 − 本段网损
          if (F.Pb[i] > 0) {
            var up = (i === 0 ? lamBus : lam[F.idx[i - 1]]);
            var w = F.Pb[i] - F.loss[i];
            if (w > 0) { num += w * up; den += w; }
          }
          // 自下游来：下一段潮流为反向，到达量 = −送端
          if (i < n - 1 && F.Pb[i + 1] < 0) {
            var w2 = -F.Pb[i + 1];
            num += w2 * lam[F.idx[i + 1]]; den += w2;
          }
          var v = den > 1e-12 ? num / den : (i === 0 ? lamBus : lam[F.idx[i - 1]]);
          chg = Math.max(chg, Math.abs(v - lam[g])); lam[g] = v;
        }
      });
      if (chg < 1e-13) break;
    }
    // 守恒：上级来电所携碳 = 各台区用电碳 + 各段网损碳 + 上送所携碳
    var cUse = 0, cLoss = 0, lossMW = 0;
    nodes.forEach(function (nd, i) { cUse += cons[i] * lam[i]; });
    BF.forEach(function (F) {
      F.idx.forEach(function (g, i) {
        var src = F.Pb[i] >= 0 ? (i === 0 ? lamBus : lam[F.idx[i - 1]]) : lam[g];
        cLoss += F.loss[i] * src; lossMW += F.loss[i];
      });
    });
    var cIn = Math.max(G, 0) * lamSub, cOut = Math.max(-G, 0) * lamBus;
    var revN = 0;
    BF.forEach(function (F) { F.Pb.forEach(function (v) { if (v < 0) revN++; }); });
    return { lam: lam, lamBus: lamBus, lamSub: lamSub, cons: cons, pv: pv, grid: G,
             cUse: cUse, cLoss: cLoss, lossMW: lossMW, cIn: cIn, cOut: cOut, revN: revN,
             bal: cIn > 1e-12 ? (cUse + cLoss + cOut - cIn) / cIn * 100 : 0,
             BF: BF };
  }

  function solve(opt) {
    var o = {}; for (var k in DEF) o[k] = DEF[k];
    for (var k2 in (opt || {})) if (opt[k2] != null) o[k2] = opt[k2];

    var B = buildNodes(o), nodes = B.nodes;
    var res = {};

    [1, -1].forEach(function (dir) {
      var key = dir > 0 ? 'up' : 'dn';
      var SC = solveCorrected(nodes, o, dir);       // 线性规划 + 潮流回代校正
      var x0 = SC.x0, cs = SC.cs, nom = sum(x0);

      var lp   = SC.lp;                              // 精确解（已校正）
      var lp0  = lpSolve(x0, SC.cs0);                // 未校正解，用于对照
      var heur = curtail(x0.slice(), cs);            // 对照：逐次比例削减
      var hs   = sum(heur.x);

      var sol;
      if (o.mode === 'sum') {
        // 加总口径：不施加网架约束，但仍核算各类约束的占用率，用于显示高估到什么程度
        var u2 = {};
        cs.forEach(function (c) {
          var g = 0;
          for (var j = 0; j < x0.length; j++) if (c.a[j]) g += c.a[j] * x0[j];
          var u = c.b > 1e-9 ? g / c.b : (g > 1e-9 ? 99 : 0);
          if (!u2[c.type] || u > u2[c.type].u) u2[c.type] = { u: u, at: c.at, lim: c.lim, p0: c.p0 };
        });
        sol = { x: x0.slice(), bind: [], util: u2, iter: 0, dual: [] };
      } else sol = lp;

      // 瓶颈松弛再解：每条绑定约束按 relax 比例放宽后重新求解，给出可行聚合量的增量
      var relief = [];
      if (o.mode !== 'sum') {
        var seen = {};
        lp.bind.forEach(function (bd) {
          var tag = bd.type + '|' + bd.at;
          if (seen[tag]) return; seen[tag] = 1;
          var cs2 = cs.map(function (c, ci) {
            if (ci !== bd.ci) return c;
            var c2 = {}; for (var kk in c) c2[kk] = c[kk];
            c2.b = relaxB(c, o.relax);
            return c2;
          });
          var db = relaxB(cs[bd.ci], o.relax) - cs[bd.ci].b;   // 限值放宽量
          var g2 = lpSolve(x0, cs2);
          var act = sum(g2.x) - lp.obj0;                       // 松弛再解的实际增量
          var pred = (bd.dual || 0) * db;                      // 影子价格给出的解析预测
          relief.push({ type: bd.type, at: bd.at, gain: act, pred: pred, db: db,
                        dual: bd.dual || 0,
                        /* 两者在最优基不变的范围内必然相等；一旦放宽量越过基变化点，
                           实际增量会小于线性预测——差额本身就是"影子价格有效范围"的度量。*/
                        dev: Math.abs(pred) > 1e-9 ? (act / pred - 1) * 100 : 0,
                        how: bd.type === '节点电压' ? '偏差限值放宽 0.01 pu'
                                                    : '额定值提高 ' + o.relax + '%' });
        });
        relief.sort(function (a, b) { return b.gain - a.gain; });
      }

      var dx = sol.x.map(function (v) { return v * dir; });
      var uLin = voltage(nodes, dx);
      var pfc = (o.mode === 'sum') ? pfCheck(nodes, dx, o, uLin) : SC.pf;
      res[key] = {
        nom: nom, feas: sum(sol.x), byNode0: x0, byNode: sol.x,
        cert: lp.cert, pf: pfc, dx: dx,
        corr: SC.corr, rounds: SC.rounds, converged: SC.converged,
        lpRaw: lp0.obj0, lost: SC.lost,
        bind: sol.bind, iter: sol.iter, util: sol.util, u: uLin,
        lp: lp.obj0, heur: hs, gap: hs > 1e-9 ? (lp.obj0 / hs - 1) * 100 : 0,
        relief: relief.slice(0, 8),
        byRes: nominalByRes(nodes, o, dir),
        byResFeas: (function () {
          var m = {}, tot = {};
          RES.forEach(function (r) { m[r.k] = 0; tot[r.k] = 0; });
          nodes.forEach(function (nd, i) {
            var ratio = x0[i] > 1e-9 ? sol.x[i] / x0[i] : 0;
            RES.forEach(function (r) {
              var eta = (o['eta_' + r.k] == null ? r.eta * 100 : o['eta_' + r.k]) / 100;
              var base = (r.k === 'pv') ? nd.pvOut * 1000 : nd.cap[r.k];
              var v = base * (dir > 0 ? r.up : r.dn) * eta / 1000;
              tot[r.k] += v; m[r.k] += v * ratio;
            });
          });
          return { nom: tot, feas: m };
        })()
      };
    });

    // 基态电压与支路潮流（基态同样做一次非线性回代，给出线性化误差的本底）
    var u0 = voltage(nodes, null);
    var pf0 = pfCheck(nodes, null, o, u0);
    var flow = [];
    FEEDERS.forEach(function (f, fi) {
      var L = LINE[f.ln], idx = [];
      nodes.forEach(function (nd) { if (nd.fi === fi) idx.push(nd.gi); });
      for (var i = 0; i < idx.length; i++) {
        var p0 = 0, pu = 0, pd = 0;
        for (var j = i; j < idx.length; j++) {
          p0 += nodes[idx[j]].p0;
          pu += res.up.byNode[idx[j]];
          pd += res.dn.byNode[idx[j]];
        }
        flow.push({ fid: f.id, fn: f.n, seg: i + 1, p0: p0, pUp: p0 + pu, pDn: p0 - pd,
                    lim: L.s * (o.fdLimit / 100) * o.pf, line: L.nm });
      }
    });

    // 分馈线汇总
    var byFeeder = FEEDERS.map(function (f, fi) {
      var nu = 0, nd0 = 0, fu = 0, fd = 0, p0 = 0, str = 0, um = 2;
      nodes.forEach(function (n2, i) {
        if (n2.fi !== fi) return;
        nu += res.up.byNode0[i]; fu += res.up.byNode[i];
        nd0 += res.dn.byNode0[i]; fd += res.dn.byNode[i];
        p0 += n2.p0; str += n2.str;
        if (res.up.u[i] < um) um = res.up.u[i];
      });
      var bt = {};
      ['up', 'dn'].forEach(function (d) {
        res[d].bind.forEach(function (b) {
          if (b.at.indexOf(f.n) === 0 || nodes.some(function (n3) {
            return n3.fi === fi && n3.name === b.at;
          })) bt[b.type] = 1;
        });
      });
      return { id: f.id, n: f.n, tag: f.tag, line: LINE[f.ln].nm, srate: LINE[f.ln].s,
               nodes: f.nodes.length, str: str, p0: p0,
               nomUp: nu, feasUp: fu, nomDn: nd0, feasDn: fd, uMin: um,
               bind: Object.keys(bt) };
    });

    // 调度指令按可行容量比例分解至馈线与节点
    var order = Math.max(o.order, 0);
    var dd = o.dispDir === 'dn' ? 'dn' : 'up';
    var totFeas = res[dd].feas;
    var disp = byFeeder.map(function (f) {
      var cap = dd === 'up' ? f.feasUp : f.feasDn;
      var share = totFeas > 1e-9 ? cap / totFeas : 0;
      return { id: f.id, n: f.n, share: share, val: order * share, cap: cap,
               ok: order * share <= cap + 1e-9 };
    });

    /* 节点碳势：基态一次、按调度指令执行后一次。边界取分时分区电碳因子。 */
    var carbon = null;
    if (window.CARBON && CARBON.factorAt) {
      var lamSub = CARBON.factorAt(o.city, B.cond.m, B.cond.h);
      var mef = null;
      try { var cr = CARBON.compute({}); mef = cr.mef.hourly[B.cond.h]; } catch (e) {}
      var cf0 = carbonFlow(nodes, null, o, lamSub);
      var fs = res[dd].feas > 1e-9 ? Math.min(order / res[dd].feas, 1) : 0;
      var dxo = res[dd].byNode.map(function (v) { return v * fs * (dd === 'up' ? 1 : -1); });
      var cf1 = carbonFlow(nodes, dxo, o, lamSub);
      carbon = { city: o.city, month: B.cond.m, hour: B.cond.h, lamSub: lamSub, mef: mef,
                 base: cf0, after: cf1, dx: dxo,
                 dGrid: cf1.grid - cf0.grid,
                 dAvg: (cf1.grid - cf0.grid) * lamSub,      // t/h，平均口径（节点碳势边界）
                 dMef: mef != null ? (cf1.grid - cf0.grid) * mef : null,   // t/h，边际口径
                 dNode: dxo.reduce(function (a, v, i) { return a + v * cf0.lam[i]; }, 0) };
    }

    return {
      opt: o, cond: B.cond, nodes: nodes, u0: u0, pf0: pf0, flow: flow, carbon: carbon,
      up: res.up, dn: res.dn, byFeeder: byFeeder, disp: disp,
      order: order, dispDir: dd, feasible: order <= totFeas + 1e-9,
      main: { cap: MAIN.cap, n: MAIN.n, lim: MAIN.cap * (o.mainLimit / 100) * o.pf,
              p0: sum(nodes.map(function (n) { return n.p0; })) }
    };
  }

  return {
    solve: solve, RES: RES, LINE: LINE, FEEDERS: FEEDERS, COND: COND, DEF: DEF,
    MAIN: MAIN, UN: UN
  };
})();
