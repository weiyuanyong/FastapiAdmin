/* 登录守卫：未登录跳 login.html。免登录白名单：登录页 / 数据大屏 / 功能扩展(投屏)。
   置于各页 <head> 顶部尽早执行，避免受保护页闪现。 */
(function () {
  var page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  var EXEMPT = ['login.html', 'dashboard__dashboard-main.html', 'extra__extra-main.html'];
  if (EXEMPT.indexOf(page) >= 0) return;
  var tok = '';
  try { tok = localStorage.getItem('vpp_auth') || ''; } catch (e) {}
  if (!tok) { var m = document.cookie.match(/vpp_auth=([^;]+)/); if (m) tok = m[1]; }
  if (!tok) {
    var here = (location.pathname.split('/').pop() || 'index.html') + location.search;
    location.replace('login.html?redirect=' + encodeURIComponent(here));
  }
  // 退出登录：清 token + 用户名 + 通知后端 + 回登录页。绑定文案为「退出登录」的元素，或调 window.vppLogout()。
  window.vppLogout = function () {
    try { localStorage.removeItem('vpp_auth'); localStorage.removeItem('vpp_user'); } catch (e) {}
    var b = (location.protocol === 'http:' || location.protocol === 'https:') ? '' : 'http://localhost:8060';
    fetch(b + '/api/logout').catch(function(){}).then(function(){ location.replace('login.html'); });
  };
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest && e.target.closest('a,button,div,span,li');
    if (t && (t.textContent || '').trim() === '退出登录') { e.preventDefault(); window.vppLogout(); }
  }, true);
})();

/* 顶栏用户名：用真实登录用户名替换各页占位名（如「王工 / 调度员 / 调度员01」）。
   名称来源优先 localStorage(vpp_user，登录时写入)，缺失则向后端 /api/whoami 取并缓存。
   统一在此处理，无需逐页改 HTML。 */
(function () {
  function apiBase() {
    // 接口按项目路径前缀分流(/vpp_yc/ /vpp_yc2/ …)，须与 assets/vpp-api.js 同一套算法。
    // 原来固定返回空串，会把请求打到站点根、落到另一个后端去。
    return (location.protocol === 'http:' || location.protocol === 'https:')
      ? (location.pathname.match(/^\/(vpp[\w-]*)\//) ? ('/' + location.pathname.split('/')[1]) : '')
      : 'http://localhost:8060';
  }
  function findUserBtn() {
    var menu = document.getElementById('userMenu');
    if (menu && menu.parentNode) {
      var b = menu.parentNode.querySelector('button');
      if (b) return b;
    }
    return document.querySelector('button[onclick*="userMenu"]');
  }
  function applyName(name) {
    if (!name) return;
    var btn = findUserBtn();
    if (!btn) return;
    // 名称：按钮的首个直接子 <span>
    var nameSpan = null, ch = btn.children;
    for (var i = 0; i < ch.length; i++) {
      if (ch[i].tagName === 'SPAN') { nameSpan = ch[i]; break; }
    }
    if (nameSpan) nameSpan.textContent = name;
    // 头像首字：按钮的首个直接子 <div>（可能内含 <span>）
    var avatar = null;
    for (var j = 0; j < ch.length; j++) {
      if (ch[j].tagName === 'DIV') { avatar = ch[j]; break; }
    }
    if (avatar) {
      var initial = (name.trim().charAt(0) || '').toUpperCase();
      var inner = avatar.querySelector('span');
      if (inner) inner.textContent = initial; else avatar.textContent = initial;
    }
  }
  function resolveName(cb) {
    var n = '';
    try { n = localStorage.getItem('vpp_user') || ''; } catch (e) {}
    if (n) { cb(n); return; }
    // 旧会话 localStorage 无 vpp_user 时回退 /api/whoami。
    // 后端鉴权优先 Authorization: Bearer，cookie 可能因 HttpOnly/路径缺失而取不到，故显式带 token。
    var opts = { credentials: 'same-origin', headers: {} };
    try {
      var tk = localStorage.getItem('vpp_auth') || '';
      if (tk) opts.headers['Authorization'] = 'Bearer ' + tk;
    } catch (e) {}
    fetch(apiBase() + '/api/whoami', opts)
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.user) {
          try { localStorage.setItem('vpp_user', d.user); } catch (e) {}
          cb(d.user);
        }
      })
      .catch(function () {});
  }
  function run() { resolveName(applyName); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();
