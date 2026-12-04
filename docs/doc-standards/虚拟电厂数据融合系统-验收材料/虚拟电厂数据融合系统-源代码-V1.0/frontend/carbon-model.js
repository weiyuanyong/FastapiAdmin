/* ===== 分区分月电力二氧化碳排放因子模型 =====

   一、模型要回答的两个不同问题，对应两个不同的因子
       ① 一度电用出去，对应多少排放？—— 平均排放因子 AEF。
          官方定义为"单位发电量（含火电、水电、风电、核电、太阳能等全部电力类型）
          的二氧化碳排放量"，"主要适用于基于地理位置来核算电力消费间接排放的场景"。
       ② 多用（或少用）一度电，系统排放变化多少？—— 边际排放因子 MEF。
          调节动作改变的是系统的边际，不是平均。国家温室气体自愿减排项目对
          可再生能源发电与用电侧能效提升类项目，核定减排量用的是区域电网
          基准线排放因子（OM / BM），其中 OM 的定义是：除低成本／必须运行机组
          （水、地热、风、低成本生物质、核、太阳能，以及外部电网调入电量）
          之外的全部机组，按上网电量加权的排放因子。
       本模型两个都算，并在输出中分列。可调能力与调度寻优两页取 MEF，
       存量用电的碳排核算取 AEF。

   二、标定：两个官方锚点，一个自由参数
       燃气度电排放由联合循环机组的热效率推得，取 0.40 kgCO₂/kWh；
       燃煤度电排放不自行假设，而由官方公布的「全国化石能源电力二氧化碳排放因子」
       与本省火电的气煤电量结构反推；
       外来受电排放因子是本模型唯一没有官方公布值的量，以官方公布的
       「浙江省级电力平均二氧化碳排放因子」反推。
       即：化石口径与省级口径两个官方数各锚定一处，模型内只有一个自由参数，
       不设任何整体缩放系数。

   三、时间颗粒度
       月度。分电源装机、年利用小时数及各类电源的月度出力特性均有公开统计口径；
       日内出力形态缺乏公开数据支撑。边际因子另按分时电价时段划分给出小时级取值，
       其时段边界取自现行分时电价文件，不另行假设。

   四、抽水蓄能
       按能量平衡口径处理：抽水耗电计入需求，放电不计入一次供给，
       循环效率损失由边际机组补足。放电电量若同时计入发电侧总量，
       会与其抽水时段的取用电量重复计算。

   五、空间分辨率
       地市因子按净受入法计算：本地发电排放 + 净受入电量 × 全省因子，除以本地用电量。
       这是电力系统碳排放流理论在只掌握净交换电量时的一阶简化。
       该式使各地市按用电量加权后恒等于全省因子，是恒等式而非标定结果，
       模型中不含任何分区修正系数与截断区间。                                      */

window.CARBON = (function () {

  /* ══ 一、边界数据 ═══════════════════════════════════════════════ */

  /* 分电源装机（万千瓦）与年利用小时数（小时）。
     ef 为度电排放（kgCO₂/kWh）：零排放电源直接取 0；燃煤、外来受电为标定量，
     在 calibrate() 中解出，此处的初值仅作为兜底。                         */
  var CAP = [
    { k:'nuke',  name:'核电',         cap:1041, hours:6800, ef:0,    kind:'base',  lcmr:true,  note:'秦山、三门、三澳' },
    { k:'wind',  name:'风电',         cap:680,  hours:2100, ef:0,    kind:'new',   lcmr:true,  note:'含海上风电' },
    { k:'pv',    name:'光伏',         cap:5947, hours:1110, ef:0,    kind:'new',   lcmr:true,  note:'公开值；已超过煤电（5380 万kW）成为省内第一大电源' },
    { k:'bio',   name:'生物质及其他', cap:985,  hours:5285, ef:0,    kind:'new',   lcmr:true,  note:'含垃圾发电，按可再生口径计零排放' },
    { k:'hydro', name:'常规水电',     cap:400,  hours:2500, ef:0,    kind:'peak',  lcmr:true,  note:'省内合计倒扣抽蓄后推算' },
    { k:'psh',   name:'抽水蓄能',     cap:988,  hours:1200, ef:0,    kind:'stor',  lcmr:true,  note:'按能量平衡口径处理，见下' },
    { k:'dc',    name:'外来受电',     cap:4594, hours:0,    ef:0.50, kind:'imp',   lcmr:true,  derived:true,
      note:'电量为全省电量平衡的平衡项，装机为通道额定容量' },
    { k:'coal',  name:'燃煤',         cap:5380, hours:0,    ef:0.88, kind:'therm', lcmr:false, derived:true,
      note:'装机为公开值；电量是省内发电量的平衡项，年利用小时数为输出' },
    { k:'gas',   name:'燃气',         cap:1900, hours:1800, ef:0.40, kind:'therm', lcmr:false, note:'按自身调峰任务给定年电量' }
  ];

  /* 官方公布值。逐年取自公告附件原件，卷面数值未作任何调整。 */
  var OFFICIAL = { zj:0.4974, eastChina:0.5500, national:0.5306, fossil:0.8273, year:2023,
                   doc:'生态环境部、国家统计局公告 2025 年第 47 号（2025-12-31）' };
  var HISTORY = [
    { y:2021, zj:0.5422, ec:0.5992, cn:0.5568, fossil:0.8426, doc:'公告 2024 年第 12 号' },
    { y:2022, zj:0.5153, ec:0.5617, cn:0.5366, fossil:0.8325, doc:'公告 2024 年第 33 号' },
    { y:2023, zj:0.4974, ec:0.5500, cn:0.5306, fossil:0.8273, doc:'公告 2025 年第 47 号' }
  ];
  /* 区域电网基准线排放因子（国家气候战略中心发布，用于自愿减排项目减排量核算）。
     OM 为电量边际排放因子，BM 为容量边际排放因子，单位 tCO₂/MWh，数值等同 kgCO₂/kWh。*/
  var BASELINE = { region:'华东区域电网', om:0.7782, bm:0.1951, vintage:'2024 年发布，OM 为 2020—2022 年加权值',
                   doc:'国家气候战略中心《2024 年减排项目中国区域电网二氧化碳基准线排放因子》' };

  /* 外来受电的送端省份及其官方省级因子（同一批公告，2023 年）。
     用于对标定所得的外来受电排放因子做一次独立校验：
     标定值应当落在送端因子按通道电量加权的可解释区间内。               */
  var SENDERS = [
    { ch:'灵绍直流',   from:'宁夏', ef:0.6187, mw:800,  note:'宁东送浙江，送端以燃煤为主' },
    { ch:'宾金直流',   from:'四川', ef:0.1564, mw:800,  note:'金沙江溪洛渡送金华，水电' },
    { ch:'白鹤滩—浙江', from:'四川', ef:0.1564, mw:800,  note:'水电' },
    { ch:'皖电东送',   from:'安徽', ef:0.6553, mw:500,  note:'1000 kV 交流，送端以燃煤为主' },
    { ch:'浙福交流',   from:'福建', ef:0.4211, mw:400,  note:'1000 kV 交流，送端电源结构较均衡' }
  ];
  var EC_EF = 0.5500;                 // 华东区域电力平均因子，用于 500 kV 联络线净受入

  var MONTHS = ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'];
  var HOURS = (function(){ var a=[]; for(var i=0;i<24;i++) a.push((i<10?'0':'')+i+':00'); return a; })();

  /* 分时电价时段档位：低谷 −1、平段 0、高峰 0.7、尖峰 1。
     与负荷预测页所用为同一组时段边界，取自现行分时电价文件。 */
  var TOU = [-1,-1,-1,-1,-1,-1,-1,-1, 0, 0.7, 0.7, 0, 0, 0.7, 0.7, 0.7, 0.7, 0, 1, 1, 0, 0, -1, -1];

  /* 月度出力形态（各自十二个月归一化，合计为 1）。依据为各类电源的公开月度出力特性。*/
  var SHAPE = {
    load:  [.088,.072,.076,.073,.078,.082,.102,.105,.088,.078,.076,.082],
    pv:    [.066,.068,.085,.092,.094,.078,.105,.104,.090,.085,.073,.060],
    wind:  [.100,.094,.096,.088,.076,.066,.062,.068,.080,.086,.090,.094],
    hydro: [.048,.050,.066,.092,.110,.134,.118,.108,.092,.070,.056,.056],
    nuke:  [.088,.080,.086,.078,.078,.084,.090,.090,.086,.078,.080,.082],
    bio:   [.0833,.0833,.0833,.0833,.0833,.0833,.0833,.0833,.0834,.0834,.0834,.0834],
    dc:    [.086,.074,.078,.076,.080,.084,.098,.100,.088,.080,.078,.078]
  };
  SHAPE.psh = SHAPE.load.slice();

  // 燃气在火电中的电量占比：迎峰度夏、度冬顶峰时段偏高，平季偏低
  var GAS_SHARE = [.14,.11,.10,.10,.10,.11,.16,.16,.12,.10,.11,.13];

  /* 地市数据。gen* 为本地电源禀赋（相对全省水平的倍数，按各类电源分列）；
     dShare 为该地市用电量占全省的比重。                                    */
  var CITIES = [
    { n:'杭州', rRe:0.98, rNu:0.20, rTh:1.02, rDc:1.00, dShare:0.164, tag:'负荷中心，以受入为主' },
    { n:'宁波', rRe:0.82, rNu:0.20, rTh:1.30, rDc:0.92, dShare:0.152, tag:'大型统调燃煤燃气机组集中' },
    { n:'温州', rRe:1.02, rNu:1.30, rTh:1.18, rDc:0.95, dShare:0.092, tag:'三澳核电在建，沿海火电较多' },
    { n:'嘉兴', rRe:1.06, rNu:4.00, rTh:1.22, rDc:0.96, dShare:0.094, tag:'秦山核电基地，同时火电密集' },
    { n:'湖州', rRe:1.28, rNu:0.20, rTh:0.72, rDc:1.02, dShare:0.062, tag:'分布式光伏渗透率高' },
    { n:'绍兴', rRe:1.04, rNu:0.20, rTh:0.90, rDc:1.24, dShare:0.086, tag:'灵绍直流落点' },
    { n:'金华', rRe:1.12, rNu:0.20, rTh:0.78, rDc:1.30, dShare:0.088, tag:'宾金直流落点' },
    { n:'衢州', rRe:1.26, rNu:0.20, rTh:0.74, rDc:1.04, dShare:0.049, tag:'水电与分布式光伏占比高' },
    { n:'舟山', rRe:1.35, rNu:0.20, rTh:1.16, rDc:0.86, dShare:0.026, tag:'海上风电富集，同时有燃煤机组' },
    { n:'台州', rRe:1.10, rNu:1.90, rTh:0.86, rDc:0.94, dShare:0.104, tag:'三门核电基地' },
    { n:'丽水', rRe:1.42, rNu:0.20, rTh:0.58, rDc:1.00, dShare:0.083, tag:'水电与分布式光伏占比最高' }
  ];

  /* 全省电量口径（亿千瓦时 / 无量纲）。两条平衡各解一个未知量：
       省内平衡：燃煤电量 = 省内发电量 − 省内其余电源发电量
       全省平衡：净受入电量 = 用电量 ÷ (1 − 线损率) − 省内发电量 × (1 − 厂用电率)
     燃煤的年利用小时数与净受入电量因而都是**输出**，各自都能拿去对公开数据。   */
  var BAL = { use: 7266.5, genLocal: 5450, loss: 0.043, aux: 0.042 };
  var DEMAND = BAL.use;

  var PSH_ETA = 0.75;                 // 抽蓄循环效率
  var USER = {};                      // 页面可覆盖的参数

  /* ══ 二、年电量与月度电量平衡 ═════════════════════════════════ */

  function annualEnergy(capOv, hrOv) {
    var e = {};
    CAP.forEach(function (c) {
      var cap = (capOv && capOv[c.k] != null) ? +capOv[c.k] : c.cap;
      var h   = (hrOv  && hrOv[c.k]  != null) ? +hrOv[c.k]  : c.hours;
      e[c.k] = cap * h / 1e4;         // 亿千瓦时
    });
    return e;
  }

  /* 抽蓄按能量平衡口径：
       上网电量 G = 除抽蓄外各电源发电量之和；
       抽水耗电 = 抽蓄放电量 ÷ 循环效率，其中循环损失部分由边际机组（燃煤）补足；
       抽蓄放电不计入一次供给。                                            */
  function balance(opt) {
    opt = opt || {};
    var E   = annualEnergy(opt.cap, opt.hours);
    var eta = (opt.eta != null && opt.eta > 0) ? +opt.eta : PSH_ETA;
    var use = (opt.use      != null && opt.use      > 0) ? +opt.use      : BAL.use;
    var gl  = (opt.genLocal != null && opt.genLocal > 0) ? +opt.genLocal : BAL.genLocal;
    var lo  = (opt.loss != null) ? +opt.loss : BAL.loss;
    var ax  = (opt.aux  != null) ? +opt.aux  : BAL.aux;

    var pump  = E.psh / eta;              // 抽水耗电（需求侧）
    var pLoss = pump - E.psh;             // 循环损失，同样落在需求侧

    /* 省内平衡：燃气按自身调峰任务给定，燃煤是省内发电量的平衡项。
       非化石出力增加时，先被挤出的是承担基本调峰的燃煤，而不是顶峰的燃气。   */
    var LOC = ['nuke','wind','pv','bio','hydro'];
    var locNon = 0; LOC.forEach(function (k) { locNon += E[k]; });
    /* 公开口径的"省内发电量"含抽蓄放电，而抽蓄放电是二次电量——它对应的抽水耗电
       已经由其他机组发过一次。故先扣除，得省内**一次**发电量，再让燃煤去平衡。 */
    var glPrim = Math.max(gl - E.psh, 0);
    var coal = Math.max(glPrim - locNon - E.gas, 0);

    /* 全省平衡：净受入电量。抽蓄的循环损失落在需求侧。 */
    var need = use / Math.max(1 - lo, 1e-6) + pLoss;   // 供电量需求
    var onGrid = glPrim * (1 - ax);                     // 省内一次上网电量
    var dc = Math.max(need - onGrid, 0);

    var gen = {}; LOC.forEach(function (k) { gen[k] = E[k]; });
    gen.gas = E.gas; gen.coal = coal; gen.dc = dc;

    /* 排放因子的分母：省内一次发电量 + 净受入电量 */
    var supply = glPrim + dc;

    var gsum = 0; for (var q = 0; q < 12; q++) gsum += GAS_SHARE[q];
    var rows = [];
    for (var m = 0; m < 12; m++) {
      var g = {};
      LOC.forEach(function (kk) { g[kk] = gen[kk] * SHAPE[kk][m]; });
      g.dc = dc * SHAPE.dc[m];
      var s0 = 0; for (var k1 in g) s0 += g[k1];
      var need_m = supply * SHAPE.load[m];
      var therm  = Math.max(need_m - s0, 0);
      g.gas  = Math.min(E.gas * GAS_SHARE[m] / gsum, therm);
      g.coal = Math.max(therm - g.gas, 0);
      var tot = 0; for (var k2 in g) tot += g[k2];
      rows.push({ m:m, name:MONTHS[m], g:g, gen:tot, therm:therm,
                  pump: pump * SHAPE.psh[m], psh: E.psh * SHAPE.psh[m] });
    }
    /* 月度拆分后的气煤合计与年度值可能有零点几个百分点的出入，
       统一按年度值归一，保证标定所依据的气煤结构不被月度形态改变。        */
    var mc = 0, mg = 0;
    rows.forEach(function (r) { mc += r.g.coal; mg += r.g.gas; });
    var kc = mc > 1e-9 ? coal / mc : 1, kg = mg > 1e-9 ? E.gas / mg : 1;
    rows.forEach(function (r) {
      r.g.coal *= kc; r.g.gas *= kg;
      var t = 0; for (var k in r.g) t += r.g[k];
      r.gen = t;
    });

    var capOf = function (k) {
      var v = 0; CAP.forEach(function (c) { if (c.k === k) v = c.cap; });
      if (opt.cap && opt.cap[k] != null) v = +opt.cap[k];
      return v;
    };
    /* 燃煤年利用小时数与净受入占用电量的比重都是输出，各自都是一道自检 */
    var hrs = { coal: capOf('coal') > 0 ? coal * 1e4 / capOf('coal') : 0,
                gas:  capOf('gas')  > 0 ? E.gas * 1e4 / capOf('gas')  : 0,
                dc:   capOf('dc')   > 0 ? dc    * 1e4 / capOf('dc')   : 0 };

    return { rows:rows, annual:E, gen:gen, supply:supply, demand:supply,
             use:use, genLocal:gl, genPrim:glPrim, onGrid:onGrid, needTot:need, dc:dc,
             dcShare: use > 1e-9 ? dc / use : 0, loss:lo, aux:ax,
             nonTot: locNon, pump:pump, pLoss:pLoss, eta:eta, thermHours:hrs,
             thermShare: supply > 1e-9 ? (coal + E.gas) / supply : 0,
             cleanGen: locNon + E.psh,
             wpGen: E.wind + E.pv };
  }

  /* 外来受电排放因子的独立校验：按送端省份的官方因子合成。
     特高压通道按额定容量 × 年利用小时估电量，其余部分视为 500 kV 联络线净受入，
     按华东区域电力平均因子计。得到的合成值与标定值对照，可判断标定量是否落在
     可解释的区间内——这是把最后一个自由参数变成可校验量的办法。            */
  function senderMix(dcTotal, hUHV) {
    var h = hUHV || 4500, rows = [], sumE = 0, sumEmi = 0;
    SENDERS.forEach(function (x) {
      var e = x.mw * h / 1e4;
      rows.push({ ch:x.ch, from:x.from, ef:x.ef, e:e, note:x.note });
      sumE += e; sumEmi += e * x.ef;
    });
    var rest = Math.max(dcTotal - sumE, 0);
    rows.push({ ch:'500 kV 联络线净受入', from:'华东区域', ef:EC_EF, e:rest,
                note:'按电量平衡与特高压受入之差计，取华东区域电力平均因子' });
    sumEmi += rest * EC_EF;
    var tot = sumE + rest;
    return { rows:rows, uhv:sumE, rest:rest, total:tot,
             ef: tot > 1e-9 ? sumEmi / tot : 0, hUHV:h };
  }

  /* ══ 三、标定 ═══════════════════════════════════════════════ */

  /* 锚点一：官方「全国化石能源电力二氧化碳排放因子」→ 定燃煤度电排放
       EF_fossil = (G_coal·ef_coal + G_gas·ef_gas) / (G_coal + G_gas)
     锚点二：官方「省级电力平均二氧化碳排放因子」→ 定外来受电排放因子
       EF_prov  = (G_coal·ef_coal + G_gas·ef_gas + G_dc·ef_dc) / G_supply           */
  function calibrate(bal, opt) {
    opt = opt || {};
    var efGas    = opt.efGas    != null ? +opt.efGas    : 0.40;
    var efFossil = opt.efFossil != null ? +opt.efFossil : OFFICIAL.fossil;
    var efProv   = opt.efProv   != null ? +opt.efProv   : OFFICIAL.zj;

    var Gc = bal.gen.coal, Gg = bal.gen.gas, Gd = bal.gen.dc;
    var Gf = Gc + Gg;

    /* 燃煤度电排放是机组的物理属性，不随调度结果变化，
       因此在基准工况下由化石锚点定一次，之后固定；
       页面上改动锚点或燃气取值时，它随之重解。                            */
    var B = baseCal(opt);
    var efCoal = (opt.efCoal != null) ? +opt.efCoal : B.efCoal;

    var emiTherm = Gc * efCoal + Gg * efGas;

    /* 两种模式：
       **标定** cal（默认）：外来受电排放因子由官方省级年度因子反解，
         年度合成因子因而恒等于官方值。用于对齐当前的法定核算口径。
       **前推** fwd：外来受电排放因子由**送端省份的官方因子**按通道电量加权合成，
         年度因子成为输出，可与官方公布值对照。此模式下模型没有任何拟合参数，
         也因此可以用于装机与用电量的情景测算。                            */
    var mix = senderMix(bal.dc, opt.hUHV);
    var efDc;
    if (opt.efDc != null) efDc = +opt.efDc;
    else if (opt.mode === 'fwd') efDc = mix.ef;
    else efDc = (Gd > 1e-9 ? (efProv * bal.supply - emiTherm) / Gd : 0);

    var fossilImplied = Gf > 1e-9 ? (Gc * efCoal + Gg * efGas) / Gf : 0;

    return { efCoal:efCoal, efGas:efGas, efDc:efDc, efFossil:efFossil, efProv:efProv,
             fossilImplied:fossilImplied, mode:(opt.mode === 'fwd' ? 'fwd' : 'cal'),
             senderEf: mix.ef, senderMix: mix,
             baseFossil: B.fossilImplied, baseDc: B.efDc,
             coalPinned: opt.efCoal != null, dcPinned: opt.efDc != null,
             // 折算供电煤耗，用于判断燃煤取值是否落在真实机组水平上
             coalGce: efCoal / 2.7725 * 1000 };
  }

  /* 基准工况（装机、利用小时、用电量全部取默认值）下解出的燃煤与外来受电排放因子。
     两个官方锚点在这里各用一次：化石口径定燃煤，省级口径定外来受电。      */
  var _base = {};
  function baseCal(opt) {
    opt = opt || {};
    var eg = opt.efGas    != null ? +opt.efGas    : 0.40;
    var ff = opt.efFossil != null ? +opt.efFossil : OFFICIAL.fossil;
    var fp = opt.efProv   != null ? +opt.efProv   : OFFICIAL.zj;
    var et = (opt.eta != null && opt.eta > 0) ? +opt.eta : PSH_ETA;
    var key = eg + '|' + ff + '|' + fp + '|' + et;
    if (_base[key]) return _base[key];
    var b0 = balance({ eta: et });
    var Gc = b0.gen.coal, Gg = b0.gen.gas, Gd = b0.gen.dc, Gf = Gc + Gg;
    var ec = Gc > 1e-9 ? (ff * Gf - Gg * eg) / Gc : 0;
    var ed = Gd > 1e-9 ? (fp * b0.supply - Gc * ec - Gg * eg) / Gd : 0;
    var r = { efCoal:ec, efDc:ed, fossilImplied: Gf > 1e-9 ? (Gc * ec + Gg * eg) / Gf : 0,
              hours:b0.thermHours, supply:b0.supply };
    _base[key] = r; return r;
  }

  function efMapOf(cal) {
    return { nuke:0, wind:0, pv:0, bio:0, hydro:0, psh:0,
             dc:cal.efDc, coal:cal.efCoal, gas:cal.efGas };
  }

  /* ══ 四、平均排放因子 AEF ═════════════════════════════════════ */
  function monthlyAEF(bal, cal) {
    var ef = efMapOf(cal), out = [];
    bal.rows.forEach(function (r) {
      var tot = 0, emi = 0;
      for (var k in r.g) { tot += r.g[k]; emi += r.g[k] * ef[k]; }
      out.push({ ef: tot > 1e-9 ? emi / tot : 0, gen: tot, emi: emi,
                 loss: r.pump - r.psh });
    });
    return out;
  }

  /* ══ 五、边际排放因子 MEF ═════════════════════════════════════
     口径一（官方简单 OM）：除必须运行机组外的全部机组按上网电量加权。
       本省即火电，等于火电电量加权因子。
     口径二（逐时）：尖峰与高峰时段边际机组为燃气，平段与低谷为燃煤。
       peakUnit 可切换为 'coal'，用于考察"尖峰仍由燃煤顶峰"这一情形。      */
  function marginal(bal, cal, opt) {
    opt = opt || {};
    var peakUnit = opt.peakUnit === 'coal' ? 'coal' : 'gas';
    var efPeak = peakUnit === 'coal' ? cal.efCoal : cal.efGas;

    /* 边际时段的取法有窄、宽两种：窄口径只把尖峰算作燃气边际，
       宽口径把尖峰与高峰都算作燃气边际。两者给出年均边际因子的上下界，
       官方公布的区域电网 OM 应落在区间内 —— 这是本模型不作拟合的校验方式。 */
    var wide = opt.mefBand !== 'narrow';
    var thr  = wide ? 0.7 : 1.0;
    var hourly = TOU.map(function (lv) { return lv >= thr ? efPeak : cal.efCoal; });
    var nPeakH = TOU.filter(function (lv) { return lv >= thr; }).length;
    var hNarrow = TOU.filter(function (lv) { return lv >= 1.0; }).length;
    var hWide   = TOU.filter(function (lv) { return lv >= 0.7; }).length;
    var avgOf = function (n) { return (n * efPeak + (24 - n) * cal.efCoal) / 24; };
    var band = { narrow:{ h:hNarrow, avg:avgOf(hNarrow) }, wide:{ h:hWide, avg:avgOf(hWide) } };

    // 官方简单 OM 口径：火电上网电量加权
    var Gc = bal.gen.coal, Gg = bal.gen.gas;
    var om = (Gc + Gg) > 1e-9 ? (Gc * cal.efCoal + Gg * cal.efGas) / (Gc + Gg) : 0;
    // 逐时口径的年均值（按小时数加权）
    var hourAvg = hourly.reduce(function (a, b) { return a + b; }, 0) / 24;

    // 自洽校验：逐时映射隐含的燃气年运行小时数 vs 燃气年等效满发小时数
    var runH  = nPeakH * 365;
    var fullH = (opt.hours && opt.hours.gas != null) ? +opt.hours.gas
              : (function () { var v = 1800; CAP.forEach(function (c) { if (c.k === 'gas') v = c.hours; }); return v; })();

    var byMonth = [];
    for (var m = 0; m < 12; m++) {
      var g = bal.rows[m].g;
      var t = g.coal + g.gas;
      byMonth.push({
        m:m, name:MONTHS[m],
        om: t > 1e-9 ? (g.coal * cal.efCoal + g.gas * cal.efGas) / t : 0,
        gasShare: t > 1e-9 ? g.gas / t : 0,
        peak: efPeak, base: cal.efCoal
      });
    }

    return { hourly:hourly, om:om, hourAvg:hourAvg, byMonth:byMonth, band:band, wide:wide,
             peakUnit:peakUnit, efPeak:efPeak, efBase:cal.efCoal, nPeakH:nPeakH,
             runH:runH, fullH:fullH, loadFactor: runH > 0 ? fullH / runH : 0,
             tou:TOU.slice(),
             chkFossil: { model:cal.fossilImplied, official:OFFICIAL.fossil,
                          dev:(cal.fossilImplied / OFFICIAL.fossil - 1) * 100 },
             chkOM: { model:hourAvg, official:BASELINE.om,
                      dev:(hourAvg / BASELINE.om - 1) * 100,
                      lo:Math.min(band.narrow.avg, band.wide.avg),
                      hi:Math.max(band.narrow.avg, band.wide.avg),
                      inBand: BASELINE.om >= Math.min(band.narrow.avg, band.wide.avg) &&
                              BASELINE.om <= Math.max(band.narrow.avg, band.wide.avg) } };
  }

  /* 各类调节动作的净碳排折算系数（kgCO₂ / kWh 调节量，正为净增排）。
     储能与有序充电是跨时段的电量转移，其净排放取决于两个时段的边际因子之差，
     用单一平均因子无法表达。                                              */
  function actionCoef(mef, etaRt) {
    var eP = mef.efPeak, eB = mef.efBase;
    var rt = (etaRt && etaRt > 0) ? etaRt : 0.88;
    return {
      shedPeak:  -eP,                  // 尖峰减负荷
      shedBase:  -eB,                  // 平谷段减负荷
      fillValley: eB,                  // 低谷增负荷
      essArb:     eB / rt - eP,        // 储能谷充峰放
      evShift:    eB - eP,             // 有序充电由峰移谷
      pvCurtail:  eB,                  // 分布式光伏限发
      etaRt: rt
    };
  }

  /* ══ 六、分区：净受入法 ═══════════════════════════════════════
     地市 c 的用电量 D_c = D_prov · dShare_c；
     地市本地各类电源发电量 G_{c,k} = G_{prov,k} · r_{c,k} · dShare_c / Σ(r·dShare)，
     使 Σ_c G_{c,k} = G_{prov,k} 逐类闭合；
     净受入 N_c = D_c − Σ_k G_{c,k}，按全省因子计排放；
     EF_c = (Σ_k G_{c,k}·ef_k + N_c·EF_prov) / D_c。
     由 Σ_c D_c = D_prov 且 Σ_c G_{c,k} = G_{prov,k}，
     Σ_c D_c·EF_c ≡ D_prov·EF_prov，即按用电量加权恒等于全省因子。         */
  function cityKeyOf(k) {
    if (k === 'pv' || k === 'wind' || k === 'bio' || k === 'hydro') return 'rRe';
    if (k === 'nuke') return 'rNu';
    if (k === 'coal' || k === 'gas') return 'rTh';
    return 'rDc';
  }

  function cityShares() {
    var keys = ['rRe','rNu','rTh','rDc'], s = {};
    keys.forEach(function (key) {
      var tot = 0;
      CITIES.forEach(function (c) { tot += c[key] * c.dShare; });
      s[key] = tot;
    });
    return s;
  }

  function cityFactors(bal, cal, aef) {
    var ef = efMapOf(cal), S = cityShares();
    var provEF = [];                       // 各月全省因子
    aef.forEach(function (x) { provEF.push(x.ef); });

    return CITIES.map(function (c) {
      var mo = [], annNum = 0, annDen = 0, detail = [];
      for (var m = 0; m < 12; m++) {
        var g = bal.rows[m].g, D = bal.rows[m].gen * c.dShare;
        var gc = {}, sum = 0, emi = 0;
        for (var k in g) {
          var key = cityKeyOf(k);
          var v = g[k] * c[key] * c.dShare / S[key];
          gc[k] = v; sum += v; emi += v * ef[k];
        }
        var net = D - sum;                                   // 净受入（可为负）
        var e = emi + net * provEF[m];
        var v2 = D > 1e-9 ? e / D : 0;
        mo.push(v2);
        annNum += e; annDen += D;
        if (m === 6) detail = { g:gc, gen:sum, demand:D, net:net, netRate:D > 1e-9 ? net / D : 0 };
      }
      return { n:c.n, tag:c.tag, dShare:c.dShare, ef:mo,
               annual: annDen > 1e-9 ? annNum / annDen : 0,
               demand: annDen, jul: detail };
    });
  }


  /* ══ 六之二、分时分区：四个时段 × 十一个地市 ═══════════════════
     "分时分区电碳因子"拆开就是两件事：
       分区 —— 下面第六节的节点因子式（本文件原称"净受入法"），它就是
                碳排放流理论的分布式电能实现：λ_node = Σλ_line_i·W_in_i / ΣW_in_i，
                除发电侧因子外只用关口电量，不需要全网潮流矩阵。
                依据：王春妍等.考虑电力市场化交易的电碳表计量及实现方法研究[J].
                电网技术,2024,48(6):2297-2306（式 4/5/6/9）；理论源头为
                周天睿,康重庆等.电力系统碳排放流分析理论初探[J].电力系统自动化,2012,36(7)。
       分时 —— 把月度的电源结构再按时段拆开。缺的只有"各类电源的日内出力"，
                逐条交代在下面，缺依据的一律按均匀处理并注明，不编形态。

     时段边界取自现行分时电价文件（见 TOU）：低谷 10h、平段 6h、高峰 6h、尖峰 2h。 */
  var BANDS = [
    { k:'sharp',  n:'尖峰', lv:1   },
    { k:'peak',   n:'高峰', lv:0.7 },
    { k:'flat',   n:'平段', lv:0   },
    { k:'valley', n:'低谷', lv:-1  }
  ];
  function bandIdx(h) {
    var lv = TOU[h];
    for (var i = 0; i < BANDS.length; i++) if (BANDS[i].lv === lv) return i;
    return 2;
  }
  function bandHours() {
    var a = [0, 0, 0, 0];
    for (var h = 0; h < 24; h++) a[bandIdx(h)]++;
    return a;
  }

  /* 光伏的日内出力：用太阳位置模型算，不用假设形态。
       赤纬角 δ = 23.45°·sin(2π(284+n)/365)，n 取各月中旬年积日；
       时角 ω = 15°·(t−12)，浙江经度接近 120°E，北京时与真太阳时可视为一致；
       太阳高度角 sin h = sinφ·sinδ + cosφ·cosδ·cosω，φ 取 30°N（浙江中部）；
       出力 ∝ max(0, sin h)，夜间自然为零，且随月份自动变化。
     这是可计算的天文量，不是拍的形态——日内颗粒度上唯一有硬依据的一类电源。 */
  var DOY = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349];
  function pvHour(m) {
    var phi = 30 * Math.PI / 180;
    var dec = 23.45 * Math.sin(2 * Math.PI * (284 + DOY[m]) / 365) * Math.PI / 180;
    var a = [], s = 0;
    for (var h = 0; h < 24; h++) {
      var w = 15 * (h + 0.5 - 12) * Math.PI / 180;
      var v = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(w);
      if (v < 0) v = 0;
      a.push(v); s += v;
    }
    return a.map(function (x) { return s > 1e-12 ? x / s : 1 / 24; });
  }

  /* 日内负荷形态：平台里没有全省系统负荷曲线（数仓的 15 分钟级表是建档工业用户，
     是避峰形态，不是系统负荷），所以不画曲线，只按分时电价的四个时段给四档负荷率：
       尖峰 1.00、低谷 1−峰谷差率，中间两档按时段档位线性内插。
     峰谷差率是公开的电力供需指标，做成页面参数（默认 0.35，可改）——
     整个分时结果对它的敏感性，页面上看得见。                              */
  var VPR = 0.35;
  function loadHour(vpr) {
    var d = (vpr != null && vpr > 0) ? +vpr : VPR;
    var lo = Math.max(1 - d, 0.05);
    var lv = { 1: 1.00, 0.7: lo + (1 - lo) * 0.80, 0: lo + (1 - lo) * 0.45, '-1': lo };
    var a = [], s = 0;
    for (var h = 0; h < 24; h++) { var v = lv[String(TOU[h])]; a.push(v); s += v; }
    return a.map(function (x) { return x / s; });
  }

  /* 一个月的逐小时电源结构。
     基荷与无公开日内形态的一律按均匀处理，并在 note 里逐条注明：
       核电   基荷运行、不参与调峰（调度规则）
       生物质 稳发
       风电   日内形态无公开统计 → 均匀
       常规水电 有调峰能力但无公开形态 → 均匀
       外来受电 特高压按计划曲线、日内平稳 → 均匀
       光伏   太阳位置模型（上面）
       燃煤燃气 平衡项，燃气优先顶高负荷时刻
     抽蓄放电与抽水耗电不进本结构，与月度 AEF 的口径保持一致（它们是二次电量）。 */
  var FLAT_K = ['nuke', 'bio', 'wind', 'hydro', 'dc'];
  var DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  function hourMix(row, m, vpr, cap) {
    var g = row.g, pv = pvHour(m), lw = loadHour(vpr);
    /* 一个"小时格"代表当月每天的同一小时，故该格的电量上限
       = 装机(万kW) × 当月天数 × 1 小时，换算到亿kWh 乘 1e-4。      */
    var hc = DAYS[m] * 1e-4;
    var capGas = (cap.gas || 0) * hc, capCoal = (cap.coal || 0) * hc;
    var H = [];
    for (var h = 0; h < 24; h++) {
      var o = {};
      FLAT_K.forEach(function (k) { o[k] = (g[k] || 0) / 24; });
      o.pv = (g.pv || 0) * pv[h];
      H.push(o);
    }
    // 火电承担每小时的剩余
    var therm = [], tSum = 0;
    for (var h2 = 0; h2 < 24; h2++) {
      var non = 0; for (var k2 in H[h2]) non += H[h2][k2];
      var t = row.gen * lw[h2] - non;
      if (t < 0) t = 0;
      therm.push(t); tSum += t;
    }
    var tTot = (g.coal || 0) + (g.gas || 0);
    var kk = tSum > 1e-9 ? tTot / tSum : 0;
    for (var h3 = 0; h3 < 24; h3++) therm[h3] *= kk;
    /* 火电逐格不得超过本省火电装机。超出的部分挪到还有裕度的格子里，
       迭代几轮即收敛；始终收不下说明这条负荷形态本身不可行，
       余量记在 spill 里由上层报出来，不默默丢掉。 */
    var capT = capGas + capCoal, spill = 0;
    for (var it = 0; it < 12; it++) {
      var over = 0, room = 0;
      therm.forEach(function (v) {
        if (v > capT) over += v - capT; else room += capT - v;
      });
      if (over < 1e-9) break;
      if (room < 1e-9) { spill = over; break; }
      var r2 = Math.min(1, over / room);
      for (var h4 = 0; h4 < 24; h4++) {
        if (therm[h4] > capT) therm[h4] = capT;
        else therm[h4] += (capT - therm[h4]) * r2;
      }
    }
    /* 燃气顶峰：按该格火电出力从高到低依次用掉燃气电量，但每格不得超过燃气装机
       ——原先不设这道约束，全年燃气会被一股脑塞进尖峰那两格，
       等于要求气电按两倍多额定出力运行。 */
    var ord = therm.map(function (v, i) { return i; })
                   .sort(function (a, b) { return therm[b] - therm[a]; });
    var left = g.gas || 0;
    /* 火电出力相同的几格（同一时段内负荷相同、又都没有光伏）作为一组平分燃气，
       不按排序先后一格吃满——否则同属平段的 20 点与 21 点会因为排序先后
       得出不同的因子，那是算法的假象，不是电源结构的差别。 */
    for (var i = 0; i < ord.length; ) {
      var j = i, t0 = therm[ord[i]];
      while (j < ord.length && Math.abs(therm[ord[j]] - t0) <= 1e-9 * Math.max(1, t0)) j++;
      var n = j - i, each = Math.min(left / n, t0, capGas);
      for (var q = i; q < j; q++) {
        var hi = ord[q];
        H[hi].gas = each; H[hi].coal = therm[hi] - each;
      }
      left -= each * n; i = j;
    }
    return { H:H, spill:spill, gasLeft:left, capGas:capGas, capCoal:capCoal };
  }

  /* 全省逐月 × 逐时段的电量与因子，以及按年聚合的四个时段因子 */
  function bandProv(bal, cal, opt) {
    opt = opt || {};
    var ef = efMapOf(cal), nb = BANDS.length;
    var capOf = function (k) {
      var v = 0; CAP.forEach(function (c) { if (c.k === k) v = c.cap; });
      if (opt.cap && opt.cap[k] != null) v = +opt.cap[k];
      return v;
    };
    var cap = { coal: capOf('coal'), gas: capOf('gas') };
    var byMonth = [], agg = [], spill = 0, gasLeft = 0, HM = [];
    for (var b = 0; b < nb; b++) agg.push({ w:{}, tot:0, emi:0 });
    bal.rows.forEach(function (row, m) {
      var mx = hourMix(row, m, opt.vpr, cap), H = mx.H;
      HM.push(H);
      spill += mx.spill; gasLeft += mx.gasLeft;
      var acc = [];
      for (var b2 = 0; b2 < nb; b2++) acc.push({ w:{}, tot:0, emi:0 });
      for (var h = 0; h < 24; h++) {
        var bi = bandIdx(h), a = acc[bi], A = agg[bi];
        for (var k in H[h]) {
          var v = H[h][k];
          a.w[k] = (a.w[k] || 0) + v; a.tot += v; a.emi += v * ef[k];
          A.w[k] = (A.w[k] || 0) + v; A.tot += v; A.emi += v * ef[k];
        }
      }
      byMonth.push(acc.map(function (a, bi2) {
        return { b:bi2, name:BANDS[bi2].n, gen:a.tot, w:a.w,
                 ef: a.tot > 1e-9 ? a.emi / a.tot : 0 };
      }));
    });
    var bands = agg.map(function (A, b3) {
      return { k:BANDS[b3].k, name:BANDS[b3].n, hours:bandHours()[b3],
               gen:A.tot, w:A.w, ef: A.tot > 1e-9 ? A.emi / A.tot : 0 };
    });
    /* 两道自检：火电装机装不下的电量（应为 0）、以及受装机上限约束后没能排下的
       燃气电量（燃气在尖峰、高峰全满仍有剩余时为正，说明燃气年电量与装机对不上）。 */
    return { bands:bands, byMonth:byMonth, cap:cap, HM:HM,
             spill:spill, gasLeft:gasLeft,
             gasFull: cap.gas > 0 ? gasLeft / Math.max(bal.gen.gas, 1e-9) : 0 };
  }

  /* ══ 逐小时 × 地市 ══════════════════════════════════════════
     国网浙江对外公布的分时分区电碳因子是"按小时、分地市"核算的，算法原话为：
       以某时段、某地区的总发电量与该地区净输入电量之和作分母，
       以该时段该地区火电发电碳排放与来自输出地区电量对应的碳排放之和作分子。
     这和下面的地市节点因子式是同一个式子。这里把它逐月逐小时算一遍：
     12 个月 × 24 小时 × 11 个地市；四个时段的结果是它按分时电价时段的汇总。
     每一格都做加权恒等校验，返回最大偏差。                               */
  function hourGrid(prov, cal) {
    var ef = efMapOf(cal), S = cityShares();
    var P = [], C = CITIES.map(function () { return []; });
    var pH = [], cH = CITIES.map(function () { return []; });
    var pN = [], pD = [], cN = CITIES.map(function () { return []; }), cD = CITIES.map(function () { return []; });
    for (var h0 = 0; h0 < 24; h0++) {
      pN.push(0); pD.push(0);
      CITIES.forEach(function (c, ci) { cN[ci].push(0); cD[ci].push(0); });
    }
    var maxDev = 0;
    prov.HM.forEach(function (H, m) {
      var row = [];
      CITIES.forEach(function (c, ci) { C[ci].push([]); });
      for (var h = 0; h < 24; h++) {
        var w = H[h], tot = 0, emi = 0;
        for (var k in w) { tot += w[k]; emi += w[k] * ef[k]; }
        var lp = tot > 1e-12 ? emi / tot : 0;
        row.push(lp); pN[h] += emi; pD[h] += tot;
        var wn = 0, wd = 0;
        CITIES.forEach(function (c, ci) {
          var sum = 0, e2 = 0;
          for (var k2 in w) {
            var v = w[k2] * c[cityKeyOf(k2)] * c.dShare / S[cityKeyOf(k2)];
            sum += v; e2 += v * ef[k2];
          }
          var D = tot * c.dShare, net = D - sum;
          var lc = D > 1e-12 ? (e2 + net * lp) / D : 0;
          C[ci][m].push(lc);
          cN[ci][h] += lc * D; cD[ci][h] += D;
          wn += lc * D; wd += D;
        });
        if (wd > 1e-12 && lp > 1e-12) maxDev = Math.max(maxDev, Math.abs(wn / wd / lp - 1) * 100);
      }
      P.push(row);
    });
    for (var h2 = 0; h2 < 24; h2++) {
      pH.push(pD[h2] > 1e-12 ? pN[h2] / pD[h2] : 0);
      CITIES.forEach(function (c, ci) { cH[ci].push(cD[ci][h2] > 1e-12 ? cN[ci][h2] / cD[ci][h2] : 0); });
    }
    return { prov:P, cities:C, provHour:pH, cityHour:cH, maxDev:maxDev,
             names:CITIES.map(function (c) { return c.n; }) };
  }

  /* 把四个时段的省级因子按节点因子式下沉到十一个地市 —— 44 个数。
     地市 c 在时段 t 的本地发电量按与月度同一套禀赋系数分摊，净受入带省级该时段因子，
     故 Σ_c D_c(t)·λ_c(t) ≡ D(t)·λ_prov(t)，加权恒等式仍成立（结果里给出偏差）。 */
  function cityBands(prov, cal) {
    var ef = efMapOf(cal), S = cityShares();
    var rows = CITIES.map(function (c) {
      var vals = [], detail = [];
      prov.bands.forEach(function (B) {
        var gc = {}, sum = 0, emi = 0;
        for (var k in B.w) {
          var key = cityKeyOf(k);
          var v = B.w[k] * c[key] * c.dShare / S[key];
          gc[k] = v; sum += v; emi += v * ef[k];
        }
        var D = B.gen * c.dShare, net = D - sum;
        vals.push(D > 1e-9 ? (emi + net * B.ef) / D : 0);
        detail.push({ gen:sum, demand:D, net:net, netRate: D > 1e-9 ? net / D : 0 });
      });
      return { n:c.n, tag:c.tag, dShare:c.dShare, ef:vals, detail:detail };
    });
    // 加权恒等校验：每个时段各地市按用电量加权应回到全省值
    var chk = prov.bands.map(function (B, i) {
      var n = 0, d = 0;
      rows.forEach(function (r) { var w = B.gen * r.dShare; n += r.ef[i] * w; d += w; });
      var v = d > 1e-9 ? n / d : 0;
      return { band:B.name, weighted:v, prov:B.ef,
               dev: B.ef > 1e-9 ? (v / B.ef - 1) * 100 : 0 };
    });
    return { rows:rows, check:chk };
  }

  /* ══ 七、主入口 ═══════════════════════════════════════════════ */
  function compute(opt) {
    opt = opt || {};
    var o = {}; for (var k in USER) o[k] = USER[k];
    for (var k2 in opt) if (opt[k2] != null) o[k2] = opt[k2];

    var bal = balance(o);
    var cal = calibrate(bal, o);
    var aef = monthlyAEF(bal, cal);
    var mef = marginal(bal, cal, o);
    var cities = cityFactors(bal, cal, aef);
    var bprov = bandProv(bal, cal, o);          // 四个时段的全省因子
    var bcity = cityBands(bprov, cal);          // 下沉到十一个地市 = 44 个数
    var hgrid = hourGrid(bprov, cal);           // 12 月 × 24 小时 × 11 地市

    var months = [], ef = [], mix = [];
    bal.rows.forEach(function (r, i) {
      var tot = aef[i].gen, re = 0, th = 0, dc = 0, nu = 0;
      for (var kk in r.g) {
        if (kk === 'pv' || kk === 'wind' || kk === 'bio') re += r.g[kk];
        if (kk === 'coal' || kk === 'gas') th += r.g[kk];
        if (kk === 'dc') dc += r.g[kk];
        if (kk === 'nuke') nu += r.g[kk];
      }
      months.push(r.name);
      mix.push({ m:r.name, g:r.g, gen:tot,
                 share:{ re:tot?re/tot:0, th:tot?th/tot:0, dc:tot?dc/tot:0, nu:tot?nu/tot:0 } });
    });

    var region = o.region || '全省';
    var city = null;
    cities.forEach(function (c) { if (c.n === region) city = c; });
    ef = city ? city.ef.slice() : aef.map(function (x) { return x.ef; });

    var n = 0, d = 0;
    bal.rows.forEach(function (r, i) {
      var w = city ? r.gen * city.dShare : aef[i].gen;
      n += ef[i] * w; d += w;
    });
    var annualAvg = d > 1e-9 ? n / d : 0;

    // 各地市按用电量加权是否回到全省——恒等式校验
    var wn = 0, wd = 0;
    cities.forEach(function (c) { wn += c.annual * c.demand; wd += c.demand; });
    var provAnnual = aef.reduce(function (a, x) { return a + x.ef * x.gen; }, 0) /
                     aef.reduce(function (a, x) { return a + x.gen; }, 0);

    return {
      months:months, hours:HOURS, ef:ef, aef:aef.map(function (x) { return x.ef; }),
      mix:mix, mef:mef, cal:cal, cities:cities, cityInfo:city, region:region,
      annualEnergy:bal.annual, gen:bal.gen, supply:bal.supply, demand:bal.demand,
      use:bal.use, genLocal:bal.genLocal, genPrim:bal.genPrim, onGrid:bal.onGrid, needTot:bal.needTot,
      dc:bal.dc, dcShare:bal.dcShare, loss:bal.loss, aux:bal.aux,
      cleanGen:bal.cleanGen, wpGen:bal.wpGen,
      sender:senderMix(bal.dc, o.hUHV),
      thermHours:bal.thermHours, thermShare:bal.thermShare, nonTot:bal.nonTot,
      mode:cal.mode, pump:bal.pump, pLoss:bal.pLoss, eta:bal.eta,
      efCoal:cal.efCoal, efGas:cal.efGas, efDc:cal.efDc,
      annualAvg:annualAvg, provAnnual:provAnnual,
      annualDev:(annualAvg - OFFICIAL.zj) / OFFICIAL.zj * 100,
      official:OFFICIAL.zj,
      action: actionCoef(mef, o.etaRt),
      /* 分时分区：四个时段 × （全省 + 十一个地市）。bandMonth 为逐月 × 逐时段，
         供曲线使用；check 是各时段的加权恒等校验。 */
      bands: { defs:BANDS.map(function (x) { return { k:x.k, n:x.n }; }),
               hours: bandHours(), vpr: (o.vpr != null ? +o.vpr : VPR),
               prov: bprov.bands, byMonth: bprov.byMonth, cap: bprov.cap,
               spill: bprov.spill, gasLeft: bprov.gasLeft,
               cities: bcity.rows, check: bcity.check, hourly: hgrid },
      identity: { weighted: wd > 1e-9 ? wn / wd : 0, prov:provAnnual,
                  dev: wd > 1e-9 ? (wn / wd / provAnnual - 1) * 100 : 0 },
      _cap:o.cap || null, _hours:o.hours || null
    };
  }

  /* 取某地区某月某小时的分时分区因子。region 为「全省」或地市名（可带「市」字）；
     month 0–11，hour 0–23。默认参数口径下结果缓存，供其他页面当作边界条件取用。 */
  var _hg = null;
  function factorAt(region, month, hour) {
    if (!_hg) { var r0 = compute({}); _hg = r0.bands.hourly; }
    var m = Math.max(0, Math.min(11, month | 0)), h = Math.max(0, Math.min(23, hour | 0));
    var nm = String(region || '全省').replace(/市$/, '');
    var ci = _hg.names.indexOf(nm);
    return ci < 0 ? _hg.prov[m][h] : _hg.cities[ci][m][h];
  }
  function hourTable() { if (!_hg) { var r0 = compute({}); _hg = r0.bands.hourly; } return _hg; }

  function setParams(p) {
    if (!p) return;
    ['eta','efCoal','efGas','efDc','etaRt','peakUnit','efFossil','efProv','mode',
     'use','genLocal','loss','aux','hUHV'].forEach(function (k) {
      if (p[k] != null && p[k] !== '') USER[k] = p[k];
    });
  }
  function resetParams() { USER = {}; }

  function meta() { return CAP.slice(); }
  function nameOf(k) { var n = k; CAP.forEach(function (c) { if (c.k === k) n = c.name; }); return n; }

  return {
    compute:compute, meta:meta, nameOf:nameOf, setParams:setParams, resetParams:resetParams,
    factorAt:factorAt, hourTable:hourTable,
    CITIES:CITIES, MONTHS:MONTHS, HOURS:HOURS, TOU:TOU,
    OFFICIAL:OFFICIAL, HISTORY:HISTORY, BASELINE:BASELINE, DEMAND:DEMAND,
    BAL:BAL, SENDERS:SENDERS, EC_EF:EC_EF
  };
})();
