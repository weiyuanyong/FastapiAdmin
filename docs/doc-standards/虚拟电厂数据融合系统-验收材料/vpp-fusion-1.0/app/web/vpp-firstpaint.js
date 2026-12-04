/* ============================================================
   vpp-firstpaint.js —— 首屏骨架
   ------------------------------------------------------------
   解决的问题:各页面都是「先用页面内置的回落数据渲染一遍,VPP.ready 探活通过后
   再拿后端数据重渲染一遍」。实测(线上 8.80)首屏在 ~310~860ms 画出回落值,
   ~500~1170ms 整屏 KPI 一起跳变,而且两组值量级差得很远
   (省级负荷总览:5,128,400 户 → 3,561 户;研判工作台还会跳两次
   847.30 → 902.10 → 745.44),看起来就是"卡一下、数字全变了"。

   做法:页面结构(卡片、面板、标题、图表框、按钮)照常立刻显示,只把「数据位」
   ——数字、图表画布、表格行、AI 解读正文——盖成骨架条,等首屏这批请求落地后
   一次性揭开。于是第一眼就有完整版面,读到的第一个数就是后端数据。

   「数据位」怎么认(规则来自离线/在线两次快照的逐元素文本比对):
     · 硬性:canvas / svg / tbody / AI 解读正文 / 标签胶囊 —— 整块盖掉;
     · 启发:元素自身的直接文本含数字且不超过 32 字 —— 盖掉。
       长句(说明性 note 正文)不盖,里面的 <b> 数值各自成叶子会被盖到;
       按钮、分段控件、分页器、面板标题、序号等结构性容器整棵排除。
   漏网的位置只是"照旧会跳一下",不会比改造前更差。

   三条退路保证不会把数据一直盖着:
     · 后端探活失败(离线/file:// 打开)→ 立刻揭开,回落数据照旧可用;
     · 页面根本没发请求 → 探活返回后 500ms 揭开;
     · 请求挂住或脚本抛异常 → 3.2s 硬上限 / error 事件强制揭开。

   顺带把探活提前:本脚本在 <head> 就发出 /api/sim/health(约 50ms),
   vpp-api.js 复用这个 promise(window.__VPP_HEALTH),不必等它自己加载到
   body 里才开始探(实测那时已经 320ms 了),整条链路提前约 250ms。
   ============================================================ */
(function () {
  'use strict';
  var CAP = 3200;   /* 硬上限:无论如何到点揭开 */
  var QUIET = 140;  /* 静默窗口:最后一个请求落地后再等这么久,接住链式调用的下一发 */
  var GRACE = 500;  /* 探活通过后,页面迟迟不发请求就别等了 */
  var MAXLEN = 32;  /* 自身文本超过这么长就当说明文字,不当数据位 */

  var de = document.documentElement;
  var revealed = false, pending = 0, started = false, quietT = null, capT = null, capT2 = null, mo = null;
  var gen = 0;
  var mos = [];

  /* 本脚本自己那一发探活不能进计数(否则它一回来静默窗口就到点,页面还没开始取数就被放行);
     所以先把原始 fetch 抓在手上,后面即使包了 window.fetch 也不影响它。 */
  var RAWFETCH = (typeof window.fetch === 'function') ? window.fetch.bind(window) : null;

  /* 两个开关写在自己的 <script> 标签上:
       data-watch-fetch="1"  —— 这页不走 VPP.api(指挥大屏用的是 dashboard-real.js 里的裸 fetch),改为盯 fetch;
       data-mask="#kpibar,.main" —— 要盖的区域不止一个(大屏的 KPI 条在 .main 外面,是它的兄弟节点)。 */
  var ME = null;
  try { ME = document.currentScript || document.querySelector('script[src*="vpp-firstpaint"]'); } catch (e) {}
  var WATCH_FETCH = !!(ME && ME.getAttribute('data-watch-fetch'));
  var MASK_SEL = (ME && ME.getAttribute('data-mask')) || '';
  /* data-hard=".rolllist" —— 整块都是数据、但里面不含数字的区域(大屏的实名榜是公司名+方案名),
     启发式(靠"有没有数字")认不出来,页面自己点名。 */
  var HARD_SEL = (ME && ME.getAttribute('data-hard')) || '';   /* 代次:每次重新盖上 +1,上一批还在飞的请求回来时按代次作废,不会把新一轮提前放行 */

  /* ── ① 注入骨架样式。必须同步执行,晚于首帧就白盖了 ── */
  try {
    var st = document.createElement('style');
    st.id = 'vpp-fp-style';
    st.textContent =
      /* 数据位:文字透明 + 一条流光骨架条,元素自身的盒子尺寸不动,版面不跳 */
      /* 类名重复两遍纯粹为了权重:theme-light.css 里有 body.light .kpi .val{color:#0F2238!important}
         这类 (0,2,1) 的规则,单个 .vpp-sk 是 (0,2,0) 会被它压过去,数字就照样显形。
         再加一道 -webkit-text-fill-color 兜底 —— 它比 color 更靠后决定字面颜色,全站没人用。 */
      'html.vpp-fp .vpp-sk.vpp-sk{color:transparent!important;-webkit-text-fill-color:transparent!important;border-radius:5px;' +
      'background-image:linear-gradient(90deg,rgba(125,145,175,.10) 25%,rgba(125,145,175,.24) 37%,rgba(125,145,175,.10) 63%)!important;' +
      'background-size:400% 100%;background-clip:border-box!important;-webkit-background-clip:border-box!important;' +
      'animation:vppsk 1.25s ease-in-out infinite}' +
      'html.vpp-fp .vpp-sk.vpp-sk *{color:transparent!important;-webkit-text-fill-color:transparent!important;background-image:none!important;border-color:transparent!important}' +
      /* 画布/矢量图:整块隐掉,外框留一层同款流光,面板高度不变 */
      'html.vpp-fp .vpp-sk-off{opacity:0!important}' +
      'html.vpp-fp .vpp-sk-box{border-radius:8px;' +
      'background-image:linear-gradient(90deg,rgba(125,145,175,.07) 25%,rgba(125,145,175,.16) 37%,rgba(125,145,175,.07) 63%)!important;' +
      'background-size:400% 100%;animation:vppsk 1.25s ease-in-out infinite}' +
      '@keyframes vppsk{0%{background-position:100% 50%}100%{background-position:0 50%}}';
    (document.head || de).appendChild(st);
    de.className += (de.className ? ' ' : '') + 'vpp-fp';
  } catch (e) { return; }  /* 连样式都插不进去就别拦了,维持原行为 */

  /* ── ② 认数据位 ── */
  var HARD = 'canvas,svg,tbody,.intp-h,.intp-t,.intp-v,.tag-pill';
  if (HARD_SEL) HARD += ',' + HARD_SEL;
  var FILL = '[style*="width:"]';
  var SKIP_TAG = { BUTTON: 1, TH: 1, THEAD: 1, LABEL: 1, INPUT: 1, SELECT: 1, OPTION: 1, SCRIPT: 1, STYLE: 1 };
  /* 这些整棵放过:分段控件(seg)、页头(pagehd)、面板标题与英文副标(t / en)、
     页签、面板breadcrumb、AI 解读的序号 —— 全站查过,都是写死的结构文案。
     注意放过的是 .ph 里的 .t/.en,不是整个 .ph:面板头上还挂着 .tag/.gain/.muted
     这类随数据变的小字(如「共 25 个行业」「15min ↓5.3pp」「展示 1–12 / 共 48 户」)。
     分页器也不放过:总条数/页数本身就随数据变。 */
  var SKIP_CLS = /(^|\s)(seg|pagehd|tabs|tab|crumb|intp-no|t|en|vpp-sk)(\s|$)/;

  function roots() {
    if (MASK_SEL) {
      var a = [];
      MASK_SEL.split(',').forEach(function (sel) {
        sel = sel.replace(/^\s+|\s+$/g, ''); if (!sel) return;
        var e = null; try { e = document.querySelector(sel); } catch (x) {}
        if (e) a.push(e);
      });
      return a;
    }
    var m = document.getElementById('main') || document.querySelector('.main');
    return m ? [m] : [];
  }

  function excluded(el, top) {
    for (var p = el; p && p !== top; p = p.parentNode) {
      if (p.nodeType !== 1) return true;
      if (SKIP_TAG[p.tagName]) return true;
      var c = (typeof p.className === 'string') ? p.className : '';
      if (c && SKIP_CLS.test(c)) return true;
    }
    return false;
  }

  function ownText(el) {
    var s = '';
    for (var i = 0; i < el.childNodes.length; i++) {
      var n = el.childNodes[i];
      if (n.nodeType === 3) s += n.nodeValue;
    }
    return s.replace(/\s+/g, ' ').trim();
  }

  function isVec(el) { var t = el.tagName; return t === 'CANVAS' || t === 'svg' || t === 'SVG'; }

  /* 数据条:宽度写在行内 style 上、本身不含文字的填充块(排行条、占比条、进度条、堆叠条)。
     宽度是数据算出来的 —— 静态宽度都写在 CSS 里,不会出现在 style 属性上 ——
     不隐掉就会先按回落数据画一版长度,真值到了再抽动一下。 */
  function hideFill(el) {
    var cur = el.getAttribute('class') || '';
    if (/\bvpp-sk-off\b/.test(cur)) return;
    if ((el.textContent || '').trim()) return;   /* 里面有字的不是填充条,是布局 */
    el.setAttribute('class', (cur + ' vpp-sk-off').trim());
  }

  function mark(el, top) {
    if (!el || el.nodeType !== 1) return;
    if (isVec(el)) {
      var cur = el.getAttribute('class') || '';
      if (/\bvpp-sk-off\b/.test(cur)) return;
      if (excluded(el, top)) return;
      el.setAttribute('class', (cur + ' vpp-sk-off').trim());
      var box = el.parentNode;   /* 外框补一层淡流光,面板不至于空成一块 */
      if (box && box.nodeType === 1 && typeof box.className === 'string' && !/\bvpp-sk-box\b/.test(box.className))
        box.className = (box.className + ' vpp-sk-box').trim();
      return;
    }
    if (typeof el.className !== 'string' || /\bvpp-sk\b/.test(el.className)) return;
    if (excluded(el, top)) return;
    var t = ownText(el);
    if (!t || t.length > MAXLEN || !/[0-9]/.test(t)) return;
    el.className = (el.className + ' vpp-sk').trim();
  }

  function hard(el, top) {   /* 硬性数据位:不看有没有数字,整块盖 */
    if (!el || el.nodeType !== 1) return;
    if (isVec(el)) { mark(el, top); return; }
    if (typeof el.className !== 'string' || /\bvpp-sk\b/.test(el.className)) return;
    if (excluded(el, top)) return;
    el.className = (el.className + ' vpp-sk').trim();
  }

  function maskTree(node, top) {
    if (!node || node.nodeType !== 1) return;
    try {
      if (node.matches && node.matches(HARD)) hard(node, top);
      var hs = node.querySelectorAll ? node.querySelectorAll(HARD) : [];
      for (var i = 0; i < hs.length; i++) hard(hs[i], top);
      if (node.matches && node.matches(FILL)) hideFill(node);
      var fs = node.querySelectorAll ? node.querySelectorAll(FILL) : [];
      for (var k = 0; k < fs.length; k++) hideFill(fs[k]);
    } catch (e) {}
    mark(node, top);
    var all = node.querySelectorAll ? node.querySelectorAll('*') : [];
    for (var j = 0; j < all.length; j++) mark(all[j], top);
  }

  function maskAll() {
    if (revealed) return;
    roots().forEach(function (top) { maskTree(top, top); });
  }

  /* 盖的动作要一直持续到揭开为止,不能只在 DOMContentLoaded 盖一次:
     ① 探活提前后,不少页面在 DOMContentLoaded 之前就已经把请求发出去了,只盖一次会整个错过;
     ② 回落数据有的挂在 load / setTimeout 里,画得比 DOMContentLoaded 晚;
     ③ 表格、排行这类是整块 innerHTML 重建的,重建出来的新节点得重新盖上。
     期间到货的真值也会被盖住 —— 无所谓,揭开是一次性的,盖过头不会漏出旧值。 */
  var observed = [];
  function watch() {
    if (!window.MutationObserver) return;
    roots().forEach(function (top) {
      if (observed.indexOf(top) >= 0) return;   /* 逐个根挂,别因为已经挂过一个就把后出现的那个漏掉 */
      observed.push(top);
      var m = new MutationObserver(function (recs) {
        if (revealed) { stopWatch(); return; }
        for (var i = 0; i < recs.length; i++) {
          var r = recs[i];
          if (r.type === 'characterData') { mark(r.target.parentNode, top); continue; }
          var ad = r.addedNodes;
          for (var j = 0; j < ad.length; j++) {
            if (ad[j].nodeType === 1) maskTree(ad[j], top);
            else if (ad[j].nodeType === 3) mark(ad[j].parentNode, top);   /* innerHTML 重写只塞文本节点的情形 */
          }
        }
      });
      m.observe(top, { childList: true, subtree: true, characterData: true });
      mos.push(m);
    });
  }
  function stopWatch() { while (mos.length) { try { mos.pop().disconnect(); } catch (e) {} } observed.length = 0; }

  /* main 一出现就立刻盖 + 挂观察器,越早越好(<head> 里就开始等) */
  /* 要盖的区域是边解析边出现的:大屏的 #kpibar 先出来、.main 后出来。
     原来只要凑到一个就收工,结果 .main 一直到 DOMContentLoaded 才被盖上 ——
     那之前 KPI 数字已经在用内置数据滚动了。改成:每一帧都把新出现的根补盖上,
     直到配置的几个根全部就位(或 1.2s 兜底),之后交给各自的 MutationObserver。 */
  var WANT = MASK_SEL ? MASK_SEL.split(',').filter(function (x) { return x.replace(/^\s+|\s+$/g, ''); }).length : 1;
  var waitT0 = (window.performance && performance.now) ? performance.now() : Date.now();
  (function waitRoot() {
    if (revealed) return;
    var n = roots().length;
    if (n) { maskAll(); watch(); }
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    if (n >= WANT || now - waitT0 > 1200) return;
    if (window.requestAnimationFrame) requestAnimationFrame(waitRoot); else setTimeout(waitRoot, 16);
  })();
  function boot() { maskAll(); watch(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.addEventListener('load', boot);

  /* ── ③ 揭开。任何一条退路走到这里都只生效一次 ── */
  function reveal(why) {
    if (revealed) return;
    revealed = true;
    stopWatch();
    if (capT) { clearTimeout(capT); capT = null; }
    if (quietT) { clearTimeout(quietT); quietT = null; }
    window.__VPP_FP = why;   /* 排查用:控制台看一眼是哪条路径放行的、第几毫秒放的 */
    window.__VPP_FP_T = Math.round(performance.now());
    de.className = de.className.replace(/\s*\bvpp-fp\b/, '');   /* 骨架规则都挂在 html.vpp-fp 下,摘掉即全部失效 */
    if (capT2) { clearTimeout(capT2); capT2 = null; }
    setTimeout(function () {   /* 顺手把标记类清掉,别留在 DOM 里干扰以后排查 */
      roots().forEach(function (top) {
        var els = top.querySelectorAll('.vpp-sk,.vpp-sk-off,.vpp-sk-box');
        for (var i = 0; i < els.length; i++) {
          var c = els[i].getAttribute('class') || '';
          els[i].setAttribute('class', c.replace(/\s*\bvpp-sk(-off|-box)?\b/g, '').trim());
        }
      });
    }, 0);
  }
  capT = setTimeout(function () { reveal('超时'); }, CAP);
  window.addEventListener('error', function () { reveal('页面异常'); });
  window.addEventListener('pagehide', function () { reveal('离开'); });

  /* 重新盖上。给"页面内切换"用:切区县/切地市/点刷新时,页面会先拿内置回落数据重画一遍
     再去请求后端(区县页实测 186,400 户 → 43 户,405ms 一跳),调用方在重画之前调一次
     VPP.FP.hold(),这一轮就跟首屏一样先骨架、拿到数据再显。
     没有后端(离线)时页面根本不会发请求,靠 GRACE 兜底,500ms 后照常显回落数据。 */
  function hold() {
    gen++;                       /* 上一批请求的回调就此作废 */
    revealed = false; started = false; pending = 0;
    if (quietT) { clearTimeout(quietT); quietT = null; }
    if (capT) clearTimeout(capT);
    capT = setTimeout(function () { reveal('超时'); }, CAP);
    if (de.className.indexOf('vpp-fp') < 0) de.className += (de.className ? ' ' : '') + 'vpp-fp';
    maskAll(); watch();
    var g = gen;
    setTimeout(function () { if (g === gen && !started && pending <= 0) reveal('本轮不取数'); }, GRACE);
  }
  window.VPP = window.VPP || {};
  window.VPP.FP = { hold: hold, reveal: reveal };
  window.VPP_REVEAL = reveal;   /* 给个手动出口 */

  function settled() {
    if (quietT) clearTimeout(quietT);
    quietT = setTimeout(function () { if (pending <= 0) reveal('数据到位'); }, QUIET);
  }

  /* ── ④ 数首屏这批请求。用属性 setter 挂钩,保证比 vpp-api.js 赋值早,一发不漏 ── */
  function wrap(fn) {
    return function () {
      var g = gen, counted = !revealed;
      if (counted) { started = true; pending++; }
      var done = function () { if (g !== gen) return; pending--; settled(); };   /* 跨代的回调直接丢掉 */
      var p;
      try { p = fn.apply(this, arguments); }
      catch (err) { if (counted) done(); throw err; }
      if (counted) {
        if (p && typeof p.then === 'function') p.then(done, done);
        else done();
      }
      return p;
    };
  }

  /* 盯裸 fetch:只数打到接口(/api/)和数据文件(.json,大屏的地图边界)的那些,
     静态资源不算。自家探活走 RAWFETCH,不经这里。 */
  if (WATCH_FETCH && typeof window.fetch === 'function') {
    var _origFetch = window.fetch, _countedFetch = wrap(_origFetch);
    window.fetch = function (u) {
      var url = '';
      try { url = (typeof u === 'string') ? u : ((u && u.url) || ''); } catch (e) {}
      if (!revealed && /\/api\/|\.json($|\?)/.test(url)) return _countedFetch.apply(this, arguments);
      return _origFetch.apply(this, arguments);
    };
    /* 这类页面没有 VPP.ready 可等,自己兜一道:迟迟没发请求就别盖着了 */
    capT2 = setTimeout(function () { if (!started && pending <= 0) reveal('本页不取数'); }, 1500);
  }

  window.VPP = window.VPP || {};   /* vpp-api.js 用的是 window.VPP = window.VPP || {},对象身份会保留 */
  try {
    var _api = null;
    Object.defineProperty(window.VPP, 'api', {
      configurable: true, enumerable: true,
      get: function () { return _api; },
      set: function (v) { _api = (typeof v === 'function') ? wrap(v) : v; }
    });
    var _ready = null;
    Object.defineProperty(window.VPP, 'ready', {
      configurable: true, enumerable: true,
      get: function () { return _ready; },
      set: function (v) {
        _ready = v;
        /* 这个 then 在 vpp-api.js 赋值的瞬间注册,一定排在各页面自己的 then 之前,
           所以下面判断 started 时,页面该发的请求已经发出去了(同步发起的那批)。 */
        if (v && typeof v.then === 'function') v.then(function (live) {
          if (!live) { reveal('无后端'); return; }
          setTimeout(function () { if (!started && pending <= 0) reveal('本页不取数'); }, GRACE);
        }, function () { reveal('探活失败'); });
      }
    });
  } catch (e) { reveal('挂钩失败'); }

  /* ── ⑤ 探活提前:在 head 就发出去,vpp-api.js 直接复用 ── */
  try {
    var desktop = !!(window.__TAURI__ && window.__TAURI__.core) ||
                  location.protocol === 'tauri:' || location.hostname === 'tauri.localhost';
    if (!desktop && (location.protocol === 'http:' || location.protocol === 'https:')) {
      if (!window.VPP_API_BASE) {   /* 与 vpp-api.js 同一套算法,两边取到的 base 必须一致 */
        window.VPP_API_BASE = location.pathname.match(/^\/(vpp[\w-]*)\//)
          ? ('/' + location.pathname.split('/')[1]) : '';
      }
      if (RAWFETCH) window.__VPP_HEALTH = RAWFETCH(window.VPP_API_BASE + '/api/sim/health')
        .then(function (r) { return r.ok; })['catch'](function () { return false; });
    }
  } catch (e) {}
})();
