/* ═══════════════════════════════════════════════════════════════════
   解算页四段式工作台 · 公用外壳
     段一 算例       —— 参数快照台账，可载入、可直接执行
     段二 参数配置   —— 每一项参数逐条摊开，带单位、取值范围与取值出处
     段三 算法执行   —— 单步推进；每步摊开输入、公式、数值代入、输出与自检
     段四 结果输出   —— 五步走完才生成；图形 / 数据表 / 校验 / 方法 / 用途
   各解算页只提供内容（参数表、算例、步骤、视图），不再各自写一套壳。
   ═══════════════════════════════════════════════════════════════════ */
window.LABSHELL = (function () {

  var L = window.IOLAB;

  function q(i) { return document.getElementById(i); }
  function f(n, d) { d = (d === undefined ? 2 : d);
    return Number(n).toLocaleString('zh-CN', { minimumFractionDigits:d, maximumFractionDigits:d }); }
  function pct(x) { return (x >= 0 ? '+' : '') + Number(x).toFixed(2) + '%'; }
  function pad(s, n) {
    var w = 0; s = String(s);
    for (var i = 0; i < s.length; i++) w += (s.charCodeAt(i) > 255 ? 2 : 1);
    var t = s; while (w < n * 2) { t += '　'; w += 2; }
    return t;
  }

  /* ── 计算过程行构造器 ─────────────────────────────────────── */
  function CL() {
    return { a:[],
      s:function (t) { this.a.push('<div class="cs">' + t + '</div>'); return this; },
      l:function (t) { this.a.push('<div class="cx">' + t + '</div>'); return this; },
      i:function (t) { this.a.push('<div class="cx ci">' + t + '</div>'); return this; },
      r:function (t) { this.a.push('<div class="cr">' + t + '</div>'); return this; },
      n:function (t) { this.a.push('<div class="cn">' + t + '</div>'); return this; },
      h:function () { return '<div class="calc">' + this.a.join('') + '</div>'; } };
  }
  function iotb(rows, last) {
    var h = '<table class="ltb iotb"><thead><tr><th>符号</th><th class="l">含义</th>'
      + '<th>取值</th><th>单位</th><th class="l">' + last + '</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      h += '<tr><td class="sym">' + r[0] + '</td><td class="l">' + r[1] + '</td><td>' + r[2]
        + '</td><td class="u">' + r[3] + '</td><td class="l src">' + r[4] + '</td></tr>';
    });
    return h + '</tbody></table>';
  }
  function chktb(rows) {
    var h = '<table class="ltb"><thead><tr><th>校验项</th><th>模型</th><th>对照</th>'
      + '<th>偏差</th><th>判定</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      h += '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td><td>' + r[3]
        + '</td><td class="' + (r[5] || 'ok') + '">' + r[4] + '</td></tr>';
    });
    return h + '</tbody></table>';
  }
  function blk(t, b, cls) {
    return '<div class="gsec' + (cls ? ' ' + cls : '') + '"><div class="gt">' + t
      + '</div><div class="gb">' + b + '</div></div>';
  }
  function doc(b) { return '<div class="doc">' + b + '</div>'; }
  function why(t) { return '<div class="whyb"><b>为什么这么算</b>' + t + '</div>'; }
  function note(t) { return '<p class="pnote">' + t + '</p>'; }
  function sec(t, b) { return '<div class="gsec"><div class="gt">' + t + '</div><div class="gb">' + b + '</div></div>'; }

  /* ── 主体 ─────────────────────────────────────────────────── */
  function mount(S) {
    var root = document.getElementById('root');
    var PARAMS = S.PARAMS, CASES = S.CASES, STEPS = S.STEPS;
    var PG = [], GRPS = [];
    PARAMS.forEach(function (p) { if (PG.indexOf(p.g) < 0) PG.push(p.g); });
    CASES.forEach(function (c) { if (GRPS.indexOf(c.grp) < 0) GRPS.push(c.grp); });

    var ST = { tab:'t1', grp:'全部', caseId:CASES[0].id, pg:PG[0],
               vw:(S.views[0] || {}).id, run:0, sel:0 };
    var VAL = {}, CUR = null, OPT = null, LOG = [], TIMER = null, T0 = 0, MK = null;

    function optOf(o) { return (o instanceof Array) ? o[0] : o; }
    function labOf(o) { return (o instanceof Array) ? o[1] : o; }
    function isChg(p) { return String(VAL[p.k]) !== String(p.def); }
    function curCase() { var c = CASES[0]; CASES.forEach(function (x) { if (x.id === ST.caseId) c = x; }); return c; }
    function paramOf(k) { var p = null; PARAMS.forEach(function (x) { if (x.k === k) p = x; }); return p; }
    function showVal(p) {
      if (p.t !== 'sel') return String(VAL[p.k]);
      var v = VAL[p.k], t = v;
      p.opts.forEach(function (o) { if (optOf(o) === v) t = labOf(o); });
      return t;
    }
    function loadCase(id) {
      var cs = null; CASES.forEach(function (c) { if (c.id === id) cs = c; });
      VAL = {}; PARAMS.forEach(function (p) { VAL[p.k] = p.def; });
      if (cs) for (var k in cs.ov) VAL[k] = cs.ov[k];
      ST.caseId = id;
    }
    function solve() { OPT = S.buildOpt(VAL); CUR = S.solve(OPT); }
    function ctx() { return { CUR:CUR, OPT:OPT, VAL:VAL, run:ST.run, sel:ST.sel,
                              f:f, pct:pct, pad:pad, CL:CL, iotb:iotb, chktb:chktb,
                              blk:blk, doc:doc, why:why, note:note, sec:sec, L:L }; }

    /* ── 骨架 ─────────────────────────────────────────────── */
    root.innerHTML =
      EXT.pageHead(S.title, S.sub)
      + '<div class="wtab" id="wtab">'
      + '<div class="t" data-t="t1">算例</div>'
      + '<div class="t" data-t="t2">参数配置</div>'
      + '<div class="t" data-t="t3">算法执行</div>'
      + '<div class="t" data-t="t4">结果输出</div>'
      + '<div class="sp"></div>'
      + '<div class="ic" id="icRun" title="执行解算">▶</div>'
      + '<div class="ic" id="icCsv" title="导出结果">⭳</div></div>'
      + '<div id="body"></div>'
      + '<div class="lstat">'
      + '<div class="s"><span class="led" id="led"></span><span id="stMsg">就绪</span></div>'
      + '<div class="s">算例 <span class="m" id="stCase">—</span></div>'
      + '<div class="s">步骤 <span class="m" id="stStep">0 / ' + STEPS.length + '</span></div>'
      + '<div class="s" id="stExtra"></div>'
      + '<div class="s">耗时 <span class="m" id="stMs">—</span></div></div>'
      + '<div class="mask" id="mask"></div>'
      + '<div class="modal" id="modal"><div class="mh"><span id="mTit">参数配置</span>'
      + '<span class="x"><span id="mClose">✕</span></span></div>'
      + '<div class="mb" id="mBody"></div>'
      + '<div class="mf"><button class="dbtn" id="mCancel">取消</button>'
      + '<button class="dbtn p" id="mOk">确定</button></div></div>';

    function setState(m, k) { q('stMsg').textContent = m; q('led').className = 'led' + (k ? ' ' + k : ''); }

    /* ── 段一 · 算例 ──────────────────────────────────────── */
    function viewCases() {
      var rows = CASES.filter(function (c) { return ST.grp === '全部' || c.grp === ST.grp; });
      var h = '<div class="wrk"><div class="lp"><div class="lh">分组<span class="r">' + GRPS.length + '</span></div>'
        + '<div class="lb gtree">'
        + '<div class="gi' + (ST.grp === '全部' ? ' on' : '') + '" data-g="全部">全部<span class="c">' + CASES.length + '</span></div>';
      GRPS.forEach(function (g) {
        var n = CASES.filter(function (c) { return c.grp === g; }).length;
        h += '<div class="gi' + (ST.grp === g ? ' on' : '') + '" data-g="' + g + '">' + g + '<span class="c">' + n + '</span></div>';
      });
      h += '</div></div><div>'
        + '<div class="filt"><div class="fr">'
        + '<div class="fi"><label>算例名称</label><input placeholder="请输入算例名称"></div>'
        + '<div class="fi"><label>分组</label><select><option>请选择分组</option>'
        + GRPS.map(function (g) { return '<option>' + g + '</option>'; }).join('') + '</select></div>'
        + '<div class="fi"><label>是否发布</label><select><option>请选择</option><option>是</option><option>否</option></select></div>'
        + '</div><div class="fb"><button class="dbtn">⌕ 搜索</button><button class="dbtn">↺ 重置</button>'
        + '<button class="dbtn p" id="btnNewCase">＋ 新建算例</button></div></div>'
        + '<div class="lp"><div class="lb">'
        + '<table class="dt"><thead><tr><th style="width:48px">ID</th><th>算例名称</th>'
        + '<th style="width:104px">分组</th><th style="width:66px">版本</th><th style="width:76px">发布</th>'
        + '<th style="width:96px">创建时间</th><th>说明</th><th style="width:132px">操作</th></tr></thead><tbody>';
      rows.forEach(function (c) {
        h += '<tr' + (c.id === ST.caseId ? ' class="sel"' : '') + '><td class="n">' + c.id + '</td>'
          + '<td class="l">' + c.nm + '</td><td>' + c.grp + '</td><td class="n">' + c.ver + '</td>'
          + '<td>' + (c.pub ? '<span class="tg g">已发布</span>' : '<span class="tg n">草稿</span>') + '</td>'
          + '<td class="n">' + c.ct + '</td><td class="l" style="color:var(--ink-2)">' + c.note + '</td>'
          + '<td class="op"><a data-act="load" data-id="' + c.id + '">载入</a>'
          + '<a data-act="param" data-id="' + c.id + '">参数</a>'
          + '<a data-act="run" data-id="' + c.id + '">执行</a></td></tr>';
      });
      h += '</tbody></table>'
        + '<div class="dpg"><span>共 ' + rows.length + ' 条</span>'
        + '<select><option>10 条/页</option><option>20 条/页</option></select>'
        + '<span class="dpb">‹</span><span class="dpb on">1</span><span class="dpb">›</span></div>'
        + '</div></div></div></div>';
      return h;
    }

    /* ── 段二 · 参数配置 ──────────────────────────────────── */
    function viewParams() {
      var cs = curCase();
      var list = PARAMS.filter(function (p) { return p.g === ST.pg; });
      var h = '<div class="wrk"><div class="lp"><div class="lh">参数组<span class="r">' + PG.length + '</span></div>'
        + '<div class="lb gtree">';
      PG.forEach(function (g) {
        var n = PARAMS.filter(function (p) { return p.g === g; }).length;
        var chg = PARAMS.filter(function (p) { return p.g === g && isChg(p); }).length;
        h += '<div class="gi' + (ST.pg === g ? ' on' : '') + '" data-pg="' + g + '">' + g
          + '<span class="c">' + (chg ? chg + '/' : '') + n + '</span></div>';
      });
      h += '</div></div><div>'
        + '<div class="filt"><div class="fr">'
        + '<div class="fi"><label>当前算例</label><span class="tg b">' + cs.nm + '</span></div>'
        + '<div class="fi"><label>版本</label><span style="font-family:var(--lmono);font-size:11.5px;color:var(--ink-2)">' + cs.ver + '</span></div>'
        + '<div class="fi"><label>参数组</label><span class="tg g">' + ST.pg + '</span></div>'
        + '<div class="fi"><label>已改动</label><span class="tg '
        + (PARAMS.filter(isChg).length ? 'a' : 'n') + '">' + PARAMS.filter(isChg).length + ' 项</span></div>'
        + '</div><div class="fb"><button class="dbtn" id="pReset">全部恢复默认</button>'
        + '<button class="dbtn p" id="pRun">保存并执行</button></div></div>'
        + '<div class="lp"><div class="lb">'
        + '<table class="dt"><thead><tr><th style="width:44px">序号</th><th>参数变量</th>'
        + '<th style="width:118px">当前值</th><th style="width:104px">默认值</th>'
        + '<th style="width:84px">单位</th><th style="width:132px">取值范围</th>'
        + '<th>取值出处</th><th style="width:96px">操作</th></tr></thead><tbody>';
      list.forEach(function (p, i) {
        var ch = isChg(p);
        h += '<tr><td class="n">' + (i + 1) + '</td><td class="l">' + p.nm + '</td>'
          + '<td class="n' + (ch ? ' chg' : '') + '">' + showVal(p) + '</td>'
          + '<td class="n" style="color:var(--ink-3)">' + (p.t === 'sel' ? (function () {
              var t = p.def; p.opts.forEach(function (o) { if (optOf(o) === p.def) t = labOf(o); }); return t; })()
            : p.def) + '</td>'
          + '<td>' + p.u + '</td><td class="n" style="color:var(--ink-3)">' + (p.rng || '—') + '</td>'
          + '<td class="l" style="color:var(--ink-2)">' + p.src + '</td>'
          + '<td class="op"><a data-cfg="' + p.k + '">配置</a>'
          + (ch ? '<a class="d" data-rst="' + p.k + '">恢复</a>' : '') + '</td></tr>';
      });
      h += '</tbody></table></div></div></div></div>';
      return h;
    }

    /* ── 段三 · 算法执行 ──────────────────────────────────── */
    function pend() {
      return '<div class="pendbox"><b>本步尚未执行</b>'
        + '点左侧「单步执行」推进一步，或「连续执行」跑完全部 ' + STEPS.length + ' 步；'
        + '执行后此处展开<b>数值代入的计算过程</b>、<b>本步输出</b>与<b>本步自检</b>。</div>';
    }
    function stepBody(i, done) {
      var c = ctx(), st = STEPS[i], h = '';
      if (st.input) h += blk('本步输入', st.input(c));
      if (st.algo)  h += blk('算法与公式', doc(st.algo(c)));
      if (!done) return h + pend();
      if (st.calc)   h += blk('计算过程　<span class="gtn">数值代入</span>', st.calc(c), 'calcblk');
      if (st.output) h += blk('本步输出', st.output(c));
      if (st.check)  h += blk('本步自检', st.check(c));
      return h;
    }
    function viewRun() {
      var h = '<div class="rk">';
      h += '<div class="lp"><div class="lh">执行控制<span class="r" id="runN">'
        + ST.run + ' / ' + STEPS.length + '</span></div><div class="lb">'
        + '<div class="ctlrow">'
        + '<button class="dbtn p" id="bStep">▶　单步执行</button>'
        + '<button class="dbtn" id="bAll">⏩　连续执行</button>'
        + '<button class="dbtn" id="bRst">↺　重置</button></div>'
        + '<div class="prog"><i id="pgBar" style="width:' + (ST.run / STEPS.length * 100).toFixed(0) + '%"></i></div>'
        + '<div class="slist">';
      STEPS.forEach(function (s, i) {
        var st = ST.run > i ? 'done' : (ST.run === i ? 'next' : 'wait');
        h += '<div class="si ' + st + (ST.sel === i ? ' sel' : '') + '" data-s="' + i + '">'
          + '<div class="sn">' + (i + 1) + '</div><div class="sx">'
          + '<b>' + s.nm + '</b><i>' + s.sub + '</i><u>产出　' + s.out + '</u></div>'
          + '<div class="sm">' + (st === 'done' ? '✓' : (st === 'next' ? '▶' : '○')) + '</div></div>';
      });
      h += '</div><div class="flownote">输入 → 算法 → 计算过程 → 输出，每一步的输出都是下一步的输入；'
        + STEPS.length + ' 步走完才生成结果输出段。</div></div></div>';
      var i2 = ST.sel;
      h += '<div class="lp"><div class="lh">步骤 ' + (i2 + 1) + '　' + STEPS[i2].nm
        + '<span class="r">' + (ST.run > i2 ? '已完成' : (ST.run === i2 ? '待执行' : '未开始')) + '</span></div>'
        + '<div class="lb" id="stepBody">' + stepBody(i2, ST.run > i2) + '</div></div>';
      h += '<div class="lp"><div class="lh">数据流水<span class="r" id="logN">' + LOG.length + ' 行</span></div>'
        + '<div class="lb"><div id="flow"></div>'
        + '<div class="lgh">求解日志</div><div class="llog" id="con"></div></div></div>';
      return h + '</div>';
    }
    function renderFlow() {
      var e = q('flow'); if (!e) return;
      var out = [];
      for (var i = 0; i < ST.run; i++) {
        var g = S.flow(i, ctx());
        if (g && g.length) out.push(['步骤 ' + (i + 1) + '　' + STEPS[i].nm, g]);
      }
      if (!out.length) {
        e.innerHTML = '<div class="flowempty">尚未执行。每完成一步，该步产出的量会在此累积，'
          + '可以看清数据是怎么一步步传下去的。</div>'; return;
      }
      var h = '';
      out.forEach(function (grp) {
        h += '<div class="fg"><div class="fgt">' + grp[0] + '</div>';
        grp[1].forEach(function (x) {
          h += '<div class="fr"><span class="k">' + x[0] + '</span><span class="v">' + x[1]
            + '<u>' + (x[2] || '') + '</u></span></div>';
        });
        h += '</div>';
      });
      e.innerHTML = h;
    }

    /* ── 段四 · 结果输出 ──────────────────────────────────── */
    function viewGate() {
      var CH = [['一', '算例', '选定一组输入；算例是可直接执行的参数快照'],
                ['二', '参数配置', PARAMS.length + ' 项参数逐条摊开，带单位、取值范围与取值出处'],
                ['三', '算法执行', STEPS.length + ' 步单步推进，每步摊开输入、公式、数值代入与自检'],
                ['四', '结果输出', S.views.map(function (v) { return v.nm; }).join(' / ')]];
      var h = '<div class="gate"><div class="gtit">结果输出尚未生成</div>'
        + '<p class="gsub">本页按「输入 → 算法 → 计算过程 → 输出」组织。'
        + '结果输出段在 ' + STEPS.length + ' 步算法<b>全部执行完成</b>后才生成——'
        + '这样每一个结果数都能顺着链条追回去：它由哪一步产出、用了哪些输入、代入的是哪个公式。</p>'
        + '<div class="chain">';
      CH.forEach(function (c, i) {
        var st = (i < 2 ? 'done' : (i === 2 ? (ST.run > 0 ? 'run' : 'next') : 'wait'));
        h += '<div class="cnode ' + st + '"><div class="cn">' + c[0] + '</div>'
          + '<div class="cx"><b>' + c[1] + '</b><i>' + c[2] + '</i></div></div>';
        if (i < 3) h += '<div class="carr">→</div>';
      });
      h += '</div><div class="gp">当前进度　<b>' + ST.run + ' / ' + STEPS.length + '</b> 步'
        + (ST.run > 0 ? '　已完成：' + STEPS.slice(0, ST.run).map(function (x) { return x.nm; }).join('、') : '')
        + '</div><div class="ctlrow">'
        + '<button class="dbtn p" id="gRun">▶　执行' + STEPS.length + '步并生成结果</button>'
        + '<button class="dbtn" id="gGo">前往算法执行段单步查看</button></div></div>';
      return h;
    }
    function viewData() {
      var h = '<div class="wk">'
        + '<div class="lp"><div class="lh">解算参数<span class="r">可直接微调</span></div>'
        + '<div class="lb"><div id="tree"></div></div></div>'
        + '<div class="lp"><div class="lh">主视图<div class="tabs">';
      S.views.forEach(function (v) {
        h += '<div class="tab' + (ST.vw === v.id ? ' on' : '') + '" data-v="' + v.id + '">' + v.nm + '</div>';
      });
      h += '</div></div><div class="lb">';
      S.views.forEach(function (v) {
        h += '<div class="vw' + (ST.vw === v.id ? ' on' : '') + '" id="' + v.id + '"></div>';
      });
      h += '</div></div>'
        + '<div class="lp"><div class="lh">解算读数<span class="r" id="rdTag">—</span></div>'
        + '<div class="lb"><div id="rd"></div></div></div></div>';
      return h;
    }
    function renderTree() {
      var e = q('tree'); if (!e) return;
      var h = '', last = '';
      (S.QUICK || []).forEach(function (k) {
        var p = paramOf(k); if (!p) return;
        if (p.g !== last) { h += '<div class="lgt">' + p.g + '</div>'; last = p.g; }
        h += '<div class="lrow"><label title="' + p.src + '">' + p.nm + '<i>' + p.u + '</i></label>'
          + '<input type="number" data-k="' + p.k + '" value="' + VAL[p.k] + '" step="' + (p.step || 1)
          + '" data-def="' + p.def + '"' + (isChg(p) ? ' class="dirty"' : '') + '></div>';
      });
      if ((S.QUICKSEL || []).length) {
        h += '<div class="lgt">口径</div>';
        S.QUICKSEL.forEach(function (k) {
          var p = paramOf(k); if (!p) return;
          h += '<div class="lrow"><label title="' + p.src + '">' + p.nm + '</label>'
            + '<select data-k="' + p.k + '" data-def="' + p.def + '"' + (isChg(p) ? ' class="dirty"' : '') + '>'
            + p.opts.map(function (o) { return '<option value="' + optOf(o) + '"'
                + (optOf(o) === VAL[p.k] ? ' selected' : '') + '>' + labOf(o) + '</option>'; }).join('')
            + '</select></div>';
        });
      }
      e.innerHTML = h;
    }
    function renderViews() {
      S.views.forEach(function (v) {
        var e = q(v.id); if (!e) return;
        e.innerHTML = v.render(ctx());
      });
      if (S.afterViews) S.afterViews(ctx(), ST.vw);
    }
    function renderRead() {
      var e = q('rd'); if (!e) return;
      var rows = S.readouts(ctx()), h = '';
      rows.forEach(function (r) {
        if (r.sep) { h += '<div class="lgt">' + r.sep + '</div>'; return; }
        h += '<div class="lmg"><div class="k">' + (r.c ? '<span class="sq" style="background:' + r.c + '"></span>' : '')
          + r.k + '</div><div class="v">' + r.v + (r.u ? '<u>' + r.u + '</u>' : '') + '</div>'
          + (r.d ? '<div class="d">' + r.d + '</div>' : '') + '</div>';
      });
      e.innerHTML = h;
      if (S.readTag) q('rdTag').textContent = S.readTag(ctx());
    }

    /* ── 绘制 ─────────────────────────────────────────────── */
    function paint() {
      [].forEach.call(document.querySelectorAll('#wtab .t'), function (e) {
        e.classList.toggle('on', e.getAttribute('data-t') === ST.tab);
      });
      var b = q('body');
      if (ST.tab === 't1') b.innerHTML = viewCases();
      else if (ST.tab === 't2') b.innerHTML = viewParams();
      else if (ST.tab === 't3') { b.innerHTML = viewRun(); renderFlow(); paintLog(); }
      else if (ST.run < STEPS.length) b.innerHTML = viewGate();
      else { b.innerHTML = viewData(); renderTree(); renderViews(); renderRead(); }
      var cs = curCase();
      q('stCase').textContent = '#' + cs.id + ' ' + cs.nm;
      q('stStep').textContent = ST.run + ' / ' + STEPS.length;
      if (S.status) q('stExtra').innerHTML = S.status(ctx());
    }

    function paintLog() {
      var e = q('con'); if (!e) return;
      e.innerHTML = LOG.join('\n');
      q('logN').textContent = LOG.length + ' 行';
      var bar = q('pgBar'); if (bar) bar.style.width = (ST.run / STEPS.length * 100).toFixed(0) + '%';
      e.parentNode.scrollTop = e.parentNode.scrollHeight;
    }
    function log(t, k) {
      var d = new Date();
      var ts = '<span class="t">[' + String(d.getHours()).padStart(2, '0') + ':'
        + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0') + ']</span> ';
      LOG.push(ts + (k ? '<span class="' + k + '">' + t + '</span>' : t));
      if (LOG.length > 240) LOG.shift();
    }

    /* ── 单步执行 ─────────────────────────────────────────── */
    function resetRun() {
      if (TIMER) { clearTimeout(TIMER); TIMER = null; }
      LOG = []; ST.run = 0; ST.sel = 0;
      var cs = curCase(), ch = 0;
      PARAMS.forEach(function (p) { if (isChg(p)) ch++; });
      solve();
      log('载入算例 #' + cs.id + '　' + cs.nm + '（' + cs.grp + '　' + cs.ver + '）', 'hi');
      log('参数装配完成：共 ' + PARAMS.length + ' 项，相对默认值改动 ' + ch + ' 项');
      if (S.bootLog) S.bootLog(ctx(), log);
      log('待执行，共 ' + STEPS.length + ' 步：' + STEPS.map(function (x) { return x.nm; }).join(' → '));
      setState('已就绪，等待执行', 'wn');
      q('stMs').textContent = '—';
    }
    function stepOnce() {
      if (ST.run >= STEPS.length) return false;
      if (ST.run === 0) { T0 = Date.now(); solve(); }
      var i = ST.run;
      S.stepLog(i, ctx(), log);
      ST.run = i + 1; ST.sel = i;
      if (ST.run >= STEPS.length) {
        var ms = Math.max(Date.now() - T0, 1);
        log(STEPS.length + ' 步执行完毕，累计耗时 ' + ms + ' ms；结果输出段已生成', 'ok');
        q('stMs').textContent = ms + ' ms';
        setState('解算完成', '');
      } else setState('执行中　第 ' + ST.run + ' / ' + STEPS.length + ' 步已完成　下一步 ' + STEPS[ST.run].nm, 'run');
      return true;
    }
    function runAll() {
      if (TIMER) { clearTimeout(TIMER); TIMER = null; }
      if (ST.run >= STEPS.length) { ST.tab = 't4'; paint(); return; }
      var tick = function () {
        if (!stepOnce()) { TIMER = null; return; }
        paint();
        if (ST.run < STEPS.length) TIMER = setTimeout(tick, 640); else TIMER = null;
      };
      tick();
    }
    function fullRun() { ST.tab = 't3'; resetRun(); paint(); runAll(); }

    /* ── 参数弹窗 ─────────────────────────────────────────── */
    function openCfg(k) {
      var p = paramOf(k); if (!p) return; MK = k;
      q('mTit').textContent = '配置参数 · ' + p.nm;
      var inp;
      if (p.t === 'sel') {
        inp = '<select class="lsel" id="mVal" style="width:100%;height:28px">'
          + p.opts.map(function (o) { return '<option value="' + optOf(o) + '"'
              + (optOf(o) === VAL[k] ? ' selected' : '') + '>' + labOf(o) + '</option>'; }).join('') + '</select>';
      } else {
        inp = '<input class="lin" id="mVal" type="number" step="' + (p.step || 1) + '" value="' + VAL[k]
          + '" style="width:100%;height:28px;text-align:right">';
      }
      q('mBody').innerHTML =
        '<table class="ltb"><tbody>'
        + '<tr><td>参数变量</td><td style="text-align:left;font-family:inherit">' + p.nm + '</td></tr>'
        + '<tr><td>所属参数组</td><td style="text-align:left;font-family:inherit">' + p.g + '</td></tr>'
        + '<tr><td>单位</td><td style="text-align:left;font-family:inherit">' + p.u + '</td></tr>'
        + '<tr><td>默认值</td><td>' + (p.t === 'sel' ? (function () { var t = p.def;
            p.opts.forEach(function (o) { if (optOf(o) === p.def) t = labOf(o); }); return t; })() : p.def) + '</td></tr>'
        + '<tr><td>取值范围</td><td style="text-align:left;font-family:inherit">' + (p.rng || '—') + '</td></tr>'
        + '<tr><td>取值出处</td><td style="text-align:left;font-family:inherit">' + p.src + '</td></tr>'
        + (p.note ? '<tr><td>说明</td><td style="text-align:left;font-family:inherit">' + p.note + '</td></tr>' : '')
        + '</tbody></table>'
        + '<div class="lgt" style="margin-top:12px">当前值</div>' + inp;
      q('mask').classList.add('on'); q('modal').classList.add('on');
    }
    function closeCfg() { q('mask').classList.remove('on'); q('modal').classList.remove('on'); MK = null; }

    /* ── 事件 ─────────────────────────────────────────────── */
    q('wtab').addEventListener('click', function (e) {
      var t = e.target.closest('.t');
      if (t) { ST.tab = t.getAttribute('data-t'); paint(); return; }
      if (e.target.id === 'icRun') { fullRun(); return; }
      if (e.target.id === 'icCsv') { if (S.csv && CUR) S.csv(ctx()); return; }
    });
    q('body').addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('#bStep')) { if (stepOnce()) paint(); return; }
      if (t.closest('#bAll'))  { runAll(); return; }
      if (t.closest('#bRst'))  { resetRun(); paint(); return; }
      if (t.closest('#gRun'))  { fullRun(); return; }
      if (t.closest('#gGo'))   { ST.tab = 't3'; paint(); return; }
      var si = t.closest('.slist .si');
      if (si) { ST.sel = +si.getAttribute('data-s'); paint(); return; }
      var gi = t.closest('.gtree .gi');
      if (gi) {
        if (gi.hasAttribute('data-g')) ST.grp = gi.getAttribute('data-g');
        if (gi.hasAttribute('data-pg')) ST.pg = gi.getAttribute('data-pg');
        paint(); return;
      }
      var tb = t.closest('.tabs .tab');
      if (tb) {
        ST.vw = tb.getAttribute('data-v');
        [].forEach.call(document.querySelectorAll('.tabs .tab'), function (x) {
          x.classList.toggle('on', x.getAttribute('data-v') === ST.vw); });
        [].forEach.call(document.querySelectorAll('.vw'), function (x) {
          x.classList.toggle('on', x.id === ST.vw); });
        if (S.afterViews) S.afterViews(ctx(), ST.vw);
        return;
      }
      if (t.hasAttribute('data-act')) {
        var id = +t.getAttribute('data-id'), act = t.getAttribute('data-act');
        loadCase(id);
        if (act === 'param') { ST.tab = 't2'; ST.pg = PG[0]; solve(); paint(); }
        else if (act === 'run') fullRun();
        else { solve(); setState('已载入算例 #' + id, 'wn'); paint(); }
        return;
      }
      if (t.hasAttribute('data-cfg')) { openCfg(t.getAttribute('data-cfg')); return; }
      if (t.hasAttribute('data-rst')) {
        var k = t.getAttribute('data-rst');
        var p = paramOf(k); if (p) VAL[k] = p.def;
        solve(); setState('参数已恢复默认，结果已重算', 'wn'); paint(); return;
      }
      if (t.id === 'pReset') { loadCase(ST.caseId); solve(); setState('全部参数已恢复算例初值', 'wn'); paint(); return; }
      if (t.id === 'pRun') { fullRun(); return; }
      if (t.id === 'btnNewCase') { setState('新建算例：请在参数配置页调整后另存', 'wn'); return; }
    });
    q('body').addEventListener('input', function (e) {
      var t = e.target, k = t.getAttribute && t.getAttribute('data-k');
      if (!k) return;
      VAL[k] = (t.type === 'number') ? parseFloat(t.value) : t.value;
      var p = paramOf(k);
      if (p) t.classList.toggle('dirty', isChg(p));
      solve();
      if (ST.tab === 't4' && ST.run >= STEPS.length) { renderViews(); renderRead(); }
      setState('参数已修改，结果已即时重算', 'wn');
      if (S.status) q('stExtra').innerHTML = S.status(ctx());
    });
    q('body').addEventListener('change', function (e) {
      var t = e.target;
      if (t.tagName === 'SELECT' && t.getAttribute('data-k')) {
        t.dispatchEvent(new Event('input', { bubbles:true }));
      }
    });
    q('mClose').addEventListener('click', closeCfg);
    q('mCancel').addEventListener('click', closeCfg);
    q('mask').addEventListener('click', closeCfg);
    q('mOk').addEventListener('click', function () {
      if (MK) {
        var v = q('mVal').value, p = paramOf(MK);
        VAL[MK] = (p && p.t === 'num') ? parseFloat(v) : v;
        solve(); setState('参数已修改，结果已重算', 'wn');
      }
      closeCfg(); paint();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeCfg(); });
    window.addEventListener('vpp:themechange', function () {
      if (ST.tab === 't4' && ST.run >= STEPS.length) paint();
    });
    window.addEventListener('resize', function () { if (S.onResize) S.onResize(); });

    /* ── 启动 ─────────────────────────────────────────────── */
    loadCase(CASES[0].id);
    ST.tab = 't1';
    resetRun();
    paint();

    return { get ctx() { return ctx(); }, paint:paint, run:fullRun };
  }

  return { mount:mount, CL:CL, iotb:iotb, chktb:chktb, blk:blk, doc:doc,
           why:why, note:note, sec:sec, f:f, pct:pct, pad:pad };
})();
