/* ===== 多约束可调能力边界解算模型 =====

   一、口径：对齐 GB/T 44260—2024《虚拟电厂资源配置与评估技术规范》
       该标准 5.8 要求"合理测算资源在特定时段的发电容量、发电量、调节容量、
       爬坡率、响应时间、发电持续时间等技术性指标"；其表 A.1 规定
       **调峰或需求响应**场景下选取的技术性指标为：调节容量、响应时间、
       调节偏差率、发电持续时间。本模型的输出即按这四项组织：
           调节容量   A.1.3   P_ad = max_t ( Σ_i ΔP_i^t )
           爬坡率     A.1.5   k = L_vpp / P_N × 100%   单位 %/min
           响应时间   A.1.4   T_re = t_action − t_order
           持续时间   A.1.7   ΔT = T_E − T_S
       注意 A.1.5 的分母是**调节容量**而不是接入容量，单位是 %/min 而不是
       "倍额定容量每小时"。本模型按标准口径取值，并把资源层面合成出的
       聚合爬坡率回算，与标准定义对照。

   二、资源等值：广义电池
       各类可调资源统一等值为一组三元参数——功率界 P̄(t)、可用能量 E、爬坡率 k。
       该等值使异构资源可在同一坐标下叠加，且能量约束显式可见。

   三、功率界与约束是两件事
       名义容量 → 逐时运行状态 → 工艺与舒适度 → 响应参与率 → 电网安全裕度，
       这五项是**功率界本身的构成**，逐项相乘得到 P̄(t)，它们不是约束，
       因为它们任何时候都在起作用，不存在"绑定"与"不绑定"之分。
       真正的约束是三条上界，彼此可比、可判定谁在起作用：
           功率界   p ≤ P̄(t)
           能量界   p ≤ E / τ                    τ 为要求的持续时长
           爬坡界   p ≤ P_N · k · t_resp         k 为爬坡率(%/min)，t_resp 为响应时限
       某时刻取小取到哪一条，哪一条就是该时刻的绑定约束。

   四、聚合是外近似，另给一个内近似
       异构资源聚合后的真实可行集是各资源可行集的 **Minkowski 和**，
       精确刻画在一般情形下是 NP 难的，工程上只能取内、外近似。
       逐时包络 max_t Σ_i p_i(t) 是它的逐坐标外近似——它假定各资源同时达到
       各自的逐时上界，这在时间耦合下未必同时成立，因此是**乐观**的一侧；
       它正是 GB/T 44260 A.1.3 的调节容量 P_ad。
       本模型同时给出内近似 **保证可兑现量** Σ_i min_{t∈窗口} p_i(t)——
       窗口内每一个小时都能同时给出的功率，是**保守**的一侧，
       对应标准表 A.1 同时要求的"调节容量 + 发电持续时间"。
       两者之差就是聚合能力的乐观—保守带，把它显式摆出来，不掩掉。

   五、碳排放折算用边际因子，不用平均因子
       调节动作改变的是系统的边际，不是平均。国家温室气体自愿减排项目对
       用电侧能效提升类项目核定减排量，用的是区域电网基准线排放因子（OM），
       其定义即"除必须运行机组外的机组"，而不是含水核风光的全口径平均值。
       本模型的碳排放折算系数逐时取自电碳因子测算页给出的边际排放因子 MEF(t)。

       由此，跨时段搬运电量的两类资源，其净碳排由**两个时段的边际因子之差**决定：
           储能谷充峰放     γ = MEF(t) − MEF_谷 / η_rt
           充电桩由峰移谷   γ = MEF(t) − MEF_谷
       在浙江当前电源结构下，谷段边际机组为燃煤、尖峰边际机组为燃气，
       两式均为负值，即这两类动作本身是净增排的。用单一平均因子核算会掩盖这一点。

   六、碳排限额的满足方式：连续背包精确解，不用等比例缩减
       要求本次响应的净减排不低于 R_min 时，问题是
           max Σ_k s_k·W_k    s.t.  Σ_k s_k·Q_k ≥ R_min,  0 ≤ s_k ≤ 1
       其中 W_k 为资源 k 在窗口内可提供的调节量、Q_k 为其净减排量。
       这是**单一线性约束下的连续背包**，最优解为按 |Q_k| / W_k
       （即该资源在窗口内的平均碳强度）**降序**依次削减，直至碳排达标。
       等比例缩减对全部净增排资源乘同一个系数，只有在各资源碳强度相同时
       才与最优解重合；否则它会连带削掉碳强度低、本可以多留的资源。
       本模型改用精确解，并保留等比例法的结果作为对照列。

       另一处一并纠正：碳排限额只约束**本次响应窗口内**的动作，
       原实现把缩减系数施加到全部 24 小时，连带压低了与本次响应无关的
       窗口外可调能力。现只在窗口内施加。

   七、时间颗粒度
       小时。设备侧可调参数随运行状态实时变化，其数据来源为设备运行参数与用户行为；
       边际因子的时段边界取自现行分时电价文件。两者各按自身数据来源确定颗粒度。   */

window.FLEX = (function () {

  /* ══ 一、资源等值参数 ═════════════════════════════════════════ */

  /* kdn/kup：减负荷、增负荷方向的可调系数；eta：响应参与率；
     tFull：全额响应到位时间（min）——该类资源自接到指令到调节量达到其功率界
            所需的时间，取自各类资源的通信与执行链路特性。
     由它按 GB/T 44260—2024 A.1.5 折算爬坡率 k = 100 / tFull，单位 %/min，
     分母为调节容量，与标准定义一致。                                      */
  var RES = [
    { k:'hvac', n:'中央空调',     cap:85,  kdn:0.55, kup:0.35, eta:0.60, tFull:60,  carb:'direct',
      hName:'温度死区',     hNote:'室内温度允许偏差决定其等效蓄能时长',
      tNote:'群控逐台执行温度回调，全额到位约需一小时' },
    { k:'ess',  n:'储能',         cap:62,  kdn:0.90, kup:0.90, eta:0.85, tFull:5,   carb:'store',
      hName:'荷电状态区间', hNote:'可用荷电区间与额定放电时长决定其可用能量',
      tNote:'变流器功率指令跟踪为秒级，受站端通信链路限制取五分钟' },
    { k:'ev',   n:'充电桩',       cap:48,  kdn:0.65, kup:0.75, eta:0.55, tFull:15,  carb:'shift',
      hName:'可中断比例',   hNote:'可中断桩数占比决定其功率层面的可调比例',
      tNote:'桩端指令下发与用户确认环节，全额到位约需一刻钟' },
    { k:'ind',  n:'工业可调负荷', cap:135, kdn:0.60, kup:0.10, eta:0.45, tFull:300, carb:'direct',
      hName:'最小生产率',   hNote:'工艺允许的最低生产负荷决定其可中断比例',
      tNote:'工序调整受生产节拍约束，全额到位以小时计' },
    { k:'pv',   n:'分布式光伏',   cap:90,  kdn:0.00, kup:1.00, eta:0.30, tFull:30,  carb:'direct',
      hName:'当前出力',     hNote:'限发使净负荷上升，仅计入增负荷方向',
      tNote:'逆变器限发指令需下发至大量分散并网点' }
  ];

  /* ══ 地市维度 ═════════════════════════════════════════════════
     原来这一页只给全省合计：五类资源各一个接入容量，算出来是全省的上界。
     但「某个地市在某种条件下能调多少」才是实际会被问到的问法，
     所以把颗粒度下沉一层。

     share 为该地市在全省可调容量中的占比，由资源池内逐户的基准可调容量
     汇总得到（2 097 户、合计 904.3 万 kW），不是按用电量或人口摊的。
     选定地市后，五类资源的接入容量按该占比折算；
     工艺与舒适度类参数不随地市变——那是设备与工艺特性，与所在地无关。 */
  var CITY_CAP = {
    '宁波': 0.217, '嘉兴': 0.148, '杭州': 0.145, '绍兴': 0.115, '衢州': 0.070,
    '舟山': 0.064, '湖州': 0.063, '丽水': 0.050, '金华': 0.049, '台州': 0.044,
    '温州': 0.035
  };
  var CITIES = ['杭州','宁波','温州','嘉兴','湖州','绍兴','金华','衢州','舟山','台州','丽水'];
  function shareOf(region) { return CITY_CAP[region] || 1; }
  // 把全省口径的五类接入容量折算到所选地市
  function capsOf(region) {
    var k = shareOf(region), o = {};
    RES.forEach(function (r) { o['cap_' + r.k] = +(r.cap * k).toFixed(2); });
    return o;
  }

  /* ══ 天气场景（与调度策略沙盘推演共用同一套）═══════════════════
     可调能力边界、多目标调度与调度策略沙盘推演都要选「哪种天气下」，三处共用这一张表。
     本页把场景系数乘在各类资源的响应参与率上：同一批资源在该天气下实际能到位的比例按此折减。

     f 为该场景下可调容量相对基准的比例，由资源池内逐户的场景实绩汇总得出，
     口径与沙盘一致（场景实绩 → 基准 → 跨场景最大，逐级回退）。
     n 为该场景下有实测实绩的户数：n 偏小的场景，f 接近 1 是因为多数户
     回落到了基准值，不是这类天气真的不影响可调能力——页面上会如实标出。 */
  var WSCENE = [
    { k:'base',       n:'平时',      f:1.0000, hit:0    },
    { k:'summer',     n:'迎峰度夏',  f:0.7778, hit:1719 },
    { k:'winter',     n:'迎峰度冬',  f:0.7842, hit:949  },
    { k:'heat',       n:'高温',      f:0.7998, hit:1437 },
    { k:'cold',       n:'低温',      f:0.7926, hit:704  },
    { k:'rainstorm',  n:'强降雨',    f:0.8571, hit:327  },
    { k:'freezerain', n:'雨雪冰冻',  f:0.9665, hit:77   },
    { k:'gale5',      n:'大风Ⅰ级',  f:0.7926, hit:1009 },
    { k:'gale6',      n:'大风Ⅱ级',  f:0.9840, hit:8    },
    { k:'holiday',    n:'节假日',    f:1.0000, hit:0    }
  ];
  function wsOf(k) {
    var r = WSCENE[0];
    WSCENE.forEach(function (x) { if (x.k === k) r = x; });
    return r;
  }

  var HOURS = (function () { var a = []; for (var i = 0; i < 24; i++) a.push((i<10?'0':'')+i + ':00'); return a; })();

  /* 逐时运行状态系数：实际处于可调状态的容量占接入容量的比例。 */
  var AVAIL = {
    hvac: [.18,.15,.13,.12,.12,.15,.26,.42,.62,.78,.88,.93,.90,.94,.97,.96,.92,.86,.88,.90,.82,.66,.46,.28],
    ess:  [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
    ev:   [.72,.78,.80,.76,.66,.50,.34,.28,.36,.48,.58,.62,.56,.60,.64,.66,.62,.56,.52,.58,.66,.70,.74,.76],
    ind:  [.46,.44,.43,.43,.45,.52,.68,.84,.94,.97,.98,.96,.82,.92,.97,.97,.95,.90,.80,.70,.62,.56,.52,.48],
    pv:   [0,0,0,0,0,.04,.14,.30,.48,.65,.80,.89,.92,.88,.79,.66,.48,.29,.12,.02,0,0,0,0]
  };

  var DEF = {
    region: '全省',                 // 测算范围：全省或单个地市
    month: 7,                       // 电碳因子取值月份
    dur: 2.0,                       // 要求持续时长 h
    tDead: 2.0,                     // 空调温度死区 ℃
    socHi: 0.90, socLo: 0.15,       // 储能荷电状态上下限
    essDur: 2.5,                    // 储能额定放电时长 h
    evInt: 0.60,                    // 充电桩可中断比例
    minProd: 0.40,                  // 工业最小生产率
    margin: 4.0,                    // 电网安全裕度 %
    tResp: 60,                      // 响应时限 min（GB/T 44260 A.1.4 响应时间 T_re 的考核上限）
    rmin: 150,                      // 单次响应净减排下限 tCO₂，0 表示不设限
    etaRt: 0.88,                    // 储能往返效率
    mefBand: 'wide',                // 边际时段口径：wide 尖峰+高峰，narrow 仅尖峰
    peakUnit: 'gas',                // 尖峰时段边际机组
    cSig: 'mef',                    // 碳信号口径：mef 边际因子 / node 分时分区因子（节点碳势）
    wscene: 'base',                 // 天气场景，平时系数为 1
    ef: null, efPeak: null, efBase: null   // 为空时取自电碳因子测算模型
  };
  RES.forEach(function (r) { DEF['cap_' + r.k] = r.cap; DEF['eta_' + r.k] = Math.round(r.eta * 100);
                             DEF['tf_' + r.k] = r.tFull; });

  /* ══ 二、广义电池等值 ═════════════════════════════════════════ */
  // beta：工艺与舒适度层面的可调比例；h：等效可调时长
  function battery(o) {
    return {
      hvac: { beta:1, h:0.75 * o.tDead },
      ess:  { beta:1, h:o.essDur * Math.max(o.socHi - o.socLo, 0) },
      ev:   { beta:o.evInt, h:1.00 },
      ind:  { beta:Math.max(1 - o.minProd, 0), h:2.00 },
      pv:   { beta:1, h:1.00 }
    };
  }

  /* ══ 三、边际排放因子与碳排放折算系数 ═════════════════════════ */
  function mefOf(o) {
    var src = '输入值';
    if (o.ef != null || (o.efPeak != null && o.efBase != null)) {
      var p = o.efPeak != null ? +o.efPeak : +o.ef;
      var b = o.efBase != null ? +o.efBase : +o.ef;
      return { hourly:new Array(24).fill(0).map(function (_, t) { return t; }).map(function () { return b; }),
               peak:p, base:b, src:src, flat:true };
    }
    /* 碳信号口径二：分时分区因子（节点碳势）。
       按所选地区、所选月份取电碳因子测算页的逐小时 × 地市结果。
       储能与有序充电是跨时段搬运，"另一头"的因子分别取低谷时段均值（充电）
       与尖峰、高峰时段均值（放电）。
       这是碳排放流一派的做法：用节点碳势作为引导用户调整用电的碳信号。
       平台默认仍用边际因子（评价调节动作碳效益的口径，见电碳页「应用说明」），两者都可选。 */
    if (o.cSig === 'node' && window.CARBON) {
      var CN = window.CARBON.compute({ region:o.region || '全省' });
      var G = CN.bands.hourly, mi = Math.min(Math.max(o.month, 1), 12) - 1;
      var ci = G.names.indexOf(String(o.region || '全省').replace(/市$/, ''));
      var hr = (ci < 0 ? G.prov[mi] : G.cities[ci][mi]).slice();
      var tou = CN.mef.tou, sp = 0, np = 0, sb = 0, nb = 0;
      hr.forEach(function (v, t) {
        if (tou[t] >= 0.7) { sp += v; np++; }
        if (tou[t] <= -1) { sb += v; nb++; }
      });
      return { hourly:hr, peak:np ? sp / np : hr[18], base:nb ? sb / nb : hr[3],
               aef:CN.aef[mi], om:CN.mef.om, tou:tou, node:true,
               src:'分区分月电碳因子测算　分时分区因子（节点碳势口径，' + (ci < 0 ? '全省' : G.names[ci]) + ' ' + (mi + 1) + ' 月逐小时）',
               flat:false, band:CN.mef.band, chk:CN.mef.chkOM };
    }
    if (window.CARBON) {
      var C = window.CARBON.compute({ region:'全省', mefBand:o.mefBand, peakUnit:o.peakUnit, etaRt:o.etaRt });
      return { hourly:C.mef.hourly.slice(), peak:C.mef.efPeak, base:C.mef.efBase,
               aef:C.aef[Math.min(Math.max(o.month,1),12) - 1], om:C.mef.om, tou:C.mef.tou,
               src:'分区分月电碳因子测算　边际排放因子（' + (C.mef.wide ? '尖峰+高峰' : '仅尖峰') + '口径）',
               flat:false, band:C.mef.band, chk:C.mef.chkOM };
    }
    return { hourly:new Array(24).fill(0.89), peak:0.40, base:0.89, src:'默认取值', flat:false };
  }

  /* 逐时碳排放折算系数（kgCO₂ / kWh 调节量，正为净减排）。
       direct 直接改变用电量的资源；
       store  储能，放电电量来自谷段充电，计往返效率；
       shift  充电桩，同日内电量在峰谷之间转移。                          */
  function carbonCoef(o, M, dir) {
    var c = {}, eta = o.etaRt;
    RES.forEach(function (r) {
      c[r.k] = M.hourly.map(function (e, t) {
        if (r.carb === 'direct') return dir > 0 ? -e : e;
        if (r.carb === 'store')  return dir > 0 ? (eta * M.peak - e) : (e - M.base / eta);
        /* shift */              return dir > 0 ? (M.peak - e)       : (e - M.base);
      });
    });
    return c;
  }

  /* ══ 三之二、碳排限额：连续背包精确解 ═════════════════════════
     max Σ s_k·W_k   s.t.  Σ s_k·Q_k ≥ Rmin,  0 ≤ s_k ≤ 1
     单一线性约束下的连续背包，最优解为按碳强度 |Q_k|/W_k 降序依次削减
     （Dantzig 1957）。等比例缩减仅在各资源碳强度相同时与之重合。      */
  function knapsack(items, rmin) {
    var A = 0, Bn = 0, s = {};
    items.forEach(function (it) { s[it.k] = 1; if (it.Q >= 0) A += it.Q; else Bn += -it.Q; });
    var net = A - Bn;
    if (!(rmin > 0) || net >= rmin - 1e-9)
      return { s:s, net:net, A:A, B:Bn, limited:false, feasible:true, cut:[], order:[] };
    if (A < rmin - 1e-9) {                       // 正减排资源全投也够不到，本次不可行
      items.forEach(function (it) { if (it.Q < 0) s[it.k] = 0; });
      return { s:s, net:A, A:A, B:Bn, limited:true, feasible:false, cut:[], order:[] };
    }
    var neg = items.filter(function (it) { return it.Q < -1e-12 && it.W > 1e-12; })
      .map(function (it) { return { k:it.k, W:it.W, Q:it.Q, r:(-it.Q) / it.W }; })
      .sort(function (a, b) { return b.r - a.r; });
    var need = rmin - net, cut = [];
    for (var i = 0; i < neg.length && need > 1e-12; i++) {
      var gain = -neg[i].Q, f = Math.min(1, need / gain);
      s[neg[i].k] = 1 - f;
      cut.push({ k:neg[i].k, frac:f, gain:gain * f, lose:neg[i].W * f, r:neg[i].r });
      need -= gain * f;
    }
    return { s:s, net:rmin, A:A, B:Bn, limited:true, feasible:true, cut:cut, order:neg };
  }

  /* 对照：等比例缩减。对全部净增排资源乘同一系数。 */
  function propCut(items, rmin) {
    var A = 0, Bn = 0, s = {};
    items.forEach(function (it) { s[it.k] = 1; if (it.Q >= 0) A += it.Q; else Bn += -it.Q; });
    var net = A - Bn;
    if (!(rmin > 0) || net >= rmin - 1e-9) return { s:s, scale:1, net:net };
    var sc = Bn > 1e-9 ? Math.max(0, Math.min(1, (A - rmin) / Bn)) : 1;
    items.forEach(function (it) { if (it.Q < 0) s[it.k] = sc; });
    var n2 = 0; items.forEach(function (it) { n2 += s[it.k] * it.Q; });
    return { s:s, scale:sc, net:n2 };
  }

  /* ══ 三之三、导入的新负荷类型：单独算一条边界 ══════════════════
     归类为「其他」的新类型（如数据中心、5G 基站）不并入五类，按导入时给的三个参数
     各算一条界、取小，与五类的三条界同一套规则：
       功率界   接入容量 × 可调比例 × 场景系数 × (1 − 安全裕度)
       能量界   功率界 × min(1, 可持续时长 ÷ 响应持续时长)
       爬坡界   功率界 × min(1, (100 ÷ 全额到位时间) × 响应时限 ÷ 100)
     碳排按直接改变用电量的资源计，取响应窗口内的逐时因子。两个方向同一个可调比例。 */
  function xEnvelope(o, M, win, ws) {
    var list = [], sum = 0, carb = 0, f = ws ? ws.f : 1;
    (o.xtypes || []).forEach(function (t) {
      var cap = +t.cap || 0; if (!(cap > 0)) return;
      var pP = cap * (Math.max(0, +t.ratio || 0) / 100) * f * (1 - o.margin / 100);
      var pE = (+t.dur > 0 && o.dur > 0) ? pP * Math.min(1, +t.dur / o.dur) : pP;
      var pR = (+t.tfull > 0) ? pP * Math.min(1, (100 / +t.tfull) * o.tResp / 100) : pP;
      var p = Math.min(pP, pE, pR);
      var bind = p === pP ? '功率界' : (p === pE ? '能量界' : '爬坡界');
      var e = 0; win.forEach(function (h) { e += M.hourly[h]; }); e = win.length ? e / win.length : 0;
      var q = p * e * o.dur * 10;                       // tCO₂，减负荷方向为净减排
      list.push({ name:t.name, cap:cap, ratio:+t.ratio || 0, tfull:+t.tfull || 0, dur:+t.dur || 0,
                  pP:pP, pE:pE, pR:pR, p:p, bind:bind, users:t.users || 0, q:q });
      sum += p; carb += q;
    });
    return { list:list, sum:sum, carb:carb };
  }

  /* ══ 四、包络求解 ═════════════════════════════════════════════ */
  function envelope(o, dir, M) {
    var B = battery(o), key = dir > 0 ? 'kup' : 'kdn';
    var out = {}, N = 24;

    /* 第一遍：功率界 P̄(t) —— 名义 × 运行状态 × 工艺舒适度 × 参与率 × 安全裕度 */
    var derate = {}, pbar = {};
    RES.forEach(function (r) {
      var cap = o['cap_' + r.k], eta = o['eta_' + r.k] / 100;
      var b = B[r.k], m = 1 - o.margin / 100, kd = r[key];
      var s = { nom:[], avail:[], craft:[], part:[], safe:[] };
      var p = [];
      for (var t = 0; t < N; t++) {
        var v0 = cap * kd, v1 = v0 * AVAIL[r.k][t], v2 = v1 * b.beta, v3 = v2 * eta, v4 = v3 * m;
        s.nom.push(v0); s.avail.push(v1); s.craft.push(v2); s.part.push(v3); s.safe.push(v4);
        p.push(v4);
      }
      derate[r.k] = s; pbar[r.k] = p;
    });

    /* 响应窗口：自功率界合计最大的时刻起，持续所要求的时长 */
    var agg = [];
    for (var t1 = 0; t1 < N; t1++) { var s1 = 0; RES.forEach(function (r) { s1 += pbar[r.k][t1]; }); agg.push(s1); }
    var iPk = 0; agg.forEach(function (v, i) { if (v > agg[iPk]) iPk = i; });
    var nW = Math.max(1, Math.round(o.dur));
    var win = []; for (var q = 0; q < nW; q++) win.push((iPk + q) % 24);

    /* 第二遍：能量界与速率界，逐时取小 */
    RES.forEach(function (r) {
      var cap = o['cap_' + r.k], b = B[r.k], kd = r[key];
      var wsum = 0; win.forEach(function (t) { wsum += pbar[r.k][t]; });
      var pw = wsum / nW;                       // 窗口内平均功率界
      var eAvail = pw * b.h;                    // 可用能量（万kWh）
      var pE = o.dur > 0 ? eAvail / o.dur : Infinity;
      /* 爬坡界 —— GB/T 44260—2024 A.1.5：k = L_vpp / P_N × 100%，单位 %/min，
         分母 P_N 为**调节容量**。由全额到位时间折算 k = 100 / t_full，
         则响应时限 t_resp 内可达的比例为 min(1, k·t_resp/100)，
         作用在该资源自身的功率界上。k·t_resp ≥ 100% 时该约束不起作用。   */
      var tFull = (o['tf_' + r.k] != null && +o['tf_' + r.k] > 0) ? +o['tf_' + r.k] : r.tFull;
      var kr = 100 / tFull;                     // %/min
      var fR = Math.min(1, kr * o.tResp / 100); // 响应时限内的可达比例
      var pN = cap * kd;                        // 名义调节容量（万kW）

      var p = [], tag = [], sE = [], sR = [], pRt = [];
      for (var t = 0; t < N; t++) {
        var a = pbar[r.k][t];
        var pR = a * fR;                        // 爬坡界，随功率界成比例
        pRt.push(pR);
        var v = Math.min(a, pE, pR);
        sE.push(Math.min(a, pE)); sR.push(v);
        var lab;
        if (kd <= 1e-9 || a <= 1e-9) lab = '不参与该方向';
        else if (Math.abs(v - pR) < 1e-9 && pR < a - 1e-9 && pR <= pE + 1e-9) lab = '爬坡界';
        else if (Math.abs(v - pE) < 1e-9 && pE < a - 1e-9) lab = '能量界';
        else lab = '功率界';
        p.push(v); tag.push(lab);
      }
      out[r.k] = { p:p, tag:tag, derate:derate[r.k], pbar:pbar[r.k], sE:sE, pRt:pRt,
                   eAvail:eAvail, pE:pE, fR:fR, beta:b.beta, h:b.h,
                   kr:kr, tFull:tFull, pN:pN, pw:pw,
                   eta:o['eta_' + r.k] / 100, cap:cap, kd:kd };
    });

    /* 逐层合计，用于展示功率界的构成与两条取小约束的作用 */
    var layers = { nom:[], avail:[], craft:[], part:[], safe:[], energy:[], resp:[] };
    for (var t2 = 0; t2 < N; t2++) {
      ['nom','avail','craft','part','safe'].forEach(function (L) {
        var s = 0; RES.forEach(function (r) { s += out[r.k].derate[L][t2]; }); layers[L].push(s);
      });
      var se = 0, sr = 0;
      RES.forEach(function (r) { se += out[r.k].sE[t2]; sr += out[r.k].p[t2]; });
      layers.energy.push(se); layers.resp.push(sr);
    }

    /* 逐时净碳排强度：该时刻若把全部可调量投出去，每万kWh 调节量对应的净减排（kgCO₂/kWh）。
       它把"调节量多"与"减排多"两件事分开——两者的最优时刻并不一致。
       本段在碳排限额生效之前计算，回答的是"窗口该放在哪里"。            */
    var CC = carbonCoef(o, M, dir);
    var intensity = [], hourNet = [], rawTot = [];
    for (var t5 = 0; t5 < 24; t5++) {
      var num = 0, den = 0;
      RES.forEach(function (r) { num += (CC[r.k][t5] || 0) * out[r.k].p[t5]; den += out[r.k].p[t5]; });
      intensity.push(den > 1e-9 ? num / den : 0);
      hourNet.push(num * 10);                       // tCO₂/h
      rawTot.push(den);
    }
    var bestW = { i:0, net:-Infinity, pwr:0 }, capW = { i:iPk, net:0, pwr:0 };
    for (var s6 = 0; s6 < 24; s6++) {
      var q = 0, pw2 = 0;
      for (var d6 = 0; d6 < nW; d6++) { var tt = (s6 + d6) % 24; q += hourNet[tt]; pw2 += rawTot[tt]; }
      q = q / nW * o.dur; pw2 = pw2 / nW;
      if (q > bestW.net) bestW = { i:s6, net:q, pwr:pw2 };
      if (s6 === iPk) capW = { i:s6, net:q, pwr:pw2 };
    }

    /* 碳排放核算：窗口内按逐时折算系数积分。
       同时给出各资源在窗口内可提供的调节量 W_k，供连续背包使用。        */
    function windowOf() {
      var it = [], A = 0, Bn = 0, byRes = {}, wRes = {};
      RES.forEach(function (r) {
        var q = 0, w = 0;
        win.forEach(function (t) { q += (CC[r.k][t] || 0) * out[r.k].p[t] * 10; w += out[r.k].p[t]; });
        q = q / nW * o.dur;                       // tCO₂（窗口内积分）
        w = w / nW;                               // 万kW（窗口内平均功率）
        byRes[r.k] = q; wRes[r.k] = w;
        it.push({ k:r.k, W:w, Q:q });
        if (q >= 0) A += q; else Bn += -q;
      });
      return { items:it, A:A, B:Bn, net:A - Bn, byRes:byRes, wRes:wRes };
    }
    var W0 = windowOf();
    var rmin = (dir < 0 && o.rmin != null && o.rmin > 0) ? +o.rmin : 0;
    var KP = knapsack(W0.items, rmin);            // 精确解
    var PR = propCut(W0.items, rmin);             // 等比例法（对照）

    /* 可调总量对照：同一碳排要求下两法能留下多少调节能力 */
    var pwrLP = 0, pwrPR = 0, pwr0 = 0;
    W0.items.forEach(function (it) {
      pwr0  += it.W;
      pwrLP += KP.s[it.k] * it.W;
      pwrPR += PR.s[it.k] * it.W;
    });

    /* 缩减只施加在响应窗口内 —— 碳排限额约束的是本次响应，
       与窗口外的可调能力无关。                                          */
    if (KP.limited) {
      RES.forEach(function (r) {
        var sc = KP.s[r.k];
        if (sc >= 1 - 1e-12) return;
        win.forEach(function (t) {
          if (out[r.k].pbar[t] > 1e-9) { out[r.k].p[t] *= sc; out[r.k].tag[t] = '碳排限额'; }
        });
      });
      layers.carbon = [];
      for (var t3 = 0; t3 < N; t3++) { var s3 = 0; RES.forEach(function (r) { s3 += out[r.k].p[t3]; }); layers.carbon.push(s3); }
    }
    var W1 = windowOf();                          // 施加限额之后重算

    /* 内近似：保证可兑现量 —— 窗口内每个小时都能同时给出的功率。
       与逐时包络峰值（外近似，即 GB/T 44260 A.1.3 的调节容量）成对给出。 */
    var sustain = 0, sustainBy = {};
    RES.forEach(function (r) {
      var m = Infinity;
      win.forEach(function (t) { m = Math.min(m, out[r.k].p[t]); });
      sustainBy[r.k] = isFinite(m) ? m : 0; sustain += sustainBy[r.k];
    });

    var total = [];
    for (var t4 = 0; t4 < N; t4++) { var s4 = 0; RES.forEach(function (r) { s4 += out[r.k].p[t4]; }); total.push(s4); }

    /* 调节容量（GB/T 44260 A.1.3）：P_ad = max_t Σ_i ΔP_i^t。
       给两个口径：全日最大，以及**响应窗口内**的最大——碳排限额只施加在窗口内，
       与内近似（保证可兑现量）作比较时必须用同一个时间范围。               */
    var iAd = 0; total.forEach(function (v, i) { if (v > total[iAd]) iAd = i; });
    var iAdW = win[0]; win.forEach(function (t) { if (total[t] > total[iAdW]) iAdW = t; });
    var pAdWin = total[iAdW];

    /* 聚合爬坡率回算（GB/T 44260 A.1.5）：把资源层面的 k 合成到聚合层面，
       L_vpp = Σ_i P_N,i · k_i / 100（万kW/min），P_N = Σ_i P_N,i。          */
    var Lv = 0, pNtot = 0;
    RES.forEach(function (r) {
      var pi = out[r.k].p[iAdW];                       // 该资源在窗口峰时的调节量
      Lv += pi * out[r.k].kr / 100;                    // 万kW/min
      pNtot += pi;
    });
    var kAgg = pNtot > 1e-9 ? Lv / pNtot * 100 : 0;    // %/min，分母为调节容量

    return { byRes:out, layers:layers, total:total, cc:CC, iPk:iPk, win:win, nW:nW,
             intensity:intensity, hourNet:hourNet, bestWin:bestW, capWin:capW,
             pAd:total[iAd], iAd:iAd, pAdWin:pAdWin, iAdW:iAdW,
             sustain:sustain, sustainBy:sustainBy,
             kAgg:kAgg, Lvpp:Lv, pNtot:pNtot,
             wnd:{ W0:W0, W1:W1, pwr0:pwr0, pwrLP:pwrLP, pwrPR:pwrPR, rmin:rmin },
             kp:KP, prop:PR,
             red:{ A:W0.A, B:W0.B, net0:W0.net, net:W1.net,
                   limited:KP.limited, feasible:KP.feasible,
                   byRes0:W0.byRes, byRes:W1.byRes, cut:KP.cut, order:KP.order,
                   propScale:PR.scale, propNet:PR.net,
                   gain: pwrPR > 1e-9 ? (pwrLP / pwrPR - 1) * 100 : 0 } };
  }

  /* 盈亏平衡边际因子：跨时段搬运电量的资源，其净碳排为零所要求的充电时段边际因子。
       储能   γ = 0 ⟺ MEF_充 = η_rt · MEF_放
       充电桩 γ = 0 ⟺ MEF_充 = MEF_放
     谷段实际边际因子高于该值，则该动作净增排。                            */
  function breakeven(o, M) {
    return {
      ess: { need: o.etaRt * M.peak, actual: M.base, ok: M.base <= o.etaRt * M.peak },
      ev:  { need: M.peak,           actual: M.base, ok: M.base <= M.peak },
      etaRt: o.etaRt, peak: M.peak, base: M.base
    };
  }

  /* ══ 五、对外接口 ═════════════════════════════════════════════ */
  function solve(opt) {
    var o = {}; for (var k in DEF) o[k] = DEF[k];
    for (var k2 in (opt || {})) if (opt[k2] != null) o[k2] = opt[k2];

    /* 导入的二级用户：按资源类别把接入容量加上去（万kW）。不传 extraCap 时与原来逐字一致。 */
    var extra = {};
    RES.forEach(function (r) {
      var x = o.extraCap ? (+o.extraCap[r.k] || 0) : 0;
      extra[r.k] = x;
      if (x) o['cap_' + r.k] = ((o['cap_' + r.k] != null) ? +o['cap_' + r.k] : r.cap) + x;
    });
    /* 天气场景：把场景系数乘在五类资源的响应参与率上。平时系数为 1，结果与不选场景完全相同。 */
    var ws = wsOf(o.wscene || 'base');
    if (ws.f !== 1) RES.forEach(function (r) {
      var e0 = (o['eta_' + r.k] != null) ? +o['eta_' + r.k] : r.eta * 100;
      o['eta_' + r.k] = e0 * ws.f;
    });
    var M = mefOf(o);
    var dn = envelope(o, -1, M), up = envelope(o, 1, M);
    var xt = xEnvelope(o, M, dn.win, ws);

    var sumOf = function (a) { var s = 0; a.forEach(function (v) { s += v; }); return s; };
    var nomDn = sumOf(dn.layers.nom) / 24, feasDn = sumOf(dn.total) / 24;
    var nomUp = sumOf(up.layers.nom) / 24, feasUp = sumOf(up.total) / 24;
    var iPk = dn.iPk;

    /* ══ 自检 ═══════════════════════════════════════════════════
       ① 能量守恒：窗口内积分不得超过各资源可用能量之和（外近似的必要条件）
       ② 内近似 ≤ 外近似（保证可兑现量不应高于调节容量）
       ③ 聚合爬坡率在响应时限内应能覆盖调节容量，否则爬坡界必然绑定       */
    var chk = {};
    (function () {
      var eSum = 0, eNeed = 0;
      RES.forEach(function (r) { eSum += dn.byRes[r.k].eAvail; });
      dn.win.forEach(function (t) { eNeed += dn.total[t]; });
      eNeed = eNeed / dn.nW * o.dur;
      chk.energy = { need:eNeed, avail:eSum, ok:eNeed <= eSum + 1e-6,
                     use:eSum > 1e-9 ? eNeed / eSum * 100 : 0 };
      chk.inner  = { inn:dn.sustain, out:dn.pAdWin, day:dn.pAd,
                     ok:dn.sustain <= dn.pAdWin + 1e-9,
                     band:dn.pAdWin > 1e-9 ? (1 - dn.sustain / dn.pAdWin) * 100 : 0 };
      var reach = dn.pNtot * (dn.kAgg / 100) * o.tResp;
      chk.ramp   = { kAgg:dn.kAgg, reach:reach, pAd:dn.pAd, ok:reach >= dn.pAd - 1e-9,
                     tResp:o.tResp };
      chk.knap   = { lp:dn.wnd.pwrLP, prop:dn.wnd.pwrPR, gain:dn.red.gain,
                     limited:dn.red.limited, ok:dn.wnd.pwrLP >= dn.wnd.pwrPR - 1e-9 };
    })();

    return { opt:o, ws:ws, extra:extra, xt:xt.list, xtSum:xt.sum, xtCarb:xt.carb, mef:M, ef:M.peak, efPeak:M.peak, efBase:M.base, efSrc:M.src, efAvg:M.aef,
             be:breakeven(o, M), dn:dn, up:up, hours:HOURS, RES:RES, battery:battery(o), avail:AVAIL, iPk:iPk,
             chk:chk,
             gb:{ pAd:dn.pAd, iAd:dn.iAd, pAdWin:dn.pAdWin, iAdW:dn.iAdW,
                  tRe:o.tResp, dT:o.dur, kAgg:dn.kAgg, sustain:dn.sustain,
                  doc:'GB/T 44260—2024《虚拟电厂资源配置与评估技术规范》表 A.1 调峰或需求响应场景' },
             stat:{ nomDn:nomDn, feasDn:feasDn, nomUp:nomUp, feasUp:feasUp,
                    cutDn:nomDn > 1e-9 ? (1 - feasDn / nomDn) * 100 : 0,
                    cutUp:nomUp > 1e-9 ? (1 - feasUp / nomUp) * 100 : 0,
                    pkDn:dn.total[iPk] } };
  }

  return { solve:solve, RES:RES, DEF:DEF, HOURS:HOURS, AVAIL:AVAIL,
           CITY_CAP:CITY_CAP, CITIES:CITIES, shareOf:shareOf, capsOf:capsOf,
           WSCENE:WSCENE, wsOf:wsOf };
})();
