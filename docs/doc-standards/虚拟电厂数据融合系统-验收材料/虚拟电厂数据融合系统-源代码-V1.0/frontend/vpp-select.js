/* ============================================================
   vpp-select.js —— 给 <select class="fsel"> 换一个自绘的展开面板
   ------------------------------------------------------------
   原生 <select> 点开后的那一片列表是浏览器/操作系统画的:深色主题下依旧是系统的浅色列表,
   字号、行高、圆角、阴影都跟站内对不上,也没有选中态标记。CSS 管不到它
   (只有 option 的底色/字色在部分平台勉强生效,面板本身的边框圆角阴影一概改不了)。

   做法:原生 <select> 原样留在 DOM 里 —— 它仍是数据源、仍是真正的焦点目标,
   页面里的 sel.value / sel.options / onchange / dispatchEvent('change') 全都照旧可用,
   一行业务代码都不用改。这里只拦掉"展开"这一下,改成自己画的面板:
     · mousedown 上 preventDefault 掉系统面板,弹自绘面板;
     · 键盘 ↑↓ / Enter / Space / Alt+↓ 也走自绘面板(否则原生会直接改值,不给选的机会);
     · 选中后写回 selectedIndex 并派发 change 事件,与原生行为一致。

   面板挂在 <body> 上(position:fixed):站内 .panel 是 overflow:hidden 的,
   挂在原地会被裁掉。空间不够时自动向上翻。

   事件用委托挂在 document 上,所以运行时才塞进来的 <select>(地市清单、行业清单都是
   接口回来后 innerHTML 重建的)不需要额外初始化,面板每次打开现读 options,永远是最新的。
   ============================================================ */
(function () {
  'use strict';
  if (window.__VPP_SEL) return;
  window.__VPP_SEL = true;

  var MATCH = 'select.fsel';
  var pop = null, host = null, act = -1;

  /* ── 样式:全部走 CSS 变量,深浅两套主题自动跟随;字面值只作变量缺失时的兜底 ── */
  function ensureCss() {
    if (document.getElementById('vpp-sel-css')) return;
    var st = document.createElement('style');
    st.id = 'vpp-sel-css';
    st.textContent =
      '.vsel-pop{position:fixed;z-index:1400;box-sizing:border-box;max-height:288px;overflow-y:auto;overflow-x:hidden;' +
      'background:var(--bg-2,#0A1424);border:1px solid var(--bd,rgba(140,170,225,.14));border-radius:11px;' +
      'box-shadow:0 16px 38px rgba(0,0,0,.34);padding:5px;font-size:12.5px;line-height:1.25;' +
      'font-family:inherit;color:var(--ink,#E9F1F9);animation:vselin .13s ease}' +
      '@keyframes vselin{from{opacity:0;transform:translateY(-5px)}to{opacity:1;transform:none}}' +
      '.vsel-pop .vsel-o{display:flex;align-items:center;gap:7px;padding:7px 9px;border-radius:7px;' +
      'cursor:pointer;white-space:nowrap;color:var(--ink-2,#93A6C4)}' +
      '.vsel-pop .vsel-o .tk{flex:0 0 11px;width:11px;text-align:center;opacity:0;color:var(--cyan,#38BDF8)}' +
      '.vsel-pop .vsel-o.on{color:var(--cyan,#38BDF8);font-weight:600}' +
      '.vsel-pop .vsel-o.on .tk{opacity:1}' +
      '.vsel-pop .vsel-o.act{background:rgba(56,189,248,.13);color:var(--ink,#E9F1F9)}' +
      '.vsel-pop .vsel-o.act.on{color:var(--cyan,#38BDF8)}' +
      '.vsel-pop .vsel-o[data-dis="1"]{opacity:.42;cursor:not-allowed}' +
      /* 面板自己的滚动条:系统默认那条在深色面板上是一道亮白,很跳 */
      '.vsel-pop::-webkit-scrollbar{width:8px}' +
      '.vsel-pop::-webkit-scrollbar-thumb{background:var(--bd,rgba(140,170,225,.14));border-radius:8px;' +
      'border:2px solid transparent;background-clip:content-box}' +
      '.vsel-pop::-webkit-scrollbar-track{background:transparent}' +
      /* 浅色板上 .34 的黑影太重,压得面板发脏 */
      'body.light .vsel-pop{box-shadow:0 12px 30px rgba(15,34,56,.14),0 2px 8px rgba(15,34,56,.06)}';
    (document.head || document.documentElement).appendChild(st);
  }

  function close(refocus) {
    if (!pop) return;
    if (pop.parentNode) pop.parentNode.removeChild(pop);
    var h = host;
    pop = null; host = null; act = -1;
    if (h) { h.removeAttribute('aria-expanded'); if (refocus) { try { h.focus(); } catch (e) {} } }
  }

  function anchor() {   /* 面板挂在整个胶囊下面,而不是 <select> 那一小段 —— 挂在 select 上会从「地市」右边才开始,看着是歪的 */
    return (host && host.closest && host.closest('.fld')) || host;
  }
  function place() {
    if (!pop || !host) return;
    var r = anchor().getBoundingClientRect();
    /* 面板不窄于触发它的那个框,免得选项挤成两行;上限给到视口宽度减一点边距 */
    pop.style.minWidth = Math.round(r.width) + 'px';
    pop.style.maxWidth = Math.max(160, Math.round(window.innerWidth - 24)) + 'px';
    pop.style.left = '0px'; pop.style.top = '0px';
    var pw = pop.offsetWidth, ph = pop.offsetHeight;
    var left = Math.min(Math.max(8, r.left), window.innerWidth - pw - 8);
    var below = window.innerHeight - r.bottom - 10, above = r.top - 10;
    var top;
    if (ph <= below || below >= above) { top = r.bottom + 5; pop.style.maxHeight = Math.min(288, Math.max(96, below)) + 'px'; }
    else { pop.style.maxHeight = Math.min(288, Math.max(96, above)) + 'px'; top = Math.max(8, r.top - pop.offsetHeight - 5); }
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
  }

  function setAct(i, scroll) {
    if (!pop) return;
    var items = pop.querySelectorAll('.vsel-o');
    if (!items.length) return;
    if (act >= 0 && items[act]) items[act].classList.remove('act');
    act = Math.max(0, Math.min(items.length - 1, i));
    items[act].classList.add('act');
    if (scroll !== false) {
      var it = items[act], t = it.offsetTop, b = t + it.offsetHeight;
      if (t < pop.scrollTop) pop.scrollTop = t - 4;
      else if (b > pop.scrollTop + pop.clientHeight) pop.scrollTop = b - pop.clientHeight + 4;
    }
  }

  function commit(i) {
    if (!host) return;
    var sel = host;                       /* close() 会把 host 置空,派发事件前先把引用拿在手上 */
    var o = sel.options[i];
    if (!o || o.disabled) return;
    var changed = sel.selectedIndex !== i;
    sel.selectedIndex = i;
    close(true);
    if (changed) {
      /* 与原生一致:先 input 后 change,两个都冒泡(页面里既有 onchange 也有 addEventListener) */
      try { sel.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
      try { sel.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    }
  }

  function open(sel) {
    ensureCss();
    close(false);
    if (sel.disabled || !sel.options.length) return;
    host = sel;
    pop = document.createElement('div');
    pop.className = 'vsel-pop';
    pop.setAttribute('role', 'listbox');
    var html = '';
    for (var i = 0; i < sel.options.length; i++) {
      var o = sel.options[i];
      var txt = String(o.textContent == null ? '' : o.textContent);
      txt = txt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      html += '<div class="vsel-o' + (i === sel.selectedIndex ? ' on' : '') + '" role="option" data-i="' + i +
              (o.disabled ? '" data-dis="1' : '') + '" aria-selected="' + (i === sel.selectedIndex) + '">' +
              '<span class="tk">✓</span><span>' + txt + '</span></div>';
    }
    pop.innerHTML = html;
    document.body.appendChild(pop);
    sel.setAttribute('aria-expanded', 'true');
    place();
    setAct(sel.selectedIndex < 0 ? 0 : sel.selectedIndex);

    pop.addEventListener('mousedown', function (e) { e.preventDefault(); e.stopPropagation(); });  /* 别让 select 失焦 */
    pop.addEventListener('click', function (e) {
      var it = e.target.closest ? e.target.closest('.vsel-o') : null;
      if (!it) return;
      commit(+it.getAttribute('data-i'));
    });
    pop.addEventListener('mousemove', function (e) {
      var it = e.target.closest ? e.target.closest('.vsel-o') : null;
      if (it) setAct(+it.getAttribute('data-i'), false);
    });
  }

  /* ── 拦掉系统面板 ── */
  document.addEventListener('mousedown', function (e) {
    var t = e.target;
    if (t && t.matches && t.matches(MATCH)) {
      e.preventDefault();                       /* 关键:阻掉浏览器自己的展开 */
      if (pop && host === t) { close(true); return; }
      try { t.focus(); } catch (err) {}
      open(t);
      return;
    }
    if (pop && (!t || !pop.contains(t))) close(false);
  }, true);

  document.addEventListener('keydown', function (e) {
    var a = document.activeElement;
    var onSel = a && a.matches && a.matches(MATCH);
    if (pop) {
      var items = pop.querySelectorAll('.vsel-o');
      if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); setAct(act + 1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setAct(act - 1); return; }
      if (e.key === 'Home') { e.preventDefault(); setAct(0); return; }
      if (e.key === 'End') { e.preventDefault(); setAct(items.length - 1); return; }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); commit(act); return; }
      if (e.key === 'Tab') { close(false); return; }
      return;
    }
    if (!onSel) return;
    /* 闭合状态下这几个键原生会直接改值(不给"看一眼再选"的机会),统一改成打开面板 */
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault(); open(a);
    }
  }, true);

  /* 页面一滚/一缩,面板就跟不上触发框了 —— 直接关掉,比错位强 */
  window.addEventListener('scroll', function () { if (pop) close(false); }, true);
  window.addEventListener('resize', function () { if (pop) close(false); });
  window.addEventListener('blur', function () { if (pop) close(false); });
  window.addEventListener('pagehide', function () { if (pop) close(false); });
})();
