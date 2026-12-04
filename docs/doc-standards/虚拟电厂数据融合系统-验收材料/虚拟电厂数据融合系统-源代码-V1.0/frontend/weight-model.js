/* ===== 多因子动态修正的权重解算模型 =====

   一、修正量的合成方式
       各因子的修正分量为该因子的偏移量与其灵敏度系数之积，诸分量直接相加：
           Δ(t) = Σ_j  s_j · Δ_j(t)
       各分量量纲相同（均为负荷变化率 %），故为物理叠加，不再另乘一组和为一的权重。
       页面所称「权重」为**导出量**：各因子修正分量的绝对值占比，
       表示该因子在本次修正中实际起到多大作用，随场景与参数变化而变化。

   二、灵敏度系数的来源
       气温与日历两项由省内实测数据回归标定，给出点估计与 95% 置信区间；
       电价作用于日内形态，其时段划分取自现行分时电价；
       碳价的日度序列不在本平台数据范围内，其灵敏度按行业典型值取值，可在页面上改。
       每一项的来源在结果中逐项标出。

   三、标定方法
       以户均日最大负荷的对数为因变量，自变量为时间趋势、日历项与温度分段项：
           ln(P/N) = a0 + a1·τ + a2·非工作日 + a3·春节窗口 + s·max(T − T0, 0)
       户均口径消去样本户数变化的影响；阈值 T0 由样本外误差最小确定。
       采暖段（T 低于 12 ℃ 的分段项）经检验其系数符号与供暖负荷相反，
       实为春节前后工业作息的残留，故不纳入模型。                              */

window.WGT = (function () {

  /* ══ 一、实测标定结果 ═══════════════════════════════════════════
     样本：2023-01-01 ~ 2025-12-31 共 1096 天（户均口径）。            */
  var CAL = {
    sample: { from: '2023-01-01', to: '2025-12-31', days: 1096,
              caliber: '户均日最大负荷', src: '省级负荷与地市气象逐日序列' },
    temp: { t0: 20.5, s: 0.993, lo: 0.874, hi: 1.112, tstat: 16.4,
            note: '日均气温高于 20.5 ℃ 后，每升高 1 ℃ 负荷上升 0.993 %' },
    heat: { s: -0.457, tstat: -4.67, adopted: false,
            note: '低温段回归系数为负，与供暖负荷方向相反，判定为春节前后工业作息的残留，不纳入模型' },
    cal:  { nonwork: -3.72, nonworkCi: 0.93, spring: -35.21, springCi: 1.60, springWin: 12 },
    grow: { perYear: 3.62 },
    share: { temp: 11.2, cal: 78.1, grow: 8.2, nonwork: 2.6 },
    oos:  { from: '2025-02-06', to: '2025-12-31', days: 329,
            without: 5.17, with_: 4.43, drop: 14.3 },
    r2: 0.7447
  };

  /* ══ 分地市标定 ═══════════════════════════════════════════════
     降温响应斜率逐地市标定。样本与全省标定同一区间（2023-01-01 — 2025-12-31），
     同一口径（户均日最大负荷、仅工作日样本、含年度增长项），
     阈值统一取全省标定的 20.5 ℃ —— 阈值统一，各地市斜率之间才可比。

     share 为该地市在全省日峰荷中的占比，由各地市最高 30 天的峰荷总量得出，
     用于把全省基线峰荷折算到地市。
     r2 低于 0.25 的地市，其斜率的解释力有限，页面上会如实标出。
     丽水无气象观测序列，无法单独标定，取全省值。                      */
  var CITY_CAL = {
    '杭州': { s:1.159, lo:1.090, hi:1.229, r2:0.696, share:0.170 },
    '宁波': { s:0.857, lo:0.773, hi:0.941, r2:0.524, share:0.182 },
    '温州': { s:1.553, lo:1.378, hi:1.727, r2:0.499, share:0.055 },
    '嘉兴': { s:0.833, lo:0.763, hi:0.902, r2:0.436, share:0.115 },
    '湖州': { s:0.711, lo:0.587, hi:0.834, r2:0.160, share:0.064 },
    '绍兴': { s:0.756, lo:0.616, hi:0.896, r2:0.452, share:0.089 },
    '金华': { s:1.279, lo:1.149, hi:1.408, r2:0.597, share:0.069 },
    '衢州': { s:0.703, lo:0.621, hi:0.785, r2:0.350, share:0.057 },
    '舟山': { s:1.054, lo:0.816, hi:1.291, r2:0.399, share:0.077 },
    '台州': { s:1.355, lo:1.045, hi:1.666, r2:0.159, share:0.074 },
    '丽水': { s:null,  lo:null,  hi:null,  r2:null,  share:0.048, noWx:true }
  };
  var CITIES = ['杭州','宁波','温州','嘉兴','湖州','绍兴','金华','衢州','舟山','台州','丽水'];

  /* 全省之外选了某个地市时，取该地市的标定值；取不到就回落到全省标定。 */
  function calOf(region) {
    var c = CITY_CAL[region];
    if (!c || c.s == null) {
      return { s:CAL.temp.s, lo:CAL.temp.lo, hi:CAL.temp.hi, t0:CAL.temp.t0,
               r2:CAL.r2, scope:'全省', fallback:!!c };
    }
    return { s:c.s, lo:c.lo, hi:c.hi, t0:CAL.temp.t0, r2:c.r2, scope:region };
  }
  // 全省基线峰荷按占比折算到地市
  function peakOfRegion(region, provPeak) {
    var c = CITY_CAL[region];
    return c ? +(provPeak * c.share).toFixed(0) : provPeak;
  }

  /* ══ 二、因子定义 ═════════════════════════════════════════════ */
  var FACTORS = [
    { k:'temp',  n:'气温',   u:'℃',      s: CAL.temp.s, su:'%/℃',
      src:'实测标定', srcNote:'省内 1096 天回归，95%CI ' + CAL.temp.lo.toFixed(3) + '~' + CAL.temp.hi.toFixed(3) + ' %/℃',
      d:'日均气温高于 ' + CAL.temp.t0 + ' ℃ 的部分，低于该阈值不产生降温负荷' },
    { k:'cal',   n:'日历',   u:'—',       s: 1.00, su:'倍',
      src:'实测标定', srcNote:'非工作日 ' + CAL.cal.nonwork + ' %，春节窗口 ' + CAL.cal.spring + ' %',
      d:'工作日 / 非工作日 / 春节前后 ±' + CAL.cal.springWin + ' 天三档' },
    { k:'price', n:'电价',   u:'元/kWh',  s: -4.50, su:'%/(元/kWh)',
      src:'时段取自现行分时电价', srcNote:'尖峰、高峰、平段、低谷四档时段划分',
      d:'分时电价相对日均电价的偏离，作用于日内形态' },
    { k:'carb',  n:'碳价',   u:'%',       s: -0.12, su:'%/%',
      src:'先验取值', srcNote:'碳价日度序列不在本平台数据范围内，按行业典型值取，可在页面上改',
      d:'碳排放权价格的日变化率，经工业用户生产计划间接传导' }
  ];

  var HOURS = (function () { var a=[]; for (var i=0;i<24;i++) a.push(i+':00'); return a; })();

  /* 场景：给出日内气温形态、日历档位与碳价变动，均为可改的情景输入 */
  var SCEN = [
    { k:'norm', n:'常态日',  cal:'work',   c: 1.00,
      t:[16.2,15.6,15.1,14.8,14.7,15.0,16.1,17.8,19.6,21.2,22.5,23.4,23.8,23.9,23.4,22.6,21.5,20.3,19.2,18.4,17.8,17.2,16.8,16.4],
      note:'气温在阈值附近往复，降温负荷仅在午后出现' },
    { k:'hot',  n:'高温日',  cal:'work',   c: 1.40,
      t:[28.6,27.9,27.3,26.9,26.8,27.4,28.9,30.8,32.6,34.1,35.4,36.5,37.2,37.4,37.0,36.2,35.0,33.4,31.9,30.8,30.0,29.4,29.0,28.7],
      note:'全日高于阈值，降温负荷持续' },
    { k:'cold', n:'低温日',  cal:'work',   c: 0.80,
      t:[2.1,1.6,1.2,0.9,0.8,1.0,1.8,3.0,4.6,6.1,7.3,8.2,8.7,8.8,8.3,7.4,6.2,5.0,4.0,3.4,3.0,2.7,2.4,2.2],
      note:'全日低于阈值，气温项不产生修正，日水平由日历项决定' },
    { k:'hol',  n:'节假日',  cal:'nonwork', c: -0.60,
      t:[17.0,16.4,15.9,15.6,15.5,15.8,16.9,18.6,20.4,22.0,23.3,24.2,24.6,24.7,24.2,23.4,22.3,21.1,20.0,19.2,18.6,18.0,17.6,17.2],
      note:'非工作日，日水平整体下移' },
    { k:'spr',  n:'春节',    cal:'spring',  c: -0.20,
      t:[6.0,5.5,5.1,4.8,4.7,4.9,5.7,6.9,8.4,9.8,11.0,11.8,12.3,12.4,11.9,11.1,10.0,8.9,7.9,7.3,6.9,6.6,6.3,6.1],
      note:'工业作息主导，日水平大幅下移' }
  ];

  /* 分时电价时段形态：低谷 −1、平段 0、高峰 0.7、尖峰 1 */
  var PRICE_SHAPE = [-1,-1,-1,-1,-1,-1,-1,-1, 0, .7, .7, 0, 0, .7, .7, .7, .7, 0, 1, 1, 0, 0, -1, -1];

  var DEF = {
    region: '全省',
    scen: 'hot',
    t0:   CAL.temp.t0,          // 降温响应阈值 ℃
    sT:   CAL.temp.s,           // 降温响应斜率 %/℃
    sP:   -4.50,                // 电价灵敏度 %/(元/kWh)
    sC:   -0.12,                // 碳价灵敏度 %/%
    ampP: 0.85,                 // 峰谷电价差 元/kWh
    ampC: 2.4,                  // 碳价日变动率 %
    peak: 11800                 // 基线日峰荷 万千瓦
  };

  /* ══ 三、修正量合成：物理叠加，无权重乘子 ═══════════════════════ */
  function compose(o, sT) {
    var sc = SCEN[0];
    SCEN.forEach(function (s) { if (s.k === o.scen) sc = s; });

    var calPct = sc.cal === 'nonwork' ? CAL.cal.nonwork
               : sc.cal === 'spring'  ? CAL.cal.spring : 0;

    var cT=[], cL=[], cP=[], cC=[], tot=[], tK=[], dTe=[];
    for (var t = 0; t < 24; t++) {
      var T  = sc.t[t];
      var dT = Math.max(T - o.t0, 0);          // 超过阈值的部分，低于阈值不产生降温负荷
      var a  = sT * dT;                        // 气温分量 %
      var b  = calPct;                         // 日历分量 %（全日同值）
      var c  = o.sP * o.ampP * PRICE_SHAPE[t]; // 电价分量 %
      var e  = o.sC * o.ampC * sc.c;           // 碳价分量 %
      cT.push(a); cL.push(b); cP.push(c); cC.push(e);
      tK.push(T); dTe.push(dT);
      tot.push(a + b + c + e);
    }
    return { sc: sc, cT: cT, cL: cL, cP: cP, cC: cC, tot: tot, tK: tK, dT: dTe, calPct: calPct };
  }

  /* 由分量绝对值积分得到各因子的贡献权重（导出量） */
  function shares(C) {
    var s = { temp:0, cal:0, price:0, carb:0 };
    for (var t = 0; t < 24; t++) {
      s.temp  += Math.abs(C.cT[t]);
      s.cal   += Math.abs(C.cL[t]);
      s.price += Math.abs(C.cP[t]);
      s.carb  += Math.abs(C.cC[t]);
    }
    var tot = s.temp + s.cal + s.price + s.carb;
    if (tot <= 0) return { temp:0, cal:0, price:0, carb:0, tot:0 };
    return { temp: s.temp/tot*100, cal: s.cal/tot*100,
             price: s.price/tot*100, carb: s.carb/tot*100, tot: tot };
  }

  function curve(o, C) {
    // 基线：以场景内相对形态给出，仅用于展示修正的作用位置
    var shape = [];
    for (var t = 0; t < 24; t++) {
      var x = (t - 14) / 9.5;
      shape.push(0.60 + 0.40 * Math.exp(-x * x) + 0.06 * Math.exp(-Math.pow((t-9)/3.4,2)));
    }
    var mx = Math.max.apply(null, shape);
    var base = [], corr = [];
    for (var i = 0; i < 24; i++) {
      var L = o.peak * shape[i] / mx;
      base.push(L);
      corr.push(L * (1 + C.tot[i] / 100));
    }
    return { base: base, corr: corr };
  }

  /* ══ 四、对外接口 ═════════════════════════════════════════════ */
  function solve(opt) {
    var o = {}; for (var k in DEF) o[k] = DEF[k];
    for (var k2 in (opt || {})) if (opt[k2] != null) o[k2] = opt[k2];

    /* 地市维度：选了地市就用该地市的标定斜率与置信带。
       页面若已把 sT 显式改过（与所选地市的标定值不同），以页面给的为准——
       参数是给人改的，不能因为选了地市就把人手填的值覆盖掉。 */
    var RC = calOf(o.region);
    var autoS = (opt && opt.sT != null) ? false : true;
    if (autoS) o.sT = RC.s;
    var bandLo = autoS ? RC.lo : CAL.temp.lo;
    var bandHi = autoS ? RC.hi : CAL.temp.hi;

    var C  = compose(o, o.sT);
    var K  = curve(o, C);
    var SH = shares(C);

    // 置信区间带：气温系数在 95%CI 两端取值时的修正曲线
    var Clo = compose(o, bandLo), Chi = compose(o, bandHi);
    var Klo = curve(o, Clo), Khi = curve(o, Chi);

    // 关键指标
    function peakOf(a){ return Math.max.apply(null, a); }
    function sumOf(a){ var s=0; a.forEach(function(v){s+=v;}); return s; }
    var pkB = peakOf(K.base), pkC = peakOf(K.corr);
    var eB  = sumOf(K.base),  eC  = sumOf(K.corr);
    var mx = 0, imx = 0;
    C.tot.forEach(function (v, i) { if (Math.abs(v) > Math.abs(mx)) { mx = v; imx = i; } });

    // 输入敏感度：各输入 ±10 % 对日峰荷修正量的影响
    var KEYS = [{k:'sT',n:'降温响应斜率'},{k:'t0',n:'降温响应阈值'},
                {k:'sP',n:'电价灵敏度'},{k:'ampP',n:'峰谷电价差'},
                {k:'sC',n:'碳价灵敏度'},{k:'ampC',n:'碳价日变动率'}];
    var pk0 = (pkC / pkB - 1) * 100;
    var sens = KEYS.map(function (kk) {
      var out = {};
      [-0.1, 0.1].forEach(function (dv) {
        var q = {}; for (var z in o) q[z] = o[z];
        q[kk.k] = o[kk.k] * (1 + dv);
        var c2 = compose(q, q.sT), k2c = curve(q, c2);
        var eb = sumOf(k2c.base), ec = sumOf(k2c.corr);
        out[dv < 0 ? 'lo' : 'hi'] = {
          pk: (peakOf(k2c.corr) / peakOf(k2c.base) - 1) * 100,
          e:  eb > 0 ? (ec / eb - 1) * 100 : 0
        };
      });
      return { k: kk.k, n: kk.n, cur: o[kk.k],
               pkLo: out.lo.pk, pkHi: out.hi.pk, eLo: out.lo.e, eHi: out.hi.e,
               dPk: out.hi.pk - out.lo.pk, dE: out.hi.e - out.lo.e };
    });

    return {
      opt: o, cal: CAL, C: C, K: K, share: SH,
      region: o.region, regionCal: RC, cityCal: CITY_CAL,
      band: { lo: Klo, hi: Khi, cLo: Clo, cHi: Chi, s: o.sT, sLo: bandLo, sHi: bandHi },
      hours: HOURS, factors: FACTORS, priceShape: PRICE_SHAPE, scen: C.sc,
      stat: {
        pkBase: pkB, pkCorr: pkC, pkPct: pk0,
        ePct: eB > 0 ? (eC / eB - 1) * 100 : 0,
        maxRate: mx, maxAt: imx,
        pkLo: (peakOf(Klo.corr) / peakOf(Klo.base) - 1) * 100,
        pkHi: (peakOf(Khi.corr) / peakOf(Khi.base) - 1) * 100,
        hoursAbove: C.dT.filter(function (v) { return v > 0; }).length,
        dTmax: Math.max.apply(null, C.dT)
      },
      sens: sens
    };
  }

  return { solve: solve, CAL: CAL, FACTORS: FACTORS, SCEN: SCEN, DEF: DEF,
           PRICE_SHAPE: PRICE_SHAPE, HOURS: HOURS,
           CITY_CAL: CITY_CAL, CITIES: CITIES, calOf: calOf, peakOfRegion: peakOfRegion };
})();
