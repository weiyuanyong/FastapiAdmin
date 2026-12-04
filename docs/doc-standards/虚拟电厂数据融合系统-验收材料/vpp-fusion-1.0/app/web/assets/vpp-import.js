/* 数据导入 —— 把外部名录与数据导进平台的统一入口。

   为什么单独做一个构件而不是各页各写一份:
     位置是定下来的:运营商名录、二级用户、新增负荷类型等增量数据,
     一律从「多元数据采集与监控」这一个口子进,不在下游的资源池聚合页再开一个。
     三类对象来源不同、列不同，但人要做的事是同一件:
       选类型 → 看清要哪几列 → 给文件 → 看解析对不对 → 确认。
     所以这里只有一个弹窗、一个流程，类型之间只换列定义与校验规则。

   落库走 /api/lab/ds/*(独立 SQLite 的 lab_ds 表)。导进来的行原样留档，
   不在存储层拆成宽表——各页按 kind 自己取用，谁用谁解释。

   只认 CSV。Excel「另存为 CSV」两步就到，而在浏览器里解 xlsx 要拖一个解析库进来，
   对一个内网工具不值当。模板按 UTF-8 带 BOM 下发，Excel 双击打开不乱码。 */
(function () {
  if (window.VIMP) return;

  var CITY = ['杭州市','宁波市','温州市','嘉兴市','湖州市','绍兴市','金华市','衢州市','舟山市','台州市','丽水市'];
  var RES  = ['工业可调','中央空调','储能','充电桩','分布式光伏'];

  /* ── 五类数据的列定义 ────────────────────────────────────────
     req  必填；num 数值；int 整数；enum 限定取值；date/time 格式校验。
     hint 写在表头下面，不是提示气泡——人在填表时不会去悬停。        */
  var KINDS = {
    operator: {
      nm: '虚拟电厂运营商',
      use: '省内运营商名录。导入后全站的运营商口径即按这份名录组织：'
         + '各家按自己声明的资源类型参加该类资源的容量与户数分摊，未填容量的按所在地市的用户规模代位；'
         + '名录为空时维持原有的按地市／按资源类型的组织方式。'
         + '完整名录在电力交易机构，按《浙江省虚拟电厂运营管理细则（试行）》第十四条注册公示后备案。'
         + '可对照的公开口径：截至 2026 年 5 月，全省累计接入运营商 46 家、聚合二级用户超 4400 户、'
         + '总可调能力超 190 万 kW（浙江日报 2026-05-18）——导完可用这三个数核对完整性。',
      /* 列按《浙江省虚拟电厂运营管理细则（试行）》的注册与评级口径定：
         主体身份名称、运营平台名称、交易类型（第十五条），
         等级为省电力负荷管理中心按月评定并向社会公布的 A+ ~ D 五档（第三十五条）。 */
      cols: [
        { k:'name',  nm:'运营商全称', req:true, w:230, hint:'主体身份名称，与注册备案一致' },
        { k:'plat',  nm:'运营平台名称', w:170, hint:'留空按运营商全称' },
        { k:'city',  nm:'所在地市',   req:true, enum:CITY },
        { k:'scope', nm:'覆盖范围',   hint:'留空按所在地市' },
        { k:'trade', nm:'交易类型',   enum:['调峰类','调频类'], hint:'留空按调峰类' },
        { k:'res',   nm:'资源类型',   hint:'多个用顿号隔开', w:170 },
        { k:'cap',   nm:'接入容量',   u:'万kW', num:true, min:0 },
        { k:'users', nm:'二级用户数', u:'户',   num:true, min:0, int:true },
        { k:'lvl',   nm:'等级',       enum:['A+','A','B','C','D'], hint:'省电力负荷管理中心按月评定' }
      ],
      /* 模板样例只演示填法，用的是不指向任何真实主体的占位名称——
         模板里摆上像真的公司名，会被当成平台已有的名录。 */
      sample: [
        ['示例运营商（一）有限公司','示例运营平台一号','杭州市','杭州市','调峰类','工业可调、中央空调','12.5','168','A+'],
        ['示例运营商（二）有限公司','','宁波市','宁波市','调峰类','工业可调、储能','9.8','131','A'],
        ['示例运营商（三）有限公司','','宁波市','宁波市北仑区','调频类','储能','6.2','86','B']
      ]
    },
    user: {
      nm: '二级用户',
      use: '参与响应的用电主体。导入后：调度策略沙盘推演把它并入资源池（没有历史实绩，按「数据不足」档、'
         + '以 接入容量 × 可调比例 参与排序与缺口分配）；可调能力边界解算与多目标调度优化把它的接入容量'
         + '加到对应资源类别上。所属运营商写明且覆盖该地市的照用，留空或覆盖不到的按名录就近归属。',
      cols: [
        { k:'name',  nm:'用户名称',   req:true, w:230 },
        { k:'city',  nm:'所在地市',   req:true, enum:CITY },
        { k:'type',  nm:'负荷类型',   req:true, hint:'五类资源名称，或负荷类型表里导入的新类型', w:130 },
        { k:'cap',   nm:'接入容量',   u:'kW', req:true, num:true, min:0 },
        { k:'ratio', nm:'可调比例',   u:'%',  num:true, min:0, max:100, hint:'留空按该负荷类型的典型可调比例' },
        { k:'plan',  nm:'开通方案',   enum:['移峰填谷','需求响应','集中检修'], hint:'留空按需求响应' },
        { k:'oper',  nm:'所属运营商', hint:'留空按名录就近归属', w:200 }
      ],
      sample: [
        ['示例制造有限公司','杭州市','工业可调','2400','35','需求响应','示例运营商（一）有限公司'],
        ['示例商业广场','宁波市','中央空调','1600','22','移峰填谷','']
      ]
    },
    loadtype: {
      nm: '负荷类型',
      use: '新增一类可调资源（如数据中心、5G 基站）。归类为五类之一的，它名下用户的容量并入该类；'
         + '归类为「其他」的，可调能力边界解算按这里给的可调比例、全额到位时间与可持续时长，'
         + '为该类资源单独算一条边界（功率界、能量界、爬坡界三条取小），与五类并列给出。',
      cols: [
        { k:'name',  nm:'类型名称',     req:true, w:150 },
        { k:'group', nm:'归类',         req:true, enum:['空调类','储能类','工业可调','充电设施','分布式光伏','其他'] },
        { k:'ratio', nm:'典型可调比例', u:'%',   req:true, num:true, min:0, max:100 },
        { k:'tfull', nm:'全额到位时间', u:'min', num:true, min:0 },
        { k:'dur',   nm:'可持续时长',   u:'h',   num:true, min:0 }
      ],
      sample: [
        ['数据中心','其他','15','10','4'],
        ['5G 基站','其他','8','5','2']
      ]
    },
    /* 实测电碳因子：全省口径的分时分区因子、电碳表系统在示范地市的用户节点因子，
       拿到哪份导哪份。15 分钟一条也照收，平台按小时取平均后与模型逐格比对。 */
    cfactor: {
      nm: '实测电碳因子',
      use: '分时分区电碳因子的实测或官方核算值。导入后，分区分月电碳因子测算页的「实测对照」视图'
         + '按地市 × 月份 × 小时与模型逐格比对，给出偏差与按地市的校正系数；没有数据的格子照用模型值。'
         + '15 分钟一条的数据照收，按小时取平均。',
      cols: [
        { k:'city', nm:'地区',   req:true, enum:['全省'].concat(CITY), hint:'全省或地市' },
        { k:'date', nm:'日期',   req:true, date:true, hint:'YYYY-MM-DD' },
        { k:'time', nm:'时刻',   req:true, time:true, hint:'HH:MM，该时段起点' },
        { k:'ef',   nm:'电碳因子', u:'kgCO₂/kWh', req:true, num:true, min:0, max:2 },
        { k:'src',  nm:'来源',   hint:'如：全省分时分区因子 / 示范地市电碳表', w:200 }
      ],
      sample: [
        ['衢州市','2026-07-15','19:00','0.5872','示例'],
        ['衢州市','2026-07-15','19:15','0.5866','示例'],
        ['全省','2026-07-15','12:00','0.4290','示例']
      ]
    }
  };

  /* ── CSV 解析 ─────────────────────────────────────────────── */
  // 双引号包裹、字段内逗号与换行、""转义，按 RFC 4180 处理;不做"看起来像就切"的近似。
  function parseCSV(txt) {
    txt = String(txt || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    var rows = [], row = [], cur = '', q = false, i;
    for (i = 0; i < txt.length; i++) {
      var ch = txt[i];
      if (q) {
        if (ch === '"') { if (txt[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
  }

  // Excel 默认存的 CSV 在中文 Windows 上是 GBK。先按 UTF-8 解，出现替换字符就改按 GBK 再解一遍。
  function decode(buf) {
    var u = new TextDecoder('utf-8').decode(buf);
    if (u.indexOf('�') < 0) return u;
    try { return new TextDecoder('gbk').decode(buf); } catch (e) { return u; }
  }

  /* ── 校验 ─────────────────────────────────────────────────── */
  function checkCell(c, v) {
    v = String(v == null ? '' : v).trim();
    if (!v) return c.req ? '必填' : '';
    if (c.enum && c.enum.indexOf(v) < 0) return '只能是 ' + c.enum.join('/');
    if (c.date && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return '日期要写成 YYYY-MM-DD';
    if (c.time && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(v)) return '时刻要写成 HH:MM';
    if (c.num) {
      var x = parseFloat(v);
      if (!isFinite(x)) return '要填数字';
      if (c.int && Math.abs(x - Math.round(x)) > 1e-9) return '要填整数';
      if (c.min !== undefined && x < c.min) return '不能小于 ' + c.min;
      if (c.max !== undefined && x > c.max) return '不能大于 ' + c.max;
    }
    return '';
  }

  // 表头对齐:优先按中文表头匹配，其次按字段名;都匹配不上就按列序对齐，
  // 并在结果里说清楚是按列序对的——不声不响按位置套最容易把整批数据错位。
  function mapHeader(kind, head) {
    var cs = KINDS[kind].cols, idx = [], byName = {}, byKey = {}, i;
    head.forEach(function (h, n) {
      var t = String(h).replace(/^﻿/, '').trim().replace(/[（(].*?[)）]\s*$/, '').trim();
      byName[t] = n; byKey[t.toLowerCase()] = n;
    });
    var hit = 0;
    for (i = 0; i < cs.length; i++) {
      var n = byName[cs[i].nm];
      if (n === undefined) n = byKey[cs[i].k];
      if (n === undefined) n = -1; else hit++;
      idx.push(n);
    }
    if (hit >= 2) return { idx: idx, byPos: false };
    return { idx: cs.map(function (_, n) { return n; }), byPos: true };
  }

  function parseRows(kind, table) {
    var cs = KINDS[kind].cols;
    if (!table.length) return { rows: [], bad: [], byPos: false, head: [] };
    var m = mapHeader(kind, table[0]);
    // 第一行能对上表头就当表头吃掉;对不上(按列序)则第一行也是数据
    var body = m.byPos ? table : table.slice(1);
    var rows = [], bad = [];
    body.forEach(function (r, n) {
      var o = {}, errs = [];
      cs.forEach(function (c, ci) {
        var v = m.idx[ci] >= 0 ? r[m.idx[ci]] : '';
        var e = checkCell(c, v);
        if (e) errs.push(c.nm + '：' + e);
        o[c.k] = String(v == null ? '' : v).trim();
      });
      if (errs.length) bad.push({ ln: n + (m.byPos ? 1 : 2), why: errs.join('；'), raw: r });
      else rows.push(o);
    });
    return { rows: rows, bad: bad, byPos: m.byPos, head: table[0] };
  }

  /* ── 模板 ─────────────────────────────────────────────────── */
  function csvCell(v) {
    v = String(v == null ? '' : v);
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function tplText(kind) {
    var K = KINDS[kind];
    var head = K.cols.map(function (c) { return c.nm + (c.u ? '(' + c.u + ')' : ''); });
    var lines = [head.map(csvCell).join(',')];
    (K.sample || []).forEach(function (r) { lines.push(r.map(csvCell).join(',')); });
    return '﻿' + lines.join('\r\n') + '\r\n';
  }
  function download(name, text) {
    var b = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
  }

  /* ── 样式 ─────────────────────────────────────────────────── */
  function style() {
    if (document.getElementById('vimpSt')) return;
    var s = document.createElement('style'); s.id = 'vimpSt';
    s.textContent =
      '.vimp-mask{position:fixed;inset:0;background:rgba(3,8,16,.62);z-index:3000;backdrop-filter:blur(2px)}'
    + '.vimp{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:3001;'
    + 'width:min(980px,94vw);max-height:90vh;display:flex;flex-direction:column;'
    + 'background:var(--bg-2,#0A1424);border:1px solid var(--bd,rgba(140,170,225,.14));'
    + 'border-radius:var(--r,14px);box-shadow:var(--shadow,0 18px 46px -22px rgba(0,0,0,.7))}'
    + '.vimp .vh{display:flex;align-items:center;gap:10px;padding:14px 18px;'
    + 'border-bottom:1px solid var(--bd,rgba(140,170,225,.14));font-size:14px;color:var(--ink,#E9F1F9);font-weight:600}'
    + '.vimp .vh .x{margin-left:auto;cursor:pointer;color:var(--ink-3,#5A6E8E);font-size:15px;padding:0 4px}'
    + '.vimp .vh .x:hover{color:var(--ink,#E9F1F9)}'
    + '.vimp .vb{padding:16px 18px;overflow:auto;flex:1}'
    + '.vimp .vf{display:flex;align-items:center;gap:10px;padding:12px 18px;'
    + 'border-top:1px solid var(--bd,rgba(140,170,225,.14))}'
    + '.vimp .vf .sp{margin-left:auto}'
    + '.vimp .lb{font-size:11.5px;color:var(--ink-3,#5A6E8E);margin:0 0 7px}'
    + '.vimp .seg{display:inline-flex;flex-wrap:wrap;border:1px solid var(--bd,rgba(140,170,225,.14));'
    + 'border-radius:9px;overflow:hidden}'
    + '.vimp .seg b{padding:7px 15px;font-size:12.5px;color:var(--ink-2,#93A6C4);cursor:pointer;font-weight:500;'
    + 'border-right:1px solid var(--bd,rgba(140,170,225,.14))}'
    + '.vimp .seg b:last-child{border-right:0}'
    + '.vimp .seg b.on{background:var(--cyan,#38BDF8);color:#04121f;font-weight:600}'
    + '.vimp .use{margin:13px 0 0;padding:11px 13px;border-radius:10px;font-size:12.5px;line-height:1.75;'
    + 'color:var(--ink-2,#93A6C4);background:var(--sunken,rgba(9,16,30,.40));'
    + 'border:1px solid var(--bd-2,rgba(140,170,225,.07))}'
    + '.vimp .cols{margin:11px 0 0;display:flex;flex-wrap:wrap;gap:7px}'
    + '.vimp .cols i{font-style:normal;font-size:11.5px;padding:4px 10px;border-radius:999px;'
    + 'border:1px solid var(--bd,rgba(140,170,225,.14));color:var(--ink-2,#93A6C4)}'
    + '.vimp .cols i.req{border-color:rgba(56,189,248,.45);color:var(--cyan,#38BDF8)}'
    + '.vimp .cols i s{text-decoration:none;color:var(--ink-3,#5A6E8E);margin-left:4px}'
    + '.vimp .bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:15px 0 0}'
    + '.vimp .btn{padding:7px 14px;font-size:12.5px;border-radius:8px;cursor:pointer;'
    + 'border:1px solid var(--bd,rgba(140,170,225,.14));background:transparent;color:var(--ink-2,#93A6C4);font-family:inherit}'
    + '.vimp .btn:hover{color:var(--ink,#E9F1F9);border-color:rgba(56,189,248,.4)}'
    + '.vimp .btn.p{background:var(--cyan,#38BDF8);color:#04121f;border-color:var(--cyan,#38BDF8);font-weight:600}'
    + '.vimp .btn:disabled{opacity:.45;cursor:not-allowed}'
    + '.vimp .fn{font-size:12px;color:var(--ink-3,#5A6E8E)}'
    + '.vimp textarea{width:100%;min-height:104px;margin-top:9px;padding:9px 11px;font-size:12px;line-height:1.6;'
    + 'font-family:var(--mono,monospace);border-radius:9px;resize:vertical;'
    + 'border:1px solid var(--bd,rgba(140,170,225,.14));background:var(--sunken,rgba(9,16,30,.40));color:var(--ink,#E9F1F9)}'
    + '.vimp .rs{margin:15px 0 0;font-size:12.5px;color:var(--ink-2,#93A6C4)}'
    + '.vimp .rs b{color:var(--cyan,#38BDF8);font-weight:600}'
    + '.vimp .rs u{text-decoration:none;color:var(--rose,#F4789B);font-weight:600}'
    + '.vimp table{width:100%;border-collapse:collapse;font-size:12px;margin-top:9px}'
    + '.vimp th{text-align:left;font-weight:600;font-size:11px;color:var(--ink-3,#5A6E8E);'
    + 'padding:7px 9px;border-bottom:1px solid var(--bd,rgba(140,170,225,.14));white-space:nowrap}'
    + '.vimp td{padding:6px 9px;border-bottom:1px solid var(--bd-2,rgba(140,170,225,.07));'
    + 'color:var(--ink-2,#93A6C4);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:240px}'
    + '.vimp .tw{max-height:240px;overflow:auto;border:1px solid var(--bd-2,rgba(140,170,225,.07));border-radius:9px;margin-top:9px}'
    + '.vimp .bad td{color:var(--rose,#F4789B)}'
    + '.vimp .his{margin-top:18px;padding-top:14px;border-top:1px solid var(--bd-2,rgba(140,170,225,.07))}'
    + '.vimp .his .hr{display:flex;align-items:center;gap:10px;padding:6px 0;font-size:12.5px;color:var(--ink-2,#93A6C4)}'
    + '.vimp .his .hr .t{color:var(--ink-3,#5A6E8E);font-family:var(--mono,monospace);font-size:11.5px}'
    + '.vimp .his .hr .d{margin-left:auto;color:var(--ink-3,#5A6E8E);cursor:pointer;font-size:11.5px}'
    + '.vimp .his .hr .d:hover{color:var(--rose,#F4789B)}';
    document.head.appendChild(s);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c];
    });
  }

  /* ── 弹窗 ─────────────────────────────────────────────────── */
  function open(o) {
    o = o || {};
    style();
    var kinds = (o.kinds && o.kinds.length ? o.kinds : Object.keys(KINDS))
                  .filter(function (k) { return KINDS[k]; });
    var kind = o.kind && kinds.indexOf(o.kind) >= 0 ? o.kind : kinds[0];
    var P = { rows: [], bad: [], byPos: false }, fname = '';

    var mask = document.createElement('div'); mask.className = 'vimp-mask';
    var box  = document.createElement('div'); box.className  = 'vimp';
    document.body.appendChild(mask); document.body.appendChild(box);
    function close() { mask.remove(); box.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    mask.onclick = close;

    function draw() {
      var K = KINDS[kind];
      var h = '<div class="vh">数据导入<span class="x">✕</span></div><div class="vb">';
      if (kinds.length > 1) {
        h += '<p class="lb">导入什么</p><div class="seg">'
           + kinds.map(function (k) {
               return '<b class="' + (k === kind ? 'on' : '') + '" data-k="' + k + '">' + esc(KINDS[k].nm) + '</b>';
             }).join('') + '</div>';
      } else {
        h += '<p class="lb">导入什么</p><div class="seg"><b class="on">' + esc(K.nm) + '</b></div>';
      }
      h += '<div class="use">' + esc(K.use) + '</div>';
      h += '<p class="lb" style="margin:15px 0 0">文件里要有这几列（带底色的必填，其余可空着）</p><div class="cols">'
         + K.cols.map(function (c) {
             return '<i class="' + (c.req ? 'req' : '') + '">' + esc(c.nm)
                  + (c.u ? '<s>' + esc(c.u) + '</s>' : '')
                  + (c.hint ? '<s>' + esc(c.hint) + '</s>' : '') + '</i>';
           }).join('') + '</div>';

      h += '<div class="bar"><button class="btn" id="vTpl">⭳ 下载模板</button>'
         + '<button class="btn" id="vPick">选择 CSV 文件</button>'
         + '<span class="fn" id="vFn">' + (fname ? esc(fname) : '还没有选文件，也可以把内容直接粘到下面') + '</span></div>'
         + '<input type="file" id="vFile" accept=".csv,text/csv,text/plain" style="display:none">'
         + '<textarea id="vTxt" placeholder="或把表格内容（含表头）直接粘在这里"></textarea>';

      if (P.rows.length || P.bad.length) {
        h += '<div class="rs">解析结果：可导入 <b>' + P.rows.length + '</b> 行'
           + (P.bad.length ? '，另有 <u>' + P.bad.length + '</u> 行需要先改' : '')
           + (P.byPos ? '　<span class="fn">（没认出表头，按列的先后顺序对应，请核对下面的预览）</span>' : '')
           + '</div>';
        if (P.rows.length) {
          h += '<div class="tw"><table><thead><tr>'
             + K.cols.map(function (c) { return '<th>' + esc(c.nm) + '</th>'; }).join('')
             + '</tr></thead><tbody>'
             + P.rows.slice(0, 20).map(function (r) {
                 return '<tr>' + K.cols.map(function (c) { return '<td>' + esc(r[c.k]) + '</td>'; }).join('') + '</tr>';
               }).join('')
             + '</tbody></table></div>';
          if (P.rows.length > 20) h += '<p class="lb" style="margin:7px 0 0">上面只列了前 20 行，导入时会全部写入。</p>';
        }
        if (P.bad.length) {
          h += '<div class="tw"><table><thead><tr><th style="width:64px">行号</th><th>问题</th></tr></thead><tbody>'
             + P.bad.slice(0, 30).map(function (b) {
                 return '<tr class="bad"><td>' + b.ln + '</td><td style="white-space:normal">' + esc(b.why) + '</td></tr>';
               }).join('') + '</tbody></table></div>';
        }
      }

      h += '<div class="his" id="vHis"><p class="lb">已经导入过的</p><div id="vHisB" class="fn">正在读取…</div></div>';
      h += '</div><div class="vf"><span class="fn" id="vMsg"></span><span class="sp"></span>'
         + '<button class="btn" id="vCancel">取消</button>'
         + '<button class="btn p" id="vOk"' + (P.rows.length ? '' : ' disabled') + '>确认导入'
         + (P.rows.length ? ' ' + P.rows.length + ' 行' : '') + '</button></div>';
      box.innerHTML = h;
      bind();
      loadHis();
    }

    function msg(t, bad) {
      var el = box.querySelector('#vMsg'); if (!el) return;
      el.textContent = t || '';
      el.style.color = bad ? 'var(--rose,#F4789B)' : 'var(--ink-3,#5A6E8E)';
    }

    function take(txt, name) {
      fname = name || '';
      P = parseRows(kind, parseCSV(txt));
      draw();
    }

    function bind() {
      box.querySelector('.vh .x').onclick = close;
      box.querySelector('#vCancel').onclick = close;
      [].forEach.call(box.querySelectorAll('.seg b[data-k]'), function (b) {
        b.onclick = function () { kind = b.getAttribute('data-k'); P = { rows:[], bad:[], byPos:false }; fname=''; draw(); };
      });
      box.querySelector('#vTpl').onclick = function () {
        download(KINDS[kind].nm + '导入模板.csv', tplText(kind));
      };
      var fi = box.querySelector('#vFile');
      box.querySelector('#vPick').onclick = function () { fi.click(); };
      fi.onchange = function () {
        var f = fi.files && fi.files[0]; if (!f) return;
        var rd = new FileReader();
        rd.onload = function () { take(decode(rd.result), f.name); };
        rd.onerror = function () { msg('文件读不出来，换个文件试试', true); };
        rd.readAsArrayBuffer(f);
      };
      // 粘贴、手打、拖入都要认：统一听 input，带一点防抖，
      // 否则边打字边重绘会把光标顶掉。
      var ta = box.querySelector('#vTxt'), tt = null;
      ta.oninput = function () {
        clearTimeout(tt);
        tt = setTimeout(function () {
          if (ta.value.trim()) take(ta.value, '粘贴的内容');
        }, 400);
      };

      var ok = box.querySelector('#vOk');
      ok.onclick = function () {
        if (!P.rows.length) return;
        ok.disabled = true; msg('正在写入…');
        VPP.api('/api/lab/ds/save', {
          kind: kind,
          name: fname || (KINDS[kind].nm + ' ' + new Date().toLocaleString('zh-CN')),
          cols: KINDS[kind].cols.map(function (c) { return { k: c.k, nm: c.nm, u: c.u || '' }; }),
          rows: P.rows,
          note: P.bad.length ? ('另有 ' + P.bad.length + ' 行未导入') : ''
        }).then(function (r) {
          if (!r || r.ok === false) throw new Error((r && r.msg) || '写入失败');
          try { if (VPP.toast) VPP.toast('已导入 ' + r.n + ' 行', 'ok'); } catch (e) {}
          if (o.onDone) { try { o.onDone(kind, r); } catch (e) {} }
          close();
        }).catch(function (e) {
          ok.disabled = false; msg(String((e && e.message) || e), true);
        });
      };
    }

    function loadHis() {
      var el = box.querySelector('#vHisB'); if (!el) return;
      VPP.api('/api/lab/ds?kind=' + encodeURIComponent(kind)).then(function (r) {
        var rs = (r && r.rows) || [];
        if (!rs.length) { el.textContent = '这类数据还没有导入过。'; return; }
        el.innerHTML = rs.map(function (x) {
          return '<div class="hr"><span class="t">' + esc(x.created) + '</span>'
               + '<span>' + esc(x.name) + '</span>'
               + '<span class="t">' + x.n_row + ' 行</span>'
               + (x.note ? '<span class="t">' + esc(x.note) + '</span>' : '')
               + '<span class="d" data-del="' + x.id + '">删除</span></div>';
        }).join('');
        [].forEach.call(el.querySelectorAll('[data-del]'), function (d) {
          d.onclick = function () {
            d.textContent = '删除中…';
            VPP.api('/api/lab/ds/delete', { id: +d.getAttribute('data-del') })
              .then(function () { loadHis(); if (o.onDone) { try { o.onDone(kind, null); } catch (e) {} } })
              .catch(function (e) { d.textContent = '删除失败'; msg(String(e.message || e), true); });
          };
        });
      }).catch(function () { el.textContent = '导入记录读不出来（后端未连通）。'; });
    }

    draw();
  }

  /* 取某一类已导入的全部行，合并各批次(新的在前)。页面拿它把导入的东西用起来。 */
  function rowsOf(kind) {
    return VPP.api('/api/lab/ds?kind=' + encodeURIComponent(kind)).then(function (r) {
      var ids = ((r && r.rows) || []).map(function (x) { return x.id; });
      if (!ids.length) return [];
      return Promise.all(ids.map(function (id) {
        return VPP.api('/api/lab/ds/rows?id=' + id + '&limit=20000')
          .then(function (d) { return (d && d.rows) || []; }).catch(function () { return []; });
      })).then(function (a) { return [].concat.apply([], a); });
    }).catch(function () { return []; });
  }

  window.VIMP = { open: open, KINDS: KINDS, rowsOf: rowsOf, parseCSV: parseCSV, CITY: CITY, RES: RES };
})();
