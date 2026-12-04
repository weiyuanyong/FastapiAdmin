/* 解算工作台外壳 —— 形态取自 _style/lab-a.html（方案 A · 仿真工具台），
   内部构件取自 _style/lab-b.html（方案 B · 工程计算终端）：
     A 给骨架：设置条件 → 计算过程 → 计算结果，四段以二级页签串联；
               左树 + 筛选栏 + 密集表格 + 操作列 + 分页 + 模态配置。
     B 给内脏：顶部工具条、主视图页签、右栏读数、底部状态条（求解器/迭代/残差/耗时）。
   需要逐级下钻时再借方案 D 的对象浏览器（由页面自己在 views 里给）。

   这不是"一个模板套所有页"：外壳只管台账与四段的流转，
   参数表、步骤、求解过程、图表、读数、方法全部由各页按自己的算法给出。

   算例台账走后端 /api/lab/*（独立 SQLite），新建/复制/删除/分组/归档都是真的落库。
   「是否发布」一列已去掉：这是内网自用的解算台账，没有对外发布这回事，
   那一列既无处可发也无人会点，留着只是让人多问一句。后端字段与接口保留不动。 */
window.LABTOOL = (function () {

  /* ── 基础工具 ─────────────────────────────────────────────── */
  function q(i) { return document.getElementById(i); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function f(n, d) {
    d = (d === undefined ? 2 : d);
    return Number(n).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function num(v) { var x = parseFloat(v); return isFinite(x) ? x : 0; }

  /* ── 排版辅助：六个解算页的「方法 / 校验 / 计算过程」视图都在用。
     lab-shell.js（旧的四段教学式外壳）已无页面引用，其同名实现是历史遗留。 ── */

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

  function now() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  /* 台账接口：一律走 VPP.api（它负责 /vpp_yc 前缀与 Authorization 头）。
     写操作失败要看得见——静默失败会让人以为存上了，其实没有。 */
  function api(path, body) { return VPP.api(path, body); }
  function toast(msg, kind) {
    try { if (VPP.toast) { VPP.toast(msg, kind || 'ok'); return; } } catch (e) {}
    var el = q('ltMsg'); if (!el) return;
    el.textContent = msg; el.className = 'tg ' + (kind === 'bad' ? 'r' : (kind === 'warn' ? 'a' : 'g'));
    clearTimeout(el._t); el._t = setTimeout(function () { el.textContent = ''; el.className = ''; }, 2600);
  }
  function fail(e) { toast(String((e && e.message) || e || '操作失败'), 'bad'); }

  /* 台账标识加站点后缀：vpp_yc（冻结站）与 vpp_yc2 原先共用同一批方案记录，
     这边一改预置参数，冻结站的方案库就跟着变。现两站分开：本站的记录挂在
     「算法标识@yc2」下（首次分开时已把原有记录原样复制过来），冻结站仍读原标识。 */
  var LEDGER_SUFFIX = '@yc2';
  function mount(S) {
    if (S.algo && S.algo.indexOf('@') < 0) S.algo = S.algo + LEDGER_SUFFIX;
    var ST = {
      tab: 't2',          // 默认「设置条件」，不是方案库
      grp: '全部', page: 1, size: 10,
      fq: '', fscene: '',
      caseId: null, caseRow: null,
      pgrp: (S.PARAMS[0] || {}).g || '',
      VAL: {}, dirty: false,
      running: false, abort: false, run: 0,
      RES: null, dim: (S.dims && S.dims[0] ? S.dims[0].k : ''),
      cal: (S.calibers && S.calibers[0] ? S.calibers[0] : ''),
      vw: (S.views && S.views[0] ? S.views[0].id : ''),
      /* 参数页哪几个可折叠层是展开的（各自独立，不互斥）。
         第二层默认也展开：这一页的正事就是填参数，把二十几项收在一条
         「基础参数 24 项 ▸」的细条里，人打开页面看不到任何一个可填的数，
         只会觉得"这程序到底在哪儿输入"。第三层是算法口径开关，才默认收起。 */
      open: { 2: true },
      scene: '',         // 当前套用的预置场景
      log: [], ms: 0, iters: 0, resid: null,
      groups: { total: 0, groups: [] }, list: { rows: [], total: 0, pages: 1 },
      ran: {}            // 方案 id → 是否已算过（取自归档记录）
    };
    S.PARAMS.forEach(function (p) {
      ST.VAL[p.k] = p.def;
      // 允许区间已经写在 rng 里（如「0 — 400」），没单独给 min/max 就从中解析，
      // 免得每页再抄一遍；解析不出来就不校验，不瞎猜。
      if (p.t !== 'sel' && p.min === undefined && p.rng) {
        var m = String(p.rng).match(/(-?[0-9.]+)\s*[\u2014\u007e\u002d]\s*(-?[0-9.]+)/);
        if (m) { p.min = parseFloat(m[1]); p.max = parseFloat(m[2]); }
      }
    });
    var PG = [];   // 参数组顺序
    S.PARAMS.forEach(function (p) { if (PG.indexOf(p.g) < 0) PG.push(p.g); });

    function paramOf(k) {
      for (var i = 0; i < S.PARAMS.length; i++) if (S.PARAMS[i].k === k) return S.PARAMS[i];
      return null;
    }
    function optVal(o) { return (o instanceof Array) ? o[0] : o; }
    function optLab(o) { return (o instanceof Array) ? o[1] : o; }
    function isChg(p) { return String(ST.VAL[p.k]) !== String(p.def); }
    function opt() {   // 交给算法的入参
      return S.buildOpt ? S.buildOpt(ST.VAL) : JSON.parse(JSON.stringify(ST.VAL));
    }
    function ctx() {
      // CUR 与 RES 同一个对象：各页原有的视图函数都按 c.CUR 写的，这里给个别名，
      // 迁页时视图代码可以原样搬过来不改。
      return { S: S, ST: ST, VAL: ST.VAL, OPT: opt(), RES: ST.RES, CUR: ST.RES,
               caseRow: ST.caseRow,
               // 排版辅助也挂在 ctx 上：各页视图里写的是 c.f / c.pct / c.pad，
               // 与 lab-shell 的 ctx 保持同一组键，迁页时视图代码零改动。
               f: f, esc: esc, pct: pct, pad: pad, CL: CL, iotb: iotb, chktb: chktb,
               blk: blk, doc: doc, why: why, note: note, sec: sec };
    }

    /* ── 页面骨架（方案 A）─────────────────────────────────── */
    document.getElementById('root').innerHTML =
      EXT.pageHead(S.title, S.sub)
      + '<div class="wtab" id="wtab">'
      /* 页签顺序即做事顺序，默认落在「设置条件」——
         人打开一个计算工具想的是"我要算一次"，第一屏得是工作台。
         「方案库」是攒下来的东西，放最后，是抽屉不是门厅。
         原来默认落在方案库那张表上，一打开就是八条别人存的记录，
         人会以为"这是别人的东西，不是让我开始的入口"。 */
      /* 前三个带序号：它们是一条走下去的流水线，顺序有意义。
         后两个不带：方法与依据是随时可查的参考，方案库是存档，
         都不在"算一次"这条路上。不加序号，五个页签看起来是平的，
         人看不出哪个先哪个后。 */
      +   '<div class="t on" data-t="t2"><i>1</i>设置条件</div>'
      +   '<div class="t" data-t="t3"><i>2</i>计算过程</div>'
      +   '<div class="t" data-t="t4"><i>3</i>计算结果</div>'
      +   '<div class="t" data-t="t5">方法与依据</div>'
      +   '<div class="t" data-t="t1">方案库</div>'
      +   '<div class="sp"></div><span id="ltMsg" style="margin-right:10px;font-size:11px"></span>'
      +   '<div class="ic" id="icRefresh" title="刷新方案库">↺</div>'
      +   '<div class="ic" id="icDense" title="紧凑视图">▦</div></div>'
      + '<div id="pane"></div>'
      + '<div class="lstat" id="lstat"></div>'
      + '<div class="dfoot">浙江省域虚拟电厂仿真推演平台 · 计算工作台</div>'
      + '<div class="mask" id="mask"></div>'
      + '<div class="modal" id="modal"><div class="mh"><span id="mTit">设置条件</span>'
      +   '<span class="x"><span id="mMax" title="最大化">▢</span><span id="mClose">✕</span></span></div>'
      + '<div class="mb" id="mBody"></div>'
      + '<div class="mf"><button class="dbtn" id="mCancel">取消</button>'
      +   '<button class="dbtn p" id="mOk">确定</button></div></div>';

    /* ══ 页签一 · 测算配置 ═══════════════════════════════════
       方案 A 原图：左分组树，右筛选栏 + 密集表格 + 分页。
       全部落库，不是摆设：新建/复制/删除/分组管理都打后端。 */
    function t1() {
      var G = ST.groups, rows = ST.list.rows;
      // 分组本来是左边一棵树，占掉整条左栏去装四五个组名。
      // 它本质就是一个筛选条件，和「配置名称」同类，所以收进筛选栏做一个下拉。
      /* 方案库也要说一句它是什么。进来光一张表，人不知道这是谁存的、拿来干什么。 */
      var h = '<div>'
        + '<div class="how" style="margin-bottom:12px">'
        + '<b>这是什么</b><span class="s" style="color:var(--ink-2)">'
        + '存下来的参数方案，点「打开」把它的参数载入「设置条件」，改完就能算。'
        + '带「预置」标的是平台自带的示例，可以照着改，也可以另存为自己的方案。</span></div>'

        + '<div class="filt"><div class="fr">'
        + '<div class="fi"><label>分组</label><select id="fgrp">'
        + '<option value="全部"' + (ST.grp === '全部' ? ' selected' : '') + '>全部（'
        + (G.total || 0) + '）</option>'
        + (G.groups || []).map(function (g) {
            var o = '<option value="' + esc(g.name) + '"' + (ST.grp === g.name ? ' selected' : '') + '>'
                  + esc(g.name) + '（' + g.count + '）</option>';
            (g.sub || []).forEach(function (x) {
              o += '<option value="' + esc(x.name) + '"' + (ST.grp === x.name ? ' selected' : '') + '>'
                 + '　└ ' + esc(x.name) + '（' + x.count + '）</option>';
            });
            return o;
          }).join('')
        + '</select></div>'
        + '<div class="fi"><label>方案名称</label><input id="fq" value="' + esc(ST.fq) + '" placeholder="请输入方案名称"></div>'
        // 不是每个算法都有天然的「场景」维度；没有就整格不显示，不摆点了没反应的下拉
        + ((S.scenes || []).length
            ? '<div class="fi"><label>' + esc(S.sceneLabel || '场景') + '</label>'
              + '<select id="fscene"><option value="">请选择' + esc(S.sceneLabel || '场景') + '</option>'
              + S.scenes.map(function (x) {
                  return '<option' + (ST.fscene === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('')
              + '</select></div>'
            : '')
        + '</div><div class="fb">'
        + '<button class="dbtn" id="bSearch">⌕ 搜索</button>'
        + '<button class="dbtn" id="bReset">↺ 重置</button>'
        + '<button class="dbtn p" id="bNew">＋ 新建方案</button>'
        /* 分组管理不是常用动作，降为次要按钮，不和「新建方案」抢主位 */
        + '<button class="dbtn" id="bGrp">分组管理</button>'
        + '<button class="dbtn g" id="bExport">⭳ 导出方案清单</button></div></div>'

        + '<div class="lp"><div class="lb">'
        + '<table class="dt"><thead><tr><th style="width:52px">序号</th><th>方案名称</th>'
        + '<th style="width:100px">分组</th>'
        /* 这一列原本叫「方案数」，各页 planCount() 返回的却不是同一种量（因子数 /
           资源类型数 / 馈线数…）。先按各页自报表头改成名实一致，但「分月数 12」
           「因子数 4」这类数对使用者仍然没有意义——它既不影响解算，也不指导操作，
           占着一列反而让人停下来猜。整列去掉；countLabel 机制保留，页面确有需要再声明。 */
        + (S.countLabel ? '<th style="width:88px">' + esc(S.countLabel) + '</th>' : '')
        + '<th style="width:150px">创建时间</th>'
        + '<th style="width:112px">归档结果</th><th style="width:150px">操作</th></tr></thead><tbody>';
      if (!rows.length) {
        h += '<tr><td colspan="' + (S.countLabel ? 7 : 6) + '" style="padding:26px;color:var(--ink-3)">方案库里还没有方案。'
          + '点「＋ 新建方案」按当前参数存一条。</td></tr>';
      }
      rows.forEach(function (c, ri) {
        h += '<tr' + (c.id === ST.caseId ? ' class="sel"' : '') + ' data-id="' + c.id + '">'
          + '<td class="n">' + ((ST.page - 1) * ST.size + ri + 1) + '</td>'
          /* 预置的要标出来：人没建过却有八条记录，不说清是谁放的，
             他就不知道能不能动、删了会怎样。 */
          + '<td class="l">' + esc(c.name)
          + (c.seeded ? ' <span class="tg b">预置</span>' : '')
          + (c.note ? ' <span class="tg n">' + esc(c.note) + '</span>' : '') + '</td>'
          + '<td>' + (c.grp ? '<span class="tg b">' + esc(c.grp) + '</span>' : '<span class="tg n">未分组</span>') + '</td>'
          + (S.countLabel ? '<td class="n">' + c.n_plan + '</td>' : '')
          + '<td class="n">' + esc(c.created) + '</td>'
          /* 这一列原来叫「计算状态」、写「已计算／未计算」，但它取的是**归档记录**：
             刚刚算完一遍、没点归档的方案，这里照样写着"未计算"——和人刚做过的事
             正好相反。按它真正的含义改名：归档结果，有几次就写几次。 */
          + '<td class="n">' + (ST.ran[c.id]
              ? '<span class="tg g">已归档 ' + ST.ran[c.id] + ' 次</span>'
              : '<span class="tg n">\u2014</span>') + '</td>'
          /* 操作列只留一个主动作。原先「参数／计算」两项其实是跳页签，
             和上面的页签是两套入口，人会问"点这个和点页签是一回事吗"；
             复制与删除是偶尔才用的，收进「⋯」里，不和主动作抢眼。 */
          + '<td class="op"><a class="pri" data-act="param" data-id="' + c.id + '">打开</a>'
          + '<a data-act="more" data-id="' + c.id + '">⋯</a></td></tr>';
      });
      var L = ST.list;
      h += '</tbody></table>'
        + '<div class="dpg"><span>共 ' + (L.total || 0) + ' 条</span>'
        + '<select id="pgSize">' + [10, 20, 50].map(function (n) {
            return '<option value="' + n + '"' + (ST.size === n ? ' selected' : '') + '>' + n + '条/页</option>';
          }).join('') + '</select>'
        + '<span class="dpb" data-pg="prev">‹</span>';
      for (var i = 1; i <= (L.pages || 1); i++) {
        if (L.pages > 7 && i > 3 && i < L.pages - 2 && Math.abs(i - ST.page) > 1) {
          if (i === 4) h += '<span style="color:var(--ink-3)">…</span>';
          continue;
        }
        h += '<span class="dpb' + (i === ST.page ? ' on' : '') + '" data-pg="' + i + '">' + i + '</span>';
      }
      h += '<span class="dpb" data-pg="next">›</span>'
        + '<span>前往</span><input id="pgGo" value="' + ST.page + '"><span>页</span></div>'
        + '</div></div></div>';
      return h;
    }

    function loadList() {
      var qs = '?algo=' + encodeURIComponent(S.algo)
        + '&group=' + encodeURIComponent(ST.grp === '全部' ? '' : ST.grp)
        + '&q=' + encodeURIComponent(ST.fq) + '&scene=' + encodeURIComponent(ST.fscene)
        + '&page=' + ST.page + '&size=' + ST.size;
      return Promise.all([
        api('/api/lab/groups?algo=' + encodeURIComponent(S.algo)),
        api('/api/lab/cases' + qs),
        // 每个方案归档过几次——取归档记录按 case_id 计数。取不到不影响列表。
        api('/api/lab/runs?algo=' + encodeURIComponent(S.algo) + '&limit=400')
          .catch(function () { return { rows: [] }; })
      ]).then(function (r) {
          ST.groups = r[0]; ST.list = r[1];
          var m = {};
          ((r[2] && r[2].rows) || []).forEach(function (x) {
            if (x.case_id) m[x.case_id] = (m[x.case_id] || 0) + 1; });
          ST.ran = m;
          if (ST.page > ST.list.pages) { ST.page = ST.list.pages; }
        });
    }

    /* 行内「⋯」：复制与删除收在这里。它们是偶尔才用的动作，
       摆在主动作旁边会和「打开」抢注意力，也容易误点删除。 */
    function openRowMenu(anchor, id) {
      var old = document.getElementById('rowMenu');
      if (old) old.remove();
      var row = null;
      ST.list.rows.forEach(function (x) { if (x.id === id) row = x; });
      var m = document.createElement('div');
      m.id = 'rowMenu';
      m.innerHTML = '<a data-m="copy">复制为新方案</a>'
        + '<a data-m="run">直接计算</a>'
        + '<a class="d" data-m="del">删除</a>';
      var r = anchor.getBoundingClientRect();
      m.style.cssText = 'position:fixed;z-index:60;min-width:132px;padding:4px 0;'
        + 'background:var(--panel-2);border:1px solid var(--line);border-radius:var(--lr);'
        + 'box-shadow:0 10px 28px -12px rgba(0,0,0,.6);'
        + 'left:' + Math.round(r.right - 132) + 'px;top:' + Math.round(r.bottom + 4) + 'px';
      document.body.appendChild(m);
      function close() { m.remove(); document.removeEventListener('click', away, true); }
      function away(e) { if (!m.contains(e.target)) close(); }
      setTimeout(function () { document.addEventListener('click', away, true); }, 0);
      [].forEach.call(m.querySelectorAll('[data-m]'), function (e) {
        e.style.cssText = 'display:block;padding:7px 13px;font-size:12.5px;cursor:pointer;'
          + 'color:' + (e.className === 'd' ? 'var(--rose)' : 'var(--ink-2)');
        e.onmouseenter = function () { e.style.background = 'rgba(56,189,248,.08)'; };
        e.onmouseleave = function () { e.style.background = 'transparent'; };
        e.onclick = function () {
          var act = e.getAttribute('data-m'); close();
          if (act === 'copy') {
            api('/api/lab/case/copy', { id: id }).then(function (x) {
              toast('已复制为「' + x.name + '」'); return refresh();
            }).catch(fail);
          } else if (act === 'run') {
            pickCase(id).then(function () { go('t3'); doRun(); });
          } else if (act === 'del') {
            confirmBox('删除方案', '确定删除方案「' + esc(row ? row.name : id) + '」？删除后不可恢复。',
              function () {
                api('/api/lab/case/delete', { id: id }).then(function () {
                  if (ST.caseId === id) { ST.caseId = null; ST.caseRow = null; }
                  toast('已删除'); return refresh();
                }).catch(fail);
              });
          }
        };
      });
    }

    function bindT1() {
      var fg = q('fgrp');
      if (fg) fg.onchange = function () { ST.grp = fg.value; ST.page = 1; refresh(); };
      q('bSearch').onclick = function () {
        ST.fq = q('fq').value.trim();
        ST.fscene = q('fscene') ? q('fscene').value : '';

        ST.page = 1; refresh();
      };
      q('bReset').onclick = function () {
        ST.fq = ST.fscene = ''; ST.grp = '全部'; ST.page = 1; refresh();
      };
      q('bNew').onclick = function () { openNewCase(); };
      q('bGrp').onclick = function () { openGroupMgr(); };
      q('bExport').onclick = function () { exportLedger(); };
      q('pgSize').onchange = function () { ST.size = +q('pgSize').value; ST.page = 1; refresh(); };
      q('pgGo').onchange = function () {
        var v = parseInt(q('pgGo').value, 10);
        if (v >= 1 && v <= ST.list.pages) { ST.page = v; refresh(); }
      };
      [].forEach.call(q('pane').querySelectorAll('.dpb'), function (e) {
        e.onclick = function () {
          var v = e.getAttribute('data-pg');
          if (v === 'prev') ST.page = Math.max(1, ST.page - 1);
          else if (v === 'next') ST.page = Math.min(ST.list.pages, ST.page + 1);
          else ST.page = +v;
          refresh();
        };
      });
      [].forEach.call(q('pane').querySelectorAll('[data-act]'), function (a) {
        a.onclick = function (ev) {
          ev.stopPropagation();
          var act = a.getAttribute('data-act'), id = +a.getAttribute('data-id');
          if (act === 'param') { pickCase(id).then(function () { go('t2'); }); }
          else if (act === 'more') { openRowMenu(a, id); }
          else if (act === 'run') { pickCase(id).then(function () { go('t3'); }); }
          else if (act === 'copy') {
            api('/api/lab/case/copy', { id: id }).then(function (r) {
              toast('已复制为「' + r.name + '」'); return refresh();
            }).catch(fail);
          } else if (act === 'del') {
            var row = null;
            ST.list.rows.forEach(function (x) { if (x.id === id) row = x; });
            confirmBox('删除方案', '确定删除方案「' + esc(row ? row.name : id) + '」？删除后不可恢复。',
              function () {
                api('/api/lab/case/delete', { id: id }).then(function () {
                  if (ST.caseId === id) { ST.caseId = null; ST.caseRow = null; }
                  toast('已删除'); return refresh();
                }).catch(fail);
              });
          }
        };
      });
      [].forEach.call(q('pane').querySelectorAll('.dt tbody tr[data-id]'), function (tr) {
        tr.onclick = function () { pickCase(+tr.getAttribute('data-id')); };
      });
    }

    function pickCase(id) {
      return api('/api/lab/case?id=' + id).then(function (c) {
        ST.caseId = c.id; ST.caseRow = c;
        S.PARAMS.forEach(function (p) {
          ST.VAL[p.k] = (c.params && c.params[p.k] !== undefined) ? c.params[p.k] : p.def;
        });
        ST.dirty = false; ST.RES = null; ST.run = 0; ST.log = [];
        paint();
      }).catch(fail);
    }

    /* ══ 页签一 · 设置条件 ═══════════════════════════════════ */

    /* ══ 参数配置的「填写式」形态 ══════════════════════════════════
       默认形态是参数登记表：左边按组切换、右边只读表格、改一个值要点「配置」开弹窗。
       登记表把符号、允许区间、取值来源都摆出来，便于逐项核对，但不便于填——
       调一轮参数要切 4 次组、开十几次弹窗。
       故为需要「一次把场景填完」的页面另给一种形态：全部参数一屏直填，
       仍保留区间校验与取值来源（收进悬浮提示），底部直接接执行。
       由页面 config 的 paramForm 开启，不设此项的页面行为完全不变。      */
    function fmStyle() {
      if (document.getElementById('lab-form-css')) return;
      var st = document.createElement('style'); st.id = 'lab-form-css';
      st.textContent =
        '.fmwrap{padding:2px 2px 8px}'
        + '.fmsec{margin-bottom:14px;border:1px solid var(--line);border-radius:var(--lr);overflow:hidden}'
        + '.fmsh{display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--panel-2);'
        + 'border-bottom:1px solid var(--line);font-size:12.5px;font-weight:600;color:var(--ink)}'
        + '.fmsh .n{font-size:11px;font-weight:400;color:var(--ink-3)}'
        + '.fmsh{cursor:pointer;user-select:none}'
        + '.fmsh .ar{font-size:10px;color:var(--ink-3);width:12px;flex:none}'
        + '.fmsh .dd{margin-left:12px;font-size:11px;font-weight:400;color:var(--ink-3);'
        + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
        + '.fmsec.fold .fmsh{border-bottom:0}'
        /* 段内仍按各页原有的参数组给小标题，保留各模型自己的措辞 */
        + '.fmgh{grid-column:1/-1;padding:9px 12px 4px;font-size:11.5px;color:var(--ink-2);'
        + 'background:var(--panel-2);border-bottom:1px solid var(--line)}'
        /* 原来是 grid 固定三列：一组里凑不满三个就空两格，很难看。
           改 flex 换行 —— 落单的那个会自动把剩余宽度吃掉，任何项数都排得满。 */
        /* 参数表是一张网格，不是一条条拉伸的 flex 行。
           用 auto-fill 等宽列：列数随容器宽度自适应，每列宽度一致，
           最后一行不满时字段保持列宽、不被抻长——一个横跨整屏的滑块
           既难看又不好拖。 */
        + '.fmgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(292px,1fr));'
        + 'align-items:start;background:var(--panel)}'
        /* 不设 max-width：字段按可用宽度均分铺满。原先卡在 430px，
           一行放不满时右边就空一大截（第一层常常只有两三项）。
           控件自己有 max-width 兜底，字段变宽不会把下拉/滑块拉得离谱。 */
        + '.fmf{padding:10px 12px;display:flex;flex-direction:column;gap:7px;min-width:0;'
        + 'border-right:1px solid var(--line);border-bottom:1px solid var(--line)}'
        + '.fmf.w3{grid-column:1/-1}.fmf.wn{min-width:0}'
        /* 地图单独给一档宽度：整行铺开会把浙江拉成又扁又宽的一条。
           按实际轮廓给一个接近方形的框，图才是正的。 */
        + '.fmf.wmap{flex:0 1 400px;max-width:430px;min-width:330px;border-bottom:0}'
        /* 地图那一组：地图占左，同组其余字段在右侧竖排把高度吃满，
           否则地图 296px 高、旁边字段才 90px，右边空出一大块。 */
        + '.fmrow{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:stretch}'
        + '.fmrow>.fmf.wmap{display:flex;flex-direction:column}'
        + '.fmcol{flex:1 1 380px;display:flex;flex-direction:column;min-width:300px;justify-content:center}'
        /* 地图右侧的字段排两列：一行排开只占顶部 90px，地图却有近 200px，
           下面就空一大块。两列之后纵向也填上了。 */
        + '.fmcol .fmf{min-width:0}'
        + '.fmcol .fmgrid>.fmf:last-child{border-right:0}'
        /* 地图右侧的栏比整页窄，列宽放大到两列：
           三个字段排 2+1 两行，高度正好和地图齐，地图下方不再空一截。 */
        + '.fmcol .fmgrid{background:transparent;grid-template-columns:repeat(auto-fill,minmax(300px,1fr))}'
        + '.fmcol .fmgh{background:transparent;padding-left:12px}'
        + '.fmcol>*:last-child .fmf:last-child,.fmcol .fmf:last-child{border-bottom:0}'
        + '.fml{display:flex;align-items:baseline;gap:6px;font-size:12.5px;color:var(--ink)}'
        + '.fml .sym{font-family:Times New Roman,serif;font-style:italic;font-size:12px;color:var(--ink-2)}'
        + '.fml .u{font-size:11px;color:var(--ink-3)}'
        + '.fml .i{margin-left:auto;font-size:11px;color:var(--ink-3);cursor:help;border:1px solid var(--line);'
        + 'border-radius:50%;width:15px;height:15px;line-height:13px;text-align:center;flex:none}'
        + '.fmc{display:flex;align-items:center;gap:8px;flex-wrap:wrap;row-gap:4px}'
        + '.fmc select,.fmc input[type=number]{height:30px;border:1px solid var(--line);'
        + 'background:var(--panel-2);border-radius:var(--lr);color:var(--ink);padding:0 8px;font-family:var(--lmono);font-size:12.5px}'
        + '.fmc select{flex:1;min-width:0;max-width:380px}.fmc input[type=number]{width:94px;flex:none;text-align:right}'
        /* 单位紧跟数字（读作「85 万kW」），允许区间靠右——原先各占一整行，
           一个字段三行高，24 项就是一面墙。 */
        + '.fmc .uu{font-size:11px;color:var(--ink-3);flex:none}'
        + '.fmc .rg{margin-left:4px;font-size:10.5px;color:var(--ink-3);white-space:nowrap;flex:none}'
        + '.fmc input:focus,.fmc select:focus{outline:none;border-color:var(--cyan)}'
        /* 滑动条：拖粗调，右侧数字框精调，两者双向同步 */
        + '.fmc input[type=range]{flex:1;min-width:60px;max-width:300px;height:4px;-webkit-appearance:none;appearance:none;'
        + 'background:var(--line);border-radius:2px;cursor:pointer}'
        + '.fmc input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;'
        + 'border-radius:50%;background:var(--cyan);cursor:pointer;border:2px solid var(--panel)}'
        + '.fmc input[type=range]::-moz-range-thumb{width:14px;height:14px;border-radius:50%;'
        + 'background:var(--cyan);cursor:pointer;border:2px solid var(--panel)}'
        /* 分段按钮：选项少时比下拉直观，所有选项一眼全见 */
        + '.fmseg{display:flex;flex-wrap:wrap;gap:0;flex:1;max-width:420px;border:1px solid var(--line);border-radius:var(--lr);overflow:hidden}'
        + '.fmseg b{flex:1;text-align:center;padding:6px 9px;font-size:12px;font-weight:400;cursor:pointer;'
        + 'color:var(--ink-2);background:var(--panel-2);border-right:1px solid var(--line);white-space:nowrap}'
        + '.fmseg b:last-child{border-right:0}'
        + '.fmseg b.on{background:var(--cyan);color:#04121f;font-weight:600}'
        /* 勾选组：同一组里全是「纳入/不纳入」这类开关时并成一行，不再各占一格 */
        + '.fmchk{display:flex;flex-wrap:wrap;gap:14px 22px}'
        + '.fmsw{display:flex;align-items:center;gap:7px;cursor:pointer;user-select:none;font-size:12.5px;color:var(--ink)}'
        + '.fmsw input{width:15px;height:15px;accent-color:var(--cyan);cursor:pointer}'
        + '.fmsw.on{color:var(--cyan)}'
        /* 地图选区：点地市即选，右上角一个「全省」 */
        /* 不写死高度：地图填满所在行的高度，行高由同行字段决定。
           原先固定 296px，而旁边字段只有一行 ~90px，行高被地图单方面撑起来，
           右侧就空出一大块。min-height 保证只有地图时也不会塌掉。 */
        + '.fmmap{position:relative;flex:1;width:100%;min-height:178px;border:1px solid var(--line);'
        + 'border-radius:var(--lr);background:var(--panel-2);overflow:hidden}'
        + '.fmmap .cv{position:absolute;inset:0}'
        + '.fmmap .all{position:absolute;right:8px;top:8px;z-index:3;padding:4px 12px;font-size:12px;'
        + 'border:1px solid var(--line);border-radius:999px;background:var(--panel);color:var(--ink-2);cursor:pointer}'
        + '.fmmap .all.on{background:var(--cyan);color:#04121f;border-color:var(--cyan);font-weight:600}'
        + '.fmmap .cur{position:absolute;left:10px;top:8px;z-index:3;font-size:12.5px;color:var(--ink)}'
        + '.fmr{font-size:10.5px;color:var(--ink-3)}'
        + '.fmaside{padding:12px 16px;font-size:12.5px;color:var(--ink-2);line-height:1.75}'
        + '.fmaside h5{margin:0 0 6px;font-size:13px;color:var(--ink);font-weight:600}'
        + '.fmaside .kv{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:6px 18px;margin:8px 0}'
        + '.fmaside .kv div{display:flex;justify-content:space-between;gap:10px;border-bottom:1px dashed var(--line);padding:3px 0}'
        + '.fmaside .kv b{font-family:var(--lmono);color:var(--ink);font-weight:500}'
        + '.fmaside .nt{font-size:11.5px;color:var(--ink-3)}'
        /* ── 同类对象的参数排成表 ──────────────────────────────
           「中央空调 接入容量 / 储能 接入容量 / 充电桩 接入容量…」这种，
           本来就是一张「资源 × 属性」的表，拍平成一个个独立字段之后，
           同一类资源的几项会被网格冲散到不同行，核对一个资源要满屏找。
           行＝对象、列＝属性，一眼横向比，也一眼纵向比。 */
        + '.pmxw{padding:10px 12px;border-bottom:1px solid var(--line)}'
        + '.pmx{width:100%;border-collapse:collapse;font-size:12.5px}'
        + '.pmx th{font-weight:600;color:var(--ink-2);text-align:center;padding:5px 10px 7px;'
        + 'font-size:12px;border-bottom:1px solid var(--line);white-space:nowrap}'
        /* 首列定宽：不定宽的话，表格均分剩余宽度会把行名那一列撑到三百多像素，
           「补偿单价 元/kWh」后面跟着一大片空，数字列反而挤在右边 */
        + '.pmx th.rn,.pmx td.rn{text-align:left;width:182px}'
        + '.pmx i{font-style:normal;font-weight:400;color:var(--ink-3);font-size:11px;margin-left:5px}'
        + '.pmx .i{display:inline-block;margin-left:6px;font-size:10px;color:var(--ink-3);cursor:help;'
        + 'border:1px solid var(--line);border-radius:50%;width:14px;height:14px;line-height:12px;'
        + 'text-align:center;vertical-align:1px}'
        + '.pmx td{padding:3px 10px;text-align:center;border-bottom:1px solid var(--line)}'
        + '.pmx tr:last-child td{border-bottom:0}'
        + '.pmx td.rn{text-align:left;color:var(--ink);white-space:nowrap;padding-right:18px}'
        + '.pmx td .na{color:var(--ink-3)}'
        + '.pmx input[type=number]{width:100%;max-width:150px;height:27px;text-align:right;border:1px solid var(--line);'
        + 'background:var(--panel-2);border-radius:var(--lr);color:var(--ink);padding:0 8px;'
        + 'font-family:var(--lmono);font-size:12.5px}'
        + '.pmx input:focus{outline:none;border-color:var(--cyan)}'
        + '.pmxr{margin-top:7px;font-size:10.5px;color:var(--ink-3);line-height:1.7}'
        + '.pmxr b{color:var(--ink-2);font-weight:400}'
        + '.fmr b{color:var(--rose);font-weight:400}'
        + '.fmbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 0 2px}'
        + '.fmbar .sp{margin-left:auto}'
        /* 场景条 —— 参数页的第一行。
           人打开一个解算页，先想的是「我要算哪种情况」，不是「τ 该填几」。 */
        + '.scn{border:1px solid var(--line);border-radius:var(--lr);overflow:hidden;margin-bottom:14px}'
        + '.scr{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:11px 13px;background:var(--panel-2)}'
        + '.scr>label{font-size:12.5px;color:var(--ink);font-weight:600;flex:none}'
        + '.scr select{flex:1 1 280px;min-width:210px;max-width:440px;height:32px;padding:0 9px;font-size:12.5px;'
        + 'border:1px solid var(--line);border-radius:var(--lr);background:var(--panel);color:var(--ink);font-family:inherit}'
        + '.scr select:focus{outline:none;border-color:var(--cyan)}'
        + '.scr .sp{margin-left:auto}'
        + '.scr .cs{font-size:11.5px;color:var(--ink-3)}'
        + '.scr .cs b{color:var(--ink-2);font-weight:400}'
        + '.scd{padding:11px 13px;font-size:12.5px;line-height:1.8;color:var(--ink-2);background:var(--panel)}'
        /* 选了场景到底改了哪几项，摆出来 —— 不让下拉框像个黑盒 */
        + '.sck{padding:0 13px 11px;background:var(--panel);display:flex;flex-wrap:wrap;gap:6px}'
        + '.sck i{font-style:normal;font-size:11.5px;padding:3px 9px;border-radius:999px;'
        + 'border:1px solid var(--line);color:var(--ink-3)}'
        + '.sck i b{color:var(--ink);font-weight:500;margin-left:5px;font-family:var(--lmono)}'
        /* 第一段「本次目标」常驻展开：它是每次都要自己定的东西，没有收起的道理 */
        + '.fmsec.pin .fmsh{cursor:default}'
        + '.fmsec.pin .fmsh .ar{display:none}'
        /* 怎么用：三步一行摆开，不用折叠也不占高度 */
        + '.how{display:flex;align-items:center;gap:6px 18px;flex-wrap:wrap;'
        + 'padding:10px 13px;margin-bottom:12px;border-radius:var(--lr);'
        + 'background:var(--panel-2);border:1px solid var(--line)}'
        + '.how>b{font-size:12px;color:var(--ink-3);font-weight:600;flex:none}'
        + '.how .s{display:flex;align-items:center;gap:7px;font-size:12.5px;color:var(--ink-2)}'
        + '.how .s i{flex:none;width:17px;height:17px;line-height:17px;text-align:center;'
        + 'border-radius:50%;background:var(--cyan);color:#04121f;font-size:11px;'
        + 'font-style:normal;font-weight:700}'
        + '.how .s b.k{color:var(--cyan);font-weight:600}';
      document.head.appendChild(st);
    }

    /* 控件按参数性质选，不一刀切：
         两值开关（纳入/不纳入、是/否）→ 勾选框，同组全是开关时并成一行；
         选项少且短（≤4 项）      → 分段按钮，所有选项一眼全见，省一次点开；
         有上下界的数值            → 滑动条粗调 + 数字框精调；
         地区（全省 + 11 地市）    → 浙江地图点选 + 全省按钮；
         其余                      → 下拉 / 数字框。
       页面可用 ui 字段显式指定，未指定时按下面的规则自动判断。          */
    function isSwitch(p) {
      if (p.t !== 'sel' || !p.opts || p.opts.length !== 2) return false;
      var v = p.opts.map(optVal).map(String).sort();
      return v[0] === '0' && v[1] === '1';
    }
    function uiOf(p) {
      if (p.ui) return p.ui;
      if (isSwitch(p)) return 'check';
      if (p.t === 'sel') {
        var n = (p.opts || []).length;
        var long = (p.opts || []).some(function (o) { return String(optLab(o)).length > 8; });
        return (n <= 2 || (n <= 4 && !long)) ? 'seg' : 'select';
      }
      /* 原先「有上下界的数值」一律给滑动条。实际这些量是装机、标定系数、
         国标限值这类要填准数的东西，滑块既拖不准，又让一屏二十几项长得一模一样
         ——全是一根一样的横条，扫一眼读不出任何区别。改为数字框直填，
         上下界仍然生效（校验与夹取），只是不再画成条。
         页面确有需要时仍可用 ui:'slider' 显式指定。 */
      return 'num';
    }

    function ctlOf(p) {
      var k = esc(p.k), u = uiOf(p);
      if (u === 'map') {
        var cur = String(ST.VAL[p.k]);
        return '<div class="fmmap" data-map="' + k + '">'
          + '<div class="cv" id="fmmapcv"></div>'
          + '<div class="cur">当前：<b>' + esc(cur) + '</b></div>'
          + '<div class="all' + (cur === '全省' ? ' on' : '') + '" data-all="' + k + '">全省</div></div>';
      }
      if (u === 'check') {
        return '<label class="fmsw' + (String(ST.VAL[p.k]) === '1' ? ' on' : '') + '">'
          + '<input type="checkbox" data-k="' + k + '" data-sw="1"'
          + (String(ST.VAL[p.k]) === '1' ? ' checked' : '') + '>' + esc(optLabOf(p, '1')) + '</label>';
      }
      if (u === 'seg') {
        return '<div class="fmseg">' + (p.opts || []).map(function (o) {
          return '<b class="' + (String(optVal(o)) === String(ST.VAL[p.k]) ? 'on' : '') + '"'
            + ' data-seg="' + k + '" data-v="' + esc(optVal(o)) + '">' + esc(optLab(o)) + '</b>';
        }).join('') + '</div>';
      }
      if (u === 'slider') {
        return '<input type="range" data-k="' + k + '" data-rg="1" min="' + p.min + '" max="' + p.max
          + '" step="' + (p.step || 1) + '" value="' + esc(ST.VAL[p.k]) + '">'
          + '<input type="number" data-k="' + k + '" step="' + (p.step || 1)
          + '" min="' + p.min + '" max="' + p.max + '" value="' + esc(ST.VAL[p.k]) + '">';
      }
      if (u === 'select') {
        return '<select data-k="' + k + '">' + (p.opts || []).map(function (o) {
          return '<option value="' + esc(optVal(o)) + '"'
            + (String(optVal(o)) === String(ST.VAL[p.k]) ? ' selected' : '') + '>'
            + esc(optLab(o)) + '</option>'; }).join('') + '</select>';
      }
      return '<input type="number" data-k="' + k + '" step="' + (p.step || 1) + '"'
        + (p.min !== undefined ? ' min="' + p.min + '"' : '')
        + (p.max !== undefined ? ' max="' + p.max + '"' : '')
        + ' value="' + esc(ST.VAL[p.k]) + '">';
    }

    function tipOf(p) {
      return [p.src ? '取值来源：' + String(p.src).replace(/<[^>]+>/g, '') : '',
              p.note ? String(p.note).replace(/<[^>]+>/g, '') : ''].filter(Boolean).join('\n');
    }

    function fieldOf(p) {
      var u = uiOf(p), tip = tipOf(p);
      var w = p.w ? (' w' + p.w) : (u === 'map' ? ' wmap' : (u === 'check' ? ' wn' : ''));
      if (u === 'map') {   // 地图自带「当前：×」与地市标注，底下不再重复一行区间说明
        return '<div class="fmf' + w + '" data-f="' + esc(p.k) + '">'
          + '<div class="fml"><span>' + esc(p.nm) + '</span>'
          + (p.sym && p.sym !== '\u2014' ? '<span class="sym">' + p.sym + '</span>' : '')
          + (tip ? '<span class="i" title="' + esc(tip) + '">i</span>' : '')
          + '</div><div class="fmc" style="flex:1">' + ctlOf(p) + '</div></div>';
      }
      var hasU = p.u && p.u !== '\u2014';
      /* 允许区间只对数值有意义。原先一律照搬 rng，于是下拉框底下印着
         「区间 增 / 减」「区间 是 / 否」「区间 四种典型工况」——
         选项就摆在眼前，底下再说一遍"区间"，只会让人以为自己看漏了什么。 */
      var rg = (u === 'num' && p.rng) ? '<span class="rg">区间 ' + esc(p.rng) + '</span>' : '';
      return '<div class="fmf' + w + '" data-f="' + esc(p.k) + '">'
        + '<div class="fml"><span>' + esc(p.nm) + '</span>'
        + (p.sym && p.sym !== '\u2014' ? '<span class="sym">' + p.sym + '</span>' : '')
        + (hasU && u !== 'num' ? '<span class="u">' + esc(p.u) + '</span>' : '')
        + (tip ? '<span class="i" title="' + esc(tip) + '">i</span>' : '')
        + '</div><div class="fmc">' + ctlOf(p)
        + (hasU && u === 'num' ? '<span class="uu">' + esc(p.u) + '</span>' : '') + rg + '</div>'
        /* 这一行只放白话说明：有些参数名本身不自明（「出力系数」「上限取值」
           「对照月份」），解释只挂在悬浮提示里等于没有——人不会去悬停每一个字段。
           没有说明就不占这一行，不再拿 &nbsp; 撑出一行空白。 */
        + (p.hint ? '<div class="fmr">' + esc(p.hint) + '</div>' : '') + '</div>';
    }

    /* 同一组里全是开关时并成一格一行：三个「纳入/不纳入」原本各占一格，
       既浪费横向空间，又让人以为它们是三件独立的事。 */
    function groupBody(ps) {
      // 地图由 t2form 在层级上统一处理（要跨组收字段），这里不再特殊对待
      var allSw = ps.length > 1 && ps.every(function (x) { return uiOf(x) === 'check'; });
      if (!allSw) return ps.map(fieldOf).join('');
      return '<div class="fmf w3">'
        + '<div class="fmchk">' + ps.map(function (p) {
            return '<label class="fmsw' + (String(ST.VAL[p.k]) === '1' ? ' on' : '') + '"'
              + (tipOf(p) ? ' title="' + esc(tipOf(p)) + '"' : '') + '>'
              + '<input type="checkbox" data-k="' + esc(p.k) + '" data-sw="1"'
              + (String(ST.VAL[p.k]) === '1' ? ' checked' : '') + '>' + esc(p.nm) + '</label>';
          }).join('') + '</div>'
        + '<div class="fmr">勾选即纳入本次计算</div></div>';
    }

    /* ══ 参数的三层分法 ═════════════════════════════════════════
       原先参数页是把模型所有可改的量平铺出来，一屏里并排着三种性质完全不同的量：
       这次要算什么、口径与标定值、方法对照开关。三者字号一样大、位置一样重，
       人打开不知道该动哪个。而且六个页面各按自己模型的内部变量分组，
       19 个分组名没有一个是重复的，在一页学会的东西到下一页用不上。

       现统一为三层，六页同一套词；页面在参数上标 tier(1/2/3)，未标的归第一层。
       骨架仍是方案 A 的「左树 + 右主区」：左树列三层与项数，右主区纵向排三段，
       第一层展开、后两层折叠 —— 常规跑一次只需要看第一层。            */
    /* 第一层叫「本次目标」是有规定的：
       选中一个场景只做默认参数的初始化，不包含缺口、目标时段与覆盖区域，
       这三类是每一次要单独设的。
       所以第一层专放这种每次都得自己定的量，常驻展开、场景一律不碰；
       场景能改的只有第二、三层。页面可用 tierNames 改这三个名字。 */
    var TIERS = (S.tierNames || ['本次目标', '基础参数', '算法选项'])
      .map(function (n, i) { return { t: i + 1, nm: n }; });
    function tierOf(p) { return (p.tier === 2 || p.tier === 3) ? p.tier : 1; }
    function tierPs(t) { return S.PARAMS.filter(function (p) { return tierOf(p) === t; }); }
    function tierUsed() { return TIERS.filter(function (x) { return tierPs(x.t).length; }); }

    /* ══ 预置场景 ═══════════════════════════════════════════════
       页面给一组 SCENES：{k, nm, desc, set}。选中即把 set 里的参数一次填好；
       下面各段照样能逐项再改，改了就自动回到「自定义」——不留一个名不副实的
       场景名挂在那儿。set 里若混进了第一层的参数，这里会跳过，理由见 TIERS。 */
    function scnList() { return S.SCENES || []; }
    function scnOf(k) {
      var r = null;
      scnList().forEach(function (x) { if (x.k === k) r = x; });
      return r;
    }
    function scnSet(x) {   // 场景真正会落的参数（滤掉第一层）
      var o = {};
      for (var k in ((x && x.set) || {})) {
        var p = paramOf(k);
        if (p && tierOf(p) !== 1) o[k] = x.set[k];
      }
      return o;
    }
    function scnFits(x) {  // 参数是否还和场景一致；不一致说明人已手工改过
      var o = scnSet(x);
      for (var k in o) if (String(ST.VAL[k]) !== String(o[k])) return false;
      return true;
    }
    function applyScene(k) {
      var x = scnOf(k);
      ST.scene = x ? k : '';
      if (x) {
        var o = scnSet(x);
        for (var kk in o) ST.VAL[kk] = o[kk];
        ST.dirty = true; ST.RES = null; ST.run = 0;
      }
      paint(); go('t2');
    }
    function valLabel(p, v) {
      if (p.t === 'sel') {
        var t = String(v), lab = t;
        (p.opts || []).forEach(function (o) { if (String(optVal(o)) === t) lab = optLab(o); });
        return lab;
      }
      return v + (p.u && p.u !== '\u2014' ? ' ' + p.u : '');
    }
    function scnChips(x) {
      var o = scnSet(x), a = [];
      for (var k in o) {
        var p = paramOf(k);
        a.push('<i>' + esc(p.nm) + '<b>' + esc(valLabel(p, o[k])) + '</b></i>');
      }
      return a.length ? '<div class="sck">' + a.join('') + '</div>' : '';
    }
    /* 怎么用这一页 —— 摆在第一屏最上面。
       原先这页一进来是"测算预设 + 一堆参数段"，每个控件都认得，
       但合起来该干什么没人说。工具的第一屏得写着"从这里开始"。 */
    function howto() {
      return '<div class="how"><b>怎么用</b>'
        + '<span class="s"><i>1</i>选一个测算预设，参数会自动填好；也可以选「自定义」自己填</span>'
        + '<span class="s"><i>2</i>确认下面「本次目标」里的几项——这几项每次都要自己定</span>'
        + '<span class="s"><i>3</i>点右下角<b class="k">开始计算 →</b>，算完自动跳到计算结果</span>'
        + '</div>';
    }

    function scnBar() {
      var L = scnList();
      var cur = scnOf(ST.scene);
      if (cur && !scnFits(cur)) { cur = null; ST.scene = ''; }   // 手工改过就回落
      var cs = ST.caseRow;
      var h = '<div class="scn"><div class="scr"><label>' + esc(S.sceneWord || '测算预设') + '</label>'
        + '<select id="scSel"><option value="">自定义 —— 不套用预设，参数自己填</option>'
        + L.map(function (x) {
            return '<option value="' + esc(x.k) + '"' + (ST.scene === x.k ? ' selected' : '') + '>'
                 + esc(x.nm) + '</option>'; }).join('')
        + '</select>'
        + '<span class="sp"></span><span class="cs">当前方案 <b>'
        + esc(cs ? cs.name : '未命名') + '</b>　版本 <b>' + esc(cs ? cs.ver : '\u2014') + '</b></span></div>'
        + '<div class="scd">' + esc(cur ? cur.desc : (S.sceneNone
            || '不套用预设时，下面各项保持当前取值，可以逐项自己填。')) + '</div>'
        + (cur ? scnChips(cur) : '') + '</div>';
      return h;
    }


    /* ══ 同类对象的参数还原成一张表 ═══════════════════════════════
       页面里有一大类参数是循环生成的：对 5 类资源各生成「接入容量」「响应参与率」
       「全额到位时间」，对 9 种电源各生成「装机」「年利用小时」。它们在 PARAMS
       里是 15 项、16 项独立参数，铺进网格就被冲散——「储能 接入容量」在第三行，
       「储能 响应参与率」跑到第五行，核对一类资源要满屏找；而且名字里
       「储能 」「中央空调 」这些前缀被重复印了十几遍。

       它本来是一张表：行＝对象，列＝属性。这里把它认出来，还原成表。
       判定从严，宁可不认：同一参数组内 ≥3 项、全是数值、名字都形如
       「<前缀> <共同后缀>」且前缀互不相同——才算一列。列与列之间若共用
       ≥2 个行名，并成同一张表。认不出来的照旧按字段渲染。          */
    function nmTok(x) { return String(x || '').trim().split(/\s+/); }
    function mxScan(ps) {
      var byG = {}, gs = [];
      ps.forEach(function (p) { if (!byG[p.g]) { byG[p.g] = []; gs.push(p.g); } byG[p.g].push(p); });
      var cols = [], taken = {};
      gs.forEach(function (g) {
        var arr = byG[g];
        if (arr.length < 3) return;
        if (!arr.every(function (p) { return uiOf(p) === 'num'; })) return;
        var tk = arr.map(function (p) { return nmTok(p.nm); });
        var lim = Math.min.apply(null, tk.map(function (t) { return t.length; }));
        var k = 0;
        while (k < lim - 1) {                      // 至少给前缀留一个词
          var w = tk[0][tk[0].length - 1 - k];
          if (!tk.every(function (t) { return t[t.length - 1 - k] === w; })) break;
          k++;
        }
        if (!k) return;
        var sfx = tk[0].slice(tk[0].length - k).join(' ');
        var map = {}, rows = [], ok = true;
        arr.forEach(function (p, i) {
          var pre = tk[i].slice(0, tk[i].length - k).join(' ');
          if (!pre || map[pre]) ok = false; else { map[pre] = p; rows.push(pre); }
        });
        if (!ok) return;
        cols.push({ sfx: sfx, u: arr[0].u, rows: rows, map: map, ps: arr });
        arr.forEach(function (p) { taken[p.k] = 1; });
      });
      // 行名有重叠的列并成一张表
      var tbs = [];
      cols.forEach(function (c) {
        var hit = null;
        tbs.forEach(function (t) {
          if (hit) return;
          var n = 0;
          c.rows.forEach(function (r) { if (t.rows.indexOf(r) >= 0) n++; });
          if (n >= 2) hit = t;
        });
        if (!hit) { tbs.push({ rows: c.rows.slice(), cols: [c] }); return; }
        hit.cols.push(c);
        c.rows.forEach(function (r) { if (hit.rows.indexOf(r) < 0) hit.rows.push(r); });
      });
      return { tables: tbs, rest: ps.filter(function (p) { return !taken[p.k]; }) };
    }

    /* 排布取转置：对象（核电、储能、充电桩…）作列头，属性（装机、接入容量…）作行。
       这样行数只有一到三行，表很矮；列数等于对象个数，横向自然铺开把宽度用满。
       反过来排（对象作行）会得到一张九行两列的窄表，右边空掉一大片，
       而且属性名比对象名长，放列头更挤。 */
    function mxTable(t) {
      var h = '<div class="pmxw"><table class="pmx"><thead><tr><th class="rn">'
            + esc(S.mxRow || '\u7c7b\u578b') + '</th>';
      t.rows.forEach(function (r) { h += '<th>' + esc(r) + '</th>'; });
      h += '</tr></thead><tbody>';
      t.cols.forEach(function (c) {
        var tip = tipOf(c.ps[0]);
        h += '<tr><td class="rn">' + esc(c.sfx)
           + (c.u && c.u !== '\u2014' ? '<i>' + esc(c.u) + '</i>' : '')
           + (tip ? '<span class="i" title="' + esc(tip) + '">i</span>' : '') + '</td>';
        t.rows.forEach(function (r) {
          var p = c.map[r];
          h += '<td>' + (p ? ctlOf(p) : '<span class="na">\u2014</span>') + '</td>';
        });
        h += '</tr>';
      });
      h += '</tbody></table>';
      /* 每一行是什么、允许区间多少、以及"为什么这一格是空的"，
         在表脚按行说一次——不在十几个格子底下各重复一遍 */
      var na = [];
      t.cols.forEach(function (c) {
        var p0 = c.ps[0], bits = [];
        if (p0.hint) bits.push(esc(p0.hint));
        if (p0.rng) bits.push('\u533a\u95f4 ' + esc(p0.rng));
        if (bits.length) h += '<div class="pmxr"><b>' + esc(c.sfx) + '</b>\u3000'
          + bits.join('\u3000\u00b7\u3000') + '</div>';
        if (p0.note && na.indexOf(p0.note) < 0
            && t.rows.some(function (r) { return !c.map[r]; })) na.push(p0.note);
      });
      na.forEach(function (x) { h += '<div class="pmxr">' + esc(String(x).replace(/<[^>]+>/g, '')) + '</div>'; });
      return h + '</div>';
    }

    /* 按参数组渲染，带小标题。
       组里只有一个字段、且组名与字段名说的是同一件事时，不出小标题——
       否则会看到「测算范围」紧接着又一个「测算范围 R」，连着重复两遍。 */
    function secFields(ps, inCol) {
      if (!ps.length) return '';
      /* 一层分两段渲染：
         ① 散项——一张连续的网格，不按参数组切块（原先每组各切一个网格、
            组标题强制换行，组里不满一行右边就空一到三格，一页下来全是碎空白）。
            列数按项数定：≥4 项用自适应列宽，1~3 项均分整行，右边不缺一大块。
         ② 矩阵型——「资源 × 属性」还原成表，见 mxScan。 */
      var mx = mxScan(ps);
      var rest = mx.rest, h = '';
      if (rest.length) {
        var rgs = [];
        rest.forEach(function (q) { if (rgs.indexOf(q.g) < 0) rgs.push(q.g); });
        /* 占一格的字段有多少个（全是开关的组会并成跨整行的一块，不算在内） */
        var n = 0;
        rgs.forEach(function (g) {
          var gp = rest.filter(function (q) { return q.g === g; });
          if (!(gp.length > 1 && gp.every(function (x) { return uiOf(x) === 'check'; }))) n += gp.length;
        });
        var c;
        if (inCol) {
          /* 地图右边这一栏：列数按字段数定，让它纵向排到和地图一样高。
             都挤成一行的话，地图有近 200px 高、旁边字段才 95px，下面空一截。 */
          c = (n <= 2) ? 1 : (n <= 4 ? 2 : 0);
        } else if (n <= 1) {
          /* 只有一项时不铺满——一千多像素宽的框里装一个下拉，比右边留白更难看 */
          c = 0;
        } else if (n <= 3) {
          c = n;                                   // 2~3 项均分整行，正好铺满
        } else {
          /* 列数挑一个能把最后一行填满的：10 项排 5 列正好两行满，
             排 4 列则最后一行只有 2 项、右边空两格；9 项排 3 列正好三行满。
             整除不了就取余数最大的那个，让缺口最小。 */
          var bs = -1; c = 4;
          [3, 4, 5].forEach(function (x) {
            var r = n % x, sc = (r === 0) ? 99 : r;
            if (sc > bs) { bs = sc; c = x; }
          });
        }
        var st = c ? ' style="grid-template-columns:repeat(' + c + ',1fr)"' : '';
        h += '<div class="fmgrid"' + st + '>';
        var tail = '';
        rgs.forEach(function (g) {
          var gp = rest.filter(function (q) { return q.g === g; });
          var allSw = gp.length > 1 && gp.every(function (x) { return uiOf(x) === 'check'; });
          if (allSw) tail += groupBody(gp); else h += groupBody(gp);
        });
        h += tail + '</div>';
      }
      // 矩阵型参数排在散项之后：各页里这类参数本来就写在最后
      h += mx.tables.map(mxTable).join('');
      return h;
    }

    function t2form() {
      fmStyle();
      var TU = tierUsed();
      // 先场景、再目标、最后才是细节参数 —— 这是人做事的顺序。
      // 原来左边那棵「参数分层」树去掉了：一份只有三项的目录占掉整条左栏，
      // 还把右边的表单挤成窄窄一条。
      var h = '<div class="fmwrap">' + howto() + scnBar();

      TU.forEach(function (x) {
        var ps = tierPs(x.t);
        var pin = (x.t === 1);                     // 第一段常驻展开
        var open = pin || !!ST.open[x.t];
        h += '<div class="fmsec' + (open ? '' : ' fold') + (pin ? ' pin' : '') + '" data-sec="' + x.t + '">'
          + '<div class="fmsh"' + (pin ? '' : ' data-tg="' + x.t + '"') + '>'
          + '<span class="ar">' + (open ? '▾' : '▸') + '</span>'
          + esc(x.nm) + '<span class="n">' + ps.length + ' 项</span></div>';
        if (open) {
          /* 这一层里若有地图：地图占左，本层**其余所有字段**（跨参数组）排到右边。
             原先只把"同一个参数组里的其余字段"放过去，而地图往往自己独占一组，
             右边那半个屏幕就整块空着——地图 470px，右侧 850px 一条竖线什么都没有。 */
          var mapP = null;
          ps.forEach(function (q) { if (uiOf(q) === 'map') mapP = q; });
          if (mapP) {
            var rest = ps.filter(function (q) { return q !== mapP; });
            /* 这一层只有地图一项时，页面可用 mapAside(地区) 在地图右边给出所选地区的概况，
               否则右边八九百像素是空的。不声明该钩子的页面照旧。 */
            var aside = (!rest.length && S.mapAside) ? S.mapAside(ST.VAL[mapP.k]) : '';
            h += '<div class="fmgrid"><div class="fmrow">' + fieldOf(mapP)
               + '<div class="fmcol">' + (aside ? '<div class="fmaside">' + aside + '</div>' : secFields(rest, true))
               + '</div></div></div>';
          } else {
            h += secFields(ps);
          }
        }
        h += '</div>';
      });

      h += '<div class="fmbar">'
        /* 「开始计算」是这一页唯一的主动作，只有它用主按钮样式。
           原先「保存参数」也是主按钮，两个主按钮并排，人分不出该点哪个；
           而存不存都能算，存是可选动作。 */
        + '<button class="dbtn" id="pSave">保存到当前方案</button>'
        + '<button class="dbtn" id="pSaveAs">◫ 另存为新方案</button>'
        + '<button class="dbtn" id="pReset">恢复默认值</button>'
        + '<button class="dbtn g" id="pExport">⭳ 导出参数表</button>'
        + '<span class="sp"></span>'
        + '<button class="dbtn p" id="pGo">开始计算 →</button>'
        + '</div></div>';
      return h;
    }

    var _GEO = null, _ecMap = null;

    /* 地图选区：点地市即选，右上角「全省」。
       每次 paint 都会重画表单、容器节点重建，所以这里按当前容器取实例，
       不能缓存变量了事（缓存的实例会指向已被销毁的节点，图就画不出来）。 */
    function drawRegionMap(pk) {
        var box = q('fmmapcv'); if (!box || !window.echarts) return;
        function paintMap() {
          var got = echarts.getInstanceByDom(box);
          if (!got) {
            try { if (_ecMap && _ecMap.getDom && !document.body.contains(_ecMap.getDom())) _ecMap.dispose(); } catch (e) {}
            got = echarts.init(box);
          }
          _ecMap = got;
          var lt = false; try { lt = document.body.classList.contains('light'); } catch (e) {}
          var sk = lt ? { area:'rgba(30,41,59,.07)', border:'rgba(30,41,59,.22)', label:'#0A1626',
                          halo:'rgba(255,255,255,.78)', hw:2, hi:'#38BDF8' }
                      : { area:'rgba(140,170,225,.10)', border:'rgba(200,214,234,.30)', label:'#E9F1F9',
                          halo:'rgba(6,12,24,.85)', hw:3, hi:'#38BDF8' };
          var cur = String(ST.VAL[pk]);
          var names = (_GEO.features || []).map(function (f) { return (f.properties || {}).name; }).filter(Boolean);
          got.setOption({ backgroundColor:'transparent',
            series:[{ type:'map', map:'zhejiang', roam:false, nameProperty:'name',
              /* 不写 left/right/top/bottom —— 那会让地图去填满整个矩形容器，
                 容器一宽浙江就被横向拉扁。改用 layoutCenter+layoutSize：
                 按经纬真实比例居中铺，容器宽一点也不会变形。 */
              layoutCenter:['50%', '54%'], layoutSize:'92%', aspectScale:0.85,
              label:{ show:true, fontSize:10, color:sk.label, textBorderColor:sk.halo, textBorderWidth:sk.hw },
              itemStyle:{ borderColor:sk.border, borderWidth:1, areaColor:sk.area },
              emphasis:{ label:{ color:sk.label }, itemStyle:{ areaColor:sk.hi } },
              select:{ label:{ color:'#04121f', fontWeight:700 },
                       itemStyle:{ areaColor:sk.hi, borderColor:sk.hi, borderWidth:1.5 } },
              selectedMode:'single',
              data:names.map(function (n) { return { name:n, selected:(n === cur) }; }) }] }, true);
          got.off('click');
          got.on('click', function (ev) { if (ev && ev.name) setVal(pk, ev.name); });
          got.resize();
        }
        if (_GEO) { paintMap(); return; }
        fetch('assets/zhejiang.geo.json').then(function (r) { return r.json(); }).then(function (g) {
          _GEO = g; echarts.registerMap('zhejiang', g); paintMap();
        }).catch(function () {
          box.innerHTML = '<div style="color:var(--ink-3);text-align:center;padding-top:96px;font-size:12px">'
                        + '地图资源未加载，可用下方参数表选择地区</div>';
        });
    }

    function setVal(k, v) {
      var p = paramOf(k); if (!p) return;
      if (p.t !== 'sel') {
        /* 改成数字框直填以后，人可以敲进任何数。越界仍然按上下界夹取（和原来一样），
           但要说一声——原先是滑动条，拖不出界，看不见的夹取不会让人困惑；
           现在敲了 99999 回车却变成 400，不说清楚就像程序吃了输入。 */
        var raw = num(v); v = raw;
        if (p.min !== undefined && v < p.min) v = p.min;
        if (p.max !== undefined && v > p.max) v = p.max;
        if (v !== raw) toast(p.nm + ' 超出允许区间，已按 ' + v + ' 取值', 'bad');
      }
      if (String(ST.VAL[k]) === String(v)) return;
      ST.VAL[k] = v;
      /* 参数联动：有些参数一改，另外几项的标定取值就跟着换了——
         比如测算范围从全省切到某个地市，该地市自己的标定系数与规模量才是对的。
         页面用 linked(k, v, VAL) 声明这种关系，返回 {参数键: 取值}。
         不声明的页面行为完全不变。 */
      if (S.linked) {
        var more = null;
        try { more = S.linked(k, v, ST.VAL); } catch (e) { more = null; }
        for (var mk in (more || {})) {
          if (paramOf(mk) && mk !== k) ST.VAL[mk] = more[mk];
        }
      }
      ST.dirty = true; ST.RES = null; ST.run = 0;
      paint(); go('t2');
    }

    function bindT2form() {
      var pane = q('pane');

      // 场景下拉：选中即套用
      var sc = q('scSel');
      if (sc) sc.onchange = function () { applyScene(sc.value); };

      // 点段头展开收起（第一段常驻，没有 data-tg，点不动）
      [].forEach.call(pane.querySelectorAll('.fmsh[data-tg]'), function (e) {
        e.onclick = function () {
          var t = +e.getAttribute('data-tg');
          ST.open[t] = !ST.open[t];
          paint(); go('t2');
        };
      });

      // 滑动条与数字框双向同步：拖动时只更新伴随的数字框（不重绘，否则一动就丢焦点），
      // 松手 / 失焦时才落值重绘。
      [].forEach.call(pane.querySelectorAll('input[data-rg]'), function (rg) {
        var k = rg.getAttribute('data-k');
        var box = pane.querySelector('input[type=number][data-k="' + k + '"]');
        rg.oninput = function () { if (box) box.value = rg.value; };
        rg.onchange = function () { setVal(k, rg.value); };
      });
      [].forEach.call(pane.querySelectorAll('input[type=number][data-k]'), function (el) {
        var k = el.getAttribute('data-k');
        var rg = pane.querySelector('input[data-rg][data-k="' + k + '"]');
        el.oninput = function () { if (rg) rg.value = el.value; };
        el.onchange = function () { setVal(k, el.value); };
      });
      // 分段按钮
      [].forEach.call(pane.querySelectorAll('b[data-seg]'), function (b) {
        b.onclick = function () { setVal(b.getAttribute('data-seg'), b.getAttribute('data-v')); };
      });
      // 勾选框
      [].forEach.call(pane.querySelectorAll('input[data-sw]'), function (el) {
        el.onchange = function () { setVal(el.getAttribute('data-k'), el.checked ? '1' : '0'); };
      });
      // 下拉
      [].forEach.call(pane.querySelectorAll('select[data-k]'), function (el) {
        el.onchange = function () { setVal(el.getAttribute('data-k'), el.value); };
      });
      // 地图与「全省」
      var mp = pane.querySelector('[data-map]');
      if (mp) drawRegionMap(mp.getAttribute('data-map'));
      var all = pane.querySelector('[data-all]');
      if (all) all.onclick = function () { setVal(all.getAttribute('data-all'), '全省'); };

      var gb = q('pGo');
      if (gb) gb.onclick = function () { go('t3'); doRun(); };
    }

    /* 参数页只有「填写式」一种形态。
       原先还有一套参数登记表（左边按组切换、右边只读表格、改一个值要开弹窗），
       六个解算页都已改用填写式，那套是死代码，已删；
       它里面的「偏离默认值标红」也一并去掉——参数本就是给人改的。 */
    function t2() { return t2form(); }
    function optLabOf(p, v) {
      var r = v;
      (p.opts || []).forEach(function (o) { if (String(optVal(o)) === String(v)) r = optLab(o); });
      return r;
    }

    function bindT2() { return bindT2form(); }
    function sceneOf() { return S.sceneOf ? S.sceneOf(ST.VAL) : ''; }
    function planCount() { return S.planCount ? S.planCount(ST.VAL) : 0; }

    /* ── 模态：单参数配置（方案 A 原图的行内「配置」）───────── */
    function openCfg(k) {
      var p = paramOf(k); if (!p) return;
      q('mTit').textContent = '设置条件 · ' + p.nm;
      var inp;
      if (p.t === 'sel') {
        inp = '<select id="cfgV" class="lsel" style="width:260px">' + (p.opts || []).map(function (o) {
          return '<option value="' + esc(optVal(o)) + '"' +
            (String(optVal(o)) === String(ST.VAL[k]) ? ' selected' : '') + '>' + esc(optLab(o)) + '</option>';
        }).join('') + '</select>';
      } else {
        inp = '<input id="cfgV" type="number" step="' + (p.step || 1) + '" value="' + ST.VAL[k]
          + '" style="width:200px;height:28px;border:1px solid var(--line);background:var(--panel-2);'
          + 'border-radius:var(--lr);color:var(--ink);padding:0 8px;font-family:var(--lmono)">';
      }
      q('mBody').innerHTML =
        '<table class="dt"><tbody>'
        + '<tr><td class="l" style="width:110px;color:var(--ink-2)">参数变量</td><td class="l">' + esc(p.nm) + '</td></tr>'
        + '<tr><td class="l" style="color:var(--ink-2)">符号</td><td class="l" style="font-family:Times New Roman,serif;font-style:italic">' + (p.sym || '—') + '</td></tr>'
        + '<tr><td class="l" style="color:var(--ink-2)">单位</td><td class="l">' + esc(p.u || '—') + '</td></tr>'
        + '<tr><td class="l" style="color:var(--ink-2)">允许区间</td><td class="l">' + esc(p.rng || '—') + '</td></tr>'
        + '<tr><td class="l" style="color:var(--ink-2)">默认值</td><td class="l">'
        + esc(p.t === 'sel' ? optLabOf(p, p.def) : p.def) + '</td></tr>'
        + '<tr><td class="l" style="color:var(--ink-2)">取值来源</td><td class="l">' + (p.src || '—') + '</td></tr>'
        + '<tr><td class="l" style="color:var(--ink-2)">当前值</td><td class="l">' + inp + '</td></tr>'
        + '</tbody></table>'
        + (p.note ? '<div class="lnote" style="margin-top:10px">' + p.note + '</div>' : '')
        + '<div class="lnote" id="cfgWarn" style="margin-top:8px;color:var(--rose);display:none"></div>';
      openModal(function () {
        var v = q('cfgV').value;
        if (p.t !== 'sel') {
          v = num(v);
          var lo = p.min, hi = p.max;
          if (lo !== undefined && v < lo) { warnCfg('不得小于 ' + lo); return false; }
          if (hi !== undefined && v > hi) { warnCfg('不得大于 ' + hi); return false; }
        }
        ST.VAL[k] = v; ST.dirty = true; ST.RES = null; ST.run = 0;
        return true;
      });
    }
    function warnCfg(m) { var e = q('cfgWarn'); if (e) { e.style.display = 'block'; e.textContent = m; } }

    function openModal(onOk) {
      q('mask').classList.add('on'); q('modal').classList.add('on');
      q('mOk').onclick = function () { if (onOk() !== false) { closeModal(); paint(); } };
      q('mCancel').onclick = closeModal;
      q('mClose').onclick = closeModal;
      q('mask').onclick = closeModal;
      q('mMax').onclick = function () {
        var m = q('modal');
        m.style.width = m.style.width === '96vw' ? '' : '96vw';
        m.style.maxHeight = m.style.maxHeight === '92vh' ? '' : '92vh';
      };
    }
    function closeModal() { q('mask').classList.remove('on'); q('modal').classList.remove('on'); }

    /* ── 模态：新建 / 另存为 ─────────────────────────────── */
    function openNewCase(saveAs) {
      q('mTit').textContent = saveAs ? '另存为方案' : '新建方案';
      var gl = [{ name: '' }].concat((ST.groups.groups || []).reduce(function (a, g) {
        return a.concat([{ name: g.name }], (g.sub || []).map(function (s) { return { name: s.name }; }));
      }, []));
      q('mBody').innerHTML =
        '<table class="dt"><tbody>'
        + '<tr><td class="l" style="width:110px;color:var(--ink-2)">方案名称</td><td class="l">'
        + '<input id="ncName" style="width:360px;height:28px;border:1px solid var(--line);'
        + 'background:var(--panel-2);border-radius:var(--lr);color:var(--ink);padding:0 8px" '
        + 'value="' + esc(saveAs && ST.caseRow ? ST.caseRow.name + ' 副本' : '') + '" placeholder="必填"></td></tr>'
        + '<tr><td class="l" style="color:var(--ink-2)">分组</td><td class="l">'
        + '<select id="ncGrp" class="lsel" style="width:220px">'
        + gl.map(function (g) {
            return '<option value="' + esc(g.name) + '"'
              + ((ST.grp !== '全部' && ST.grp === g.name) ? ' selected' : '') + '>'
              + esc(g.name || '未分组') + '</option>'; }).join('')
        + '</select></td></tr>'
        + '<tr><td class="l" style="color:var(--ink-2)">备注</td><td class="l">'
        + '<input id="ncNote" style="width:360px;height:28px;border:1px solid var(--line);'
        + 'background:var(--panel-2);border-radius:var(--lr);color:var(--ink);padding:0 8px" '
        + 'placeholder="选填"></td></tr>'
        + '<tr><td class="l" style="color:var(--ink-2)">参数</td><td class="l" style="color:var(--ink-2)">'
        + '按当前参数存入，共 ' + S.PARAMS.length + ' 项</td></tr>'
        + '</tbody></table>'
        + '<div class="lnote" id="ncWarn" style="margin-top:8px;color:var(--rose);display:none"></div>';
      openModal(function () {
        var nm = q('ncName').value.trim();
        if (!nm) { var w = q('ncWarn'); w.style.display = 'block'; w.textContent = '方案名称不能为空'; return false; }
        api('/api/lab/case/save', {
          algo: S.algo, name: nm, grp: q('ncGrp').value, scene: sceneOf(),
          pub: 0, n_plan: planCount(), params: ST.VAL, note: q('ncNote').value.trim()
        }).then(function (r) {
          toast('已保存为方案 #' + r.id);
          return refresh().then(function () { return pickCase(r.id); });
        }).catch(fail);
        return true;
      });
    }

    /* ── 模态：分组管理 ─────────────────────────────────── */
    function openGroupMgr() {
      q('mTit').textContent = '分组管理';
      function body() {
        var h = '<table class="dt"><thead><tr><th style="width:52px">ID</th><th>分组名称</th>'
          + '<th style="width:140px">上级</th><th style="width:78px">方案数</th>'
          + '<th style="width:96px">操作</th></tr></thead><tbody>';
        (ST.groups.groups || []).forEach(function (g) {
          h += '<tr><td class="n">' + g.id + '</td><td class="l">' + esc(g.name) + '</td>'
            + '<td><span class="tg n">顶层</span></td><td class="n">' + g.count + '</td>'
            + '<td class="op"><a class="d" data-gdel="' + g.id + '">删除</a></td></tr>';
          (g.sub || []).forEach(function (s) {
            h += '<tr><td class="n">' + s.id + '</td><td class="l" style="padding-left:22px">└ '
              + esc(s.name) + '</td><td><span class="tg b">' + esc(g.name) + '</span></td>'
              + '<td class="n">' + s.count + '</td>'
              + '<td class="op"><a class="d" data-gdel="' + s.id + '">删除</a></td></tr>';
          });
        });
        h += '</tbody></table>'
          + '<div class="filt" style="margin-top:12px;margin-bottom:0"><div class="fr">'
          + '<div class="fi"><label>新增分组</label><input id="gName" placeholder="分组名称"></div>'
          + '<div class="fi"><label>上级</label><select id="gParent"><option value="">顶层</option>'
          + (ST.groups.groups || []).map(function (g) {
              return '<option value="' + esc(g.name) + '">' + esc(g.name) + '</option>'; }).join('')
          + '</select></div>'
          + '<button class="dbtn p" id="gAdd">＋ 添加</button></div></div>'
          + '<div class="lnote" style="margin-top:8px">删除分组不会删掉里面的方案，它们会回到「未分组」。</div>';
        return h;
      }
      function bind() {
        q('gAdd').onclick = function () {
          var nm = q('gName').value.trim();
          if (!nm) return;
          api('/api/lab/group/save', { algo: S.algo, name: nm, parent: q('gParent').value })
            .then(function () { return loadList(); })
            .then(function () { q('mBody').innerHTML = body(); bind(); paint(); })
            .catch(fail);
        };
        [].forEach.call(q('mBody').querySelectorAll('a[data-gdel]'), function (a) {
          a.onclick = function () {
            api('/api/lab/group/delete', { algo: S.algo, id: +a.getAttribute('data-gdel') })
              .then(function (r) {
                toast(r.moved ? ('已删除，' + r.moved + ' 条方案移至未分组') : '已删除');
                return loadList();
              })
              .then(function () { q('mBody').innerHTML = body(); bind(); paint(); })
              .catch(fail);
          };
        });
      }
      q('mBody').innerHTML = body();
      openModal(function () { return true; });
      bind();
    }

    function confirmBox(title, msg, onYes) {
      q('mTit').textContent = title;
      q('mBody').innerHTML = '<div class="lnote" style="font-size:12.5px">' + msg + '</div>';
      openModal(function () { onYes(); return true; });
    }

    function exportLedger() {
      var qs = '?algo=' + encodeURIComponent(S.algo)
        + '&group=' + encodeURIComponent(ST.grp === '全部' ? '' : ST.grp)
        + '&q=' + encodeURIComponent(ST.fq) + '&scene=' + encodeURIComponent(ST.fscene)
        + '&page=1&size=1000';
      api('/api/lab/cases' + qs).then(function (r) {
        var rows = [['ID', '方案名称', '分组', '场景', '版本', (S.countLabel || '方案数'),
                     '备注', '创建人', '创建时间', '更新时间']];
        r.rows.forEach(function (c) {
          rows.push([c.id, c.name, c.grp || '未分组', c.scene, c.ver, c.n_plan,
                     c.note, c.author, c.created, c.updated]);
        });
        EXT.exportCSV(S.title + '_方案清单.csv', rows);
        toast('已导出 ' + r.rows.length + ' 条');
      }).catch(fail);
    }

    /* ══ 页签三 · 执行 ═══════════════════════════════════════
       方案 A 原图：信息条（算例/版本/求解器/数据基准）+ 开始执行/中止/另存为，
       横向步骤条 + 执行进度 + 求解日志。
       求解过程写进日志，不做成"教学单步"——过程可查即可，别喧宾夺主。 */
    function t3() {
      var cs = ST.caseRow;
      return '<div class="filt"><div class="fr">'
        + '<div class="fi"><label>方案</label>'
        + (cs ? '<span class="tg b" style="font-size:11.5px">' + esc(cs.name) + '</span>'
              : '<span class="tg n">未选择（用默认参数）</span>') + '</div>'
        + '<div class="fi"><label>版本</label><span class="m" style="font-size:11.5px;color:var(--ink-2)">'
        + esc(cs ? cs.ver : '—') + '</span></div>'
        + '<div class="fi"><label>求解器</label><span style="font-size:11.5px;color:var(--ink-2)">'
        + esc(S.solver || '—') + '</span></div>'
        + '<div class="fi"><label>数据基准</label><span class="m" style="font-size:11.5px;color:var(--ink-2)">'
        + esc(S.anchor || '—') + '</span></div>'
        + '</div><div class="fb">'
        + '<button class="dbtn p" id="rGo"' + (ST.running ? ' disabled' : '') + '>▶ 开始计算</button>'
        + '<button class="dbtn" id="rStop"' + (ST.running ? '' : ' disabled') + '>■ 中止</button>'
        + '<button class="dbtn" id="rSaveAs">◫ 另存为方案</button>'
        + '<button class="dbtn" id="rGoRes"' + (ST.RES ? '' : ' disabled') + '>看计算结果 →</button>'
        + '</div></div>'

        + '<div class="stepbar" id="steps">' + stepbar() + '</div>'
        + '<div class="lp" style="margin-bottom:10px"><div class="lh">计算进度'
        + '<span class="r" id="pTxt">' + (ST.RES ? '完成' : (ST.running ? '计算中' : '未开始')) + '</span></div>'
        + '<div class="lb"><div class="prog"><i id="pBar" style="width:'
        + Math.round(ST.run / Math.max(1, (S.STEPS || []).length) * 100) + '%"></i></div>'
        + '<div class="lnote" id="pNote">' + (ST.RES
            ? '计算完成。'
            : '点「开始计算」按当前参数计算。每一步的代入过程逐条记入下方日志。') + '</div></div></div>'

        /* 日志框随窗口高度伸展：写死 290px 时下面空一截，日志却要滚动才看得全 */
        + '<div class="lp" style="height:calc(100vh - 470px);min-height:290px"><div class="lh">求解日志'
        + '<span class="r" id="logN">' + ST.log.length + ' 行</span></div>'
        + '<div class="lb"><div class="llog" id="log">' + logHtml() + '</div></div></div>';
    }
    function stepbar() {
      return (S.STEPS || []).map(function (s, i) {
        var c = ST.run > i ? ' done' : (ST.running && ST.run === i ? ' run' : '');
        return '<div class="sp' + c + '"><b>' + esc(s.n) + '</b>' + esc(s.d) + '</div>';
      }).join('');
    }
    function logHtml() {
      return ST.log.map(function (l) {
        return '<div class="t' + (l.c ? ' ' + l.c : '') + '">'
          + '<span style="color:var(--ink-3)">[' + l.t + ']</span> ' + l.m + '</div>';
      }).join('');
    }
    function pushLog(m, c) {
      ST.log.push({ t: now(), m: m, c: c || '' });
      var e = q('log');
      // 滚动容器是外层 .lp>.lb（它才有 overflow:auto），#log 自己不滚
      if (e) { e.innerHTML = logHtml(); var sc = e.parentNode; if (sc) sc.scrollTop = sc.scrollHeight; }
      var n = q('logN'); if (n) n.textContent = ST.log.length + ' 行';
    }

    function bindT3() {
      q('rGo').onclick = function () { doRun(); };
      q('rStop').onclick = function () { ST.abort = true; pushLog('收到中止请求，正在停止…', 'hi'); };
      q('rSaveAs').onclick = function () { openNewCase(true); };
      q('rGoRes').onclick = function () { if (ST.RES) go('t4'); };
      var e = q('log'); if (e && e.parentNode) e.parentNode.scrollTop = e.parentNode.scrollHeight;
    }

    /* ══ 解算结果的续存 ════════════════════════════════════════
       原来 ST.RES 只活在内存里：刷新一次页面，结果就没了，得重新点一遍执行。
       这里在执行成功后把「那一次用的参数」记进 sessionStorage（按算法分键），
       下次进同一页时按这批参数原样复算一遍，把结果恢复出来。

       存参数而不是存结果，有两个理由：一是结果对象里带着整个资源池，
       动辄数 MB，sessionStorage 放不下；二是存结果会引出「存的结果和当前参数
       对不上」这种陷阱，而这些解算器都是给定参数即确定的，复算必然得到同一个数。
       只在本会话内有效，关掉标签页即清——要长期留存走「归档」。         */
    var LAST_KEY = 'lab_last_' + (S.algo || '-');
    function saveLast() {
      try {
        sessionStorage.setItem(LAST_KEY, JSON.stringify({
          caseId: ST.caseId || 0, val: ST.VAL, ms: ST.ms || 0, ts: Date.now()
        }));
      } catch (e) {}
    }
    function restoreLast() {
      var d = null;
      try { d = JSON.parse(sessionStorage.getItem(LAST_KEY) || 'null'); } catch (e) {}
      if (!d || !d.val) return;
      S.PARAMS.forEach(function (x) { if (d.val[x.k] !== undefined) ST.VAL[x.k] = d.val[x.k]; });
      ST.dirty = false;
      var t = new Date(d.ts || Date.now());
      function pad(n) { return (n < 10 ? '0' : '') + n; }
      ST.restoredAt = pad(t.getHours()) + ':' + pad(t.getMinutes());
      doRun(true);                   // 静默复算：不抢页签、不弹提示，人停在哪页就还在哪页
    }

    /* silent=true 表示这一次不是人点的（刷新后的复算恢复），算完不要跳页签、不要弹提示 */
    function doRun(silent) {
      if (ST.running) return;
      ST.running = true; ST.abort = false; ST.run = 0; ST.log = []; ST.RES = null;
      ST.iters = 0; ST.resid = null;
      var t0 = (window.performance && performance.now) ? performance.now() : Date.now();
      paint();
      var total = (S.STEPS || []).length || 1;
      var rc = {
        log: pushLog,
        step: function (i) {
          ST.run = Math.min(total, i);
          var sb = q('steps'); if (sb) sb.innerHTML = stepbar();
          var pb = q('pBar'); if (pb) pb.style.width = Math.round(ST.run / total * 100) + '%';
          var pt = q('pTxt'); if (pt) pt.textContent = Math.round(ST.run / total * 100) + ' %';
        },
        aborted: function () { return ST.abort; },
        meta: function (m) {
          if (m.iters !== undefined) ST.iters = m.iters;
          if (m.resid !== undefined) ST.resid = m.resid;
        }
      };
      pushLog('载入方案 ' + (ST.caseRow ? ST.caseRow.name + '（' + ST.caseRow.ver + '）' : '默认参数'), 'hi');
      pushLog('参数装配完成，共 ' + S.PARAMS.length + ' 项');
      Promise.resolve()
        .then(function () { return S.run(opt(), rc); })
        .then(function (res) {
          if (ST.abort) { pushLog('已中止，没有生成结果', 'hi'); return; }
          ST.RES = res; rc.step(total);
          ST.ms = Math.round(((window.performance && performance.now) ? performance.now() : Date.now()) - t0);
          pushLog('计算完成 · 耗时 ' + ST.ms + ' ms'
            + (ST.resid != null ? ' · 残差 ' + ST.resid : ''), 'ok');
        })
        .catch(function (e) {
          pushLog('计算失败：' + String((e && e.message) || e), 'hi');
          toast('计算失败', 'bad');
        })
        .then(function () {
          ST.running = false;
          if (ST.RES) {
            saveLast();
            /* 人点出来的这一次，算完直接把他带到结果页：原先停在计算过程页、
               只在底下留一行"可在结果页签查看"的提示——算完了还得自己想起来
               去点那个页签。计算过程不折叠（它是这个平台要给出的东西），但看完
               过程的去向由系统负责。
               刷新后的复算恢复（silent）不走这条：那时人并没有要求算什么，
               把他从「设置条件」甩到结果页就成了"一刷新就直接进结果"。 */
            if (silent) { paint(); }
            else { go('t4'); toast('计算完成 · 耗时 ' + ST.ms + ' ms'); }
          } else {
            paint();
          }
        });
    }

    /* ══ 页签四 · 结果数据 ═══════════════════════════════════
       方案 A 原图给筛选条（维度/口径 + 查询/导出结果/归档）与结果曲线 + 结果明细；
       方案 B 补主视图页签与右栏读数。两者合起来。 */
    function t4() {
      // 复算恢复的那一次，明确说明结果是按上次参数重算来的，不是缓存的旧数
      var rb = '';
      if (ST.RES && ST.restoredAt) {
        rb = '<div class="lnote" style="margin-bottom:10px">已按本会话上次计算（'
           + esc(ST.restoredAt) + '）的参数复算恢复，结果与当前参数一致。</div>';
        ST.restoredAt = null;
      }
      if (!ST.RES) {
        return '<div class="lp"><div class="lb"><div class="lnote" style="padding:26px;text-align:center">'
          + '还没有计算结果。到「设置条件」填好参数、点「开始计算 →」，算完会自动回到这一页。'
          + '<div style="margin-top:14px"><button class="dbtn p" id="rGo2">▶ 开始计算</button></div>'
          + '</div></div></div>';
      }
      // 恢复提示置于结果区最前
      /* 结果页的筛选条压成一行：左边选显示哪部分，右边导出与归档。
         原先还有个「查询」按钮——换选项时页面本来就会重绘，它什么也不多做；
         「维度」也是行话，改叫「显示」。 */
      /* 「方法与依据」页签与结果页共用这套渲染，但那里讲的是算法与出处：
         不出「显示 / 导出 / 归档」这一条（元素留着、只隐藏，绑定不必另写），
         也没有右侧读数栏，正文铺满全宽。 */
      var t5 = (ST.tab === 't5');
      var h = rb + '<div class="filt one"' + (t5 ? ' style="display:none"' : '') + '><div class="fr">'
        + '<div class="fi"><label>显示</label><select id="rDim">'
        + (S.dims || []).map(function (d) {
            return '<option value="' + esc(d.k) + '"' + (ST.dim === d.k ? ' selected' : '') + '>'
              + esc(d.nm) + '</option>'; }).join('') + '</select></div>'
        + ((S.calibers || []).length ? '<div class="fi"><label>口径</label><select id="rCal">'
            + S.calibers.map(function (c) {
                return '<option' + (ST.cal === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('')
            + '</select></div>' : '')
        + '</div><div class="fb">'
        + '<button class="dbtn g" id="rExport">⭳ 导出结果</button>'
        + '<button class="dbtn" id="rArchive">◫ 归档</button>'
        + '<button class="dbtn" id="rRuns">归档记录</button></div></div>'

        + '<div class="wrk res' + (t5 ? ' full' : '') + '">'
        + '<div><div class="lp" style="margin-bottom:10px"><div class="lh">'
        + (ST.tab === 't5' ? '算法与依据' : '主视图') + '<div class="tabs">'
        + tabViews().map(function (v) {
            return '<div class="tab' + (ST.vw === v.id ? ' on' : '') + '" data-v="' + v.id + '">'
              + esc(v.nm) + '</div>'; }).join('')
        + '</div></div><div class="lb">'
        + (S.views || []).map(function (v) {
            return '<div class="vw' + (ST.vw === v.id ? ' on' : '') + '" id="' + v.id + '"></div>'; }).join('')
        + '</div></div></div>'
        + (ST.tab === 't5' ? '</div>'
           : '<div class="lp"><div class="lh">计算结果<span class="r">读数</span></div>'
             + '<div class="lb" id="rd"></div></div></div>');
      return h;
    }

    /* 视图分流：「方法」「用途」「依据」这类讲算法与出处的，原本挤在结果数据的
       子页签里排第五第六，要点两层才看得到——改版前它本是页面上直接展开的一块
       「计算方法与数据出处」。现提为与结果数据平级的一页；结果类子页签只留结果。
       两页共用同一套容器与渲染，只是各自的子页签条列出不同的子集。            */
    // 子视图归属「算法与依据」页的判定。改名后必须同步——
    // 「方法」已改叫「算法说明」、「用途」改叫「应用说明」，旧正则匹配不到，
    // 会让整页变空。旧名一并保留，免得别处漏改。
    function isDocView(v) { return /算法说明|应用说明|方法|用途|依据|文献/.test(v.nm || ''); }
    function docViews() { return (S.views || []).filter(isDocView); }
    function resViews() { return (S.views || []).filter(function (v) { return !isDocView(v); }); }
    function tabViews() { return ST.tab === 't5' ? docViews() : resViews(); }

    function renderViews() {
      (S.views || []).forEach(function (v) {
        var e = q(v.id); if (!e) return;
        e.innerHTML = v.render(ctx(), ST.dim, ST.cal);
      });
      if (S.afterViews) S.afterViews(ctx(), ST.vw, ST.dim, ST.cal);
      var rd = q('rd');
      if (rd) {
        var rrows = [];
        try { rrows = S.readouts ? S.readouts(ctx()) : []; }
        catch (e) { if (window.console) console.warn('[lab-tool] readouts 异常', e); }
        rd.innerHTML = rrows.map(function (r) {
          if (r.sep) return '<div class="lgt">' + esc(r.sep) + '</div>';
          return '<div class="lmg"><div class="k">'
            + (r.c ? '<span class="sq" style="background:' + r.c + '"></span>' : '') + esc(r.k) + '</div>'
            + '<div class="v">' + r.v + (r.u ? '<u>' + esc(r.u) + '</u>' : '') + '</div>'
            + (r.d ? '<div class="d">' + r.d + '</div>' : '') + '</div>';
        }).join('');
      }
    }

    function bindT4() {
      if (!ST.RES) { var g2 = q('rGo2'); if (g2) g2.onclick = function () { go('t3'); doRun(); }; return; }
      q('rDim').onchange = function () { ST.dim = q('rDim').value; paint(); };
      var rc = q('rCal'); if (rc) rc.onchange = function () { ST.cal = rc.value; paint(); };
      q('rExport').onclick = function () {
        var rows = S.csvOf ? S.csvOf(ctx(), ST.dim, ST.cal) : null;
        if (!rows) { toast('本页未提供导出', 'warn'); return; }
        EXT.exportCSV((ST.caseRow ? ST.caseRow.name : S.title) + '_结果.csv', rows);
      };
      q('rArchive').onclick = function () {
        api('/api/lab/run/archive', {
          algo: S.algo, case_id: ST.caseId || 0,
          case_name: ST.caseRow ? ST.caseRow.name : '（未保存为方案）',
          ver: ST.caseRow ? ST.caseRow.ver : '', ms: ST.ms, ok: true,
          /* summary 在后端是一个自由 JSON 字段。除页面自报的摘要外，
             这里附带那一次实际用的参数（__params），归档记录里才可能「载入」回看——
             否则归档只剩几个数字，看得见却回不去。双下划线开头的键不参与摘要展示。 */
          summary: (function () {
            var o = {};
            try { o = S.summaryOf ? S.summaryOf(ctx()) : {}; } catch (e) { o = {}; }
            o.__params = ST.VAL; o.__case = ST.caseId || 0;
            return o;
          })()
        }).then(function (r) { toast('已归档 · 记录 #' + r.id); }).catch(fail);
      };
      q('rRuns').onclick = function () { openRuns(); };
      [].forEach.call(q('pane').querySelectorAll('.tabs .tab'), function (t) {
        t.onclick = function () {
          ST.vw = t.getAttribute('data-v');
          [].forEach.call(q('pane').querySelectorAll('.tabs .tab'), function (x) {
            x.classList.toggle('on', x === t); });
          (S.views || []).forEach(function (v) {
            var e = q(v.id); if (e) e.classList.toggle('on', v.id === ST.vw); });
          if (S.afterViews) S.afterViews(ctx(), ST.vw, ST.dim, ST.cal);
        };
      });
      renderViews();
    }

    var RUNS = {};   // 归档记录弹窗里按 id 取那一行，供「载入」回灌参数
    function openRuns() {
      q('mTit').textContent = '归档记录';
      api('/api/lab/runs?algo=' + encodeURIComponent(S.algo) + '&limit=50').then(function (r) {
        var h = '<table class="dt"><thead><tr><th style="width:52px">ID</th><th>配置</th>'
          + '<th style="width:104px">版本</th><th style="width:88px">耗时 ms</th>'
          + '<th>结果摘要</th><th style="width:150px">归档时间</th>'
          + '<th style="width:64px">操作</th></tr></thead><tbody>';
        if (!r.rows.length) h += '<tr><td colspan="7" style="padding:22px;color:var(--ink-3)">还没有归档记录。</td></tr>';
        r.rows.forEach(function (x) {
          var sum = x.summary || {};
          // 双下划线开头的是随档存下的参数等内部字段，不进摘要展示
          var sm = Object.keys(sum).filter(function (k) { return k.indexOf('__') !== 0; })
            .slice(0, 4).map(function (k) { return esc(k) + ' ' + esc(sum[k]); }).join('　');
          var can = !!(sum.__params);
          h += '<tr><td class="n">' + x.id + '</td><td class="l">' + esc(x.case_name) + '</td>'
            + '<td class="n">' + esc(x.ver) + '</td><td class="n">' + x.ms + '</td>'
            + '<td class="l" style="color:var(--ink-2)">' + sm + '</td>'
            + '<td class="n">' + esc(x.created) + '</td>'
            + '<td class="op">' + (can ? '<a data-load="' + x.id + '">载入</a>'
                : '<span style="color:var(--ink-3);font-size:11px">无参数</span>') + '</td></tr>';
        });
        RUNS = {}; r.rows.forEach(function (x) { RUNS[x.id] = x; });
        q('mBody').innerHTML = h + '</tbody></table>';
        [].forEach.call(q('mBody').querySelectorAll('a[data-load]'), function (a) {
          a.onclick = function () {
            var x = RUNS[a.getAttribute('data-load')]; if (!x) return;
            var pv = (x.summary || {}).__params || {};
            S.PARAMS.forEach(function (p) { if (pv[p.k] !== undefined) ST.VAL[p.k] = pv[p.k]; });
            ST.dirty = false; ST.RES = null; ST.run = 0;
            closeModal();
            toast('已载入归档 #' + x.id + ' 的参数，正在复算');
            go('t3'); doRun();
          };
        });
        openModal(function () { return true; });
      }).catch(fail);
    }

    /* ══ 底部状态条（方案 B）═════════════════════════════════ */
    function paintStat() {
      var e = q('lstat'); if (!e) return;
      var led = ST.running ? ' run' : (ST.RES ? '' : ' wn');
      var txt = ST.running ? '计算中' : (ST.RES ? '就绪' : '待计算');
      var h = '<div class="s"><i class="led' + led + '"></i>' + txt + '</div>'
        + '<div class="s">求解器 <span class="m">' + esc(S.solver || '—') + '</span></div>';
      // 「迭代」「残差」不是每个算法都有：迭代法才有迭代次数，数值解才有残差。
      // 标签由各页自己定（S.iterLabel / S.residLabel），没有的算法干脆不显示，
      // 别为了让状态条看着像工程软件就硬凑一个没有物理含义的数。
      if (ST.iters) h += '<div class="s">' + esc(S.iterLabel || '迭代')
        + ' <span class="m">' + ST.iters + '</span></div>';
      if (ST.resid != null) h += '<div class="s">' + esc(S.residLabel || '残差')
        + ' <span class="m">' + ST.resid + '</span></div>';
      if (ST.ms) h += '<div class="s">耗时 <span class="m">' + ST.ms + ' ms</span></div>';
      // 各页自己写的读数函数出错不能拖垮整页渲染：状态条少几格总比整个工作台白屏好
      try {
        (S.statusOf ? S.statusOf(ctx()) : []).forEach(function (x) {
          h += '<div class="s">' + esc(x.k) + ' <span class="m">' + x.v + '</span></div>';
        });
      } catch (e) {
        h += '<div class="s">状态 <span class="m">—</span></div>';
        if (window.console) console.warn('[lab-tool] statusOf 异常', e);
      }
      h += '<div class="s">数据基准 <span class="m">' + esc(S.anchor || '—') + '</span></div>';
      e.innerHTML = h;
    }

    /* ══ 渲染与流转 ══════════════════════════════════════════ */
    function paint() {
      var p = q('pane');
      if (ST.tab === 't1') { p.innerHTML = t1(); bindT1(); }
      else if (ST.tab === 't2') { p.innerHTML = t2(); bindT2(); }
      else if (ST.tab === 't3') { p.innerHTML = t3(); bindT3(); }
      else { p.innerHTML = t4(); bindT4(); }   // t4 与 t5 共用同一套渲染，按 ST.tab 分流子页签
      paintStat();
    }
    function refresh() { return loadList().then(paint).catch(fail); }
    function go(t) {
      ST.tab = t;
      // 两页各有自己的子视图集合，切过去时把当前子视图落到该页的第一项
      var vs = (t === 't5') ? docViews() : resViews();
      if (vs.length && !vs.some(function (v) { return v.id === ST.vw; })) ST.vw = vs[0].id;
      [].forEach.call(q('wtab').querySelectorAll('.t'), function (e) {
        e.classList.toggle('on', e.getAttribute('data-t') === t); });
      paint();
    }

    [].forEach.call(q('wtab').querySelectorAll('.t'), function (e) {
      e.onclick = function () { go(e.getAttribute('data-t')); };
    });
    q('icRefresh').onclick = function () { refresh().then(function () { toast('台账已刷新'); }); };
    q('icDense').onclick = function () {
      var r = document.getElementById('root');
      r.classList.toggle('dense');
      toast(r.classList.contains('dense') ? '已切到紧凑视图' : '已恢复常规视图');
    };
    window.addEventListener('resize', function () { if (S.onResize) S.onResize(); });

    /* 首次装载：把页面自带的预置算例灌进台账（只在该 algo 一条都没有时生效） */
    api('/api/lab/seed', { algo: S.algo, groups: (S.seed || {}).groups || [], cases: (S.seed || {}).cases || [] })
      .then(function () { return loadList(); })
      .then(function () {
        // 台账里有算例就默认选中第一条，避免一进来"未选择算例"
        if (!ST.caseId && ST.list.rows.length) return pickCase(ST.list.rows[ST.list.rows.length - 1].id);
        paint();
      })
      .then(function () { try { restoreLast(); } catch (e) {} })
      .catch(function (e) {
        fail(e);
        paint();
      });

    return { ST: ST, go: go, refresh: refresh, run: function () { return doRun(); }, ctx: ctx };
  }

  return { mount: mount, f: f, esc: esc, api: api, toast: toast,
           pct: pct, pad: pad, CL: CL, iotb: iotb, chktb: chktb,
           blk: blk, doc: doc, why: why, note: note, sec: sec };
})();
