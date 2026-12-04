/* auth-guard.js —— VPP 重设计前端 · 全局 401 优雅降级 + 登录守卫
 * 用法:① 放进 /opt/vpp_redesign/app/  ② 各页 <head> 里 <script src="auth-guard.js"></script>(在其它脚本之前)
 *        或直接把本 IIFE 并入 vpp-shell.js 顶部。
 * 作用:任何 /api/ 调用返回 401(未登录/过期),不再静默空白,而是轻提示后跳 login.html?redirect=本页;
 *        登录成功(login.html 已实现 set-cookie + localStorage)后跳回原页,数据即正常加载。
 * 后端鉴权:浏览器走 cookie vpp_auth(同源 /api/ 自动带);本守卫只补"401→登录"的闭环,不改后端。
 */
/* ── 入口登录守卫 ──────────────────────────────────────────────────
   放在 <head> 同步执行:未登录时在页面开始渲染之前就跳走,不会先闪一下内容。
   判定只看本地凭据(localStorage.vpp_auth 或 cookie vpp_auth),不打后端 ——
   "有没有登录过"是本地事实,拿它做判定才确定、才不依赖后端可达性。
   与下面 401 拦截的区别:那条是浏览过程中接口报 401 时的二次确认(后端不通
   一律不跳,免得把人锁在登录页);这条是入口门禁,无凭据即拦。          */
(function () {
  var EXEMPT = ['login.html', 'dashboard-screen.html', 'extra__extra-main.html'];
  window.__vppGate = function () {
    if (window.__vppGateDone) return; window.__vppGateDone = true;
    var page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    if (EXEMPT.indexOf(page) >= 0) return;
    var t = '';
    try { t = localStorage.getItem('vpp_auth') || ''; } catch (_) {}
    if (!t) { var m = document.cookie.match(/vpp_auth=([^;]+)/); if (m) t = m[1]; }
    if (t) return;                                   // 有凭据 → 放行
    var here = (location.pathname.split('/').pop() || 'index.html') + location.search;
    location.replace('login.html?redirect=' + encodeURIComponent(here));
  };
  window.__vppGate();
})();

(function () {
  function curPage() {
    return encodeURIComponent(location.pathname.split('/').pop() + location.search);
  }
  function token() {
    var t = ''; try { t = localStorage.getItem('vpp_auth') || ''; } catch (_) {}
    if (!t) { var m = document.cookie.match(/vpp_auth=([^;]+)/); if (m) t = m[1]; }
    return t;
  }
  /* 原实现:任何 /api/ 返回 401 立刻跳登录页。问题是单个接口鉴权配置不对、
     令牌只对部分接口失效、甚至反代把错误码改写成 401,都会把正在浏览的用户
     踢走 —— 这就是"有些页面会突然提示没登录"的来源。
     改为二次确认:先探一次 /api/whoami,只有它也判定未登录才跳;
     接口不通、5xx、超时一律不跳(那不是"未登录",跳过去也登不上)。      */
  var probing = false;
  function toLogin() {
    if (/login\.html/.test(location.pathname)) return;       // 登录页自身不跳
    if (window.__authRedirecting || probing) return;
    probing = true;
    var done = false, timer = setTimeout(function () { done = true; probing = false; }, 2500);
    function go() {
      if (window.__authRedirecting) return; window.__authRedirecting = true;
      try { if (typeof window.toast === 'function') toast('登录已过期,正在跳转登录…'); } catch (_) {}
      setTimeout(function () { location.replace('login.html?redirect=' + curPage()); }, 600);
    }
    if (!window.fetch) { probing = false; return; }
    fetch((window.VPP_API_BASE||'')+'/api/whoami', { credentials: 'same-origin' })
      .then(function (r) {
        if (done) return; clearTimeout(timer); probing = false;
        if (r.status === 401 || r.status === 403) { go(); return; }   // 确实未登录
        if (r.ok) return;                                             // 会话有效:那条 401 是接口自身问题
        /* 其它状态码:后端异常,不作未登录处理 */
      })
      ['catch'](function () { clearTimeout(timer); probing = false; /* 不可达:不跳 */ });
  }

  // 拦截 fetch
  if (window.fetch) {
    var _f = window.fetch.bind(window);
    window.fetch = function (input, init) {
      return _f(input, init).then(function (r) {
        try {
          var u = (typeof input === 'string') ? input : (input && input.url) || '';
          if (r && r.status === 401 && u.indexOf('/api/') >= 0) toLogin();
        } catch (_) {}
        return r;
      });
    };
  }
  // 兜底拦截 XMLHttpRequest(若有页面用 XHR)
  if (window.XMLHttpRequest) {
    var _open = XMLHttpRequest.prototype.open, _send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (m, url) { this.__url = url || ''; return _open.apply(this, arguments); };
    XMLHttpRequest.prototype.send = function () {
      this.addEventListener('load', function () {
        try { if (this.status === 401 && String(this.__url).indexOf('/api/') >= 0) toLogin(); } catch (_) {}
      });
      return _send.apply(this, arguments);
    };
  }
})();
