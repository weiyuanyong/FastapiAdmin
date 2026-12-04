/* ============================================================
   VPP 前端 ↔ 数据服务 客户端
   · 默认连 http://localhost:8060（可在打开页面前设 window.VPP_API_BASE 覆盖）
   · VPP.api(path, body?) → Promise<json>（body 存在则 POST，否则 GET）
   · 启动探活，右下角显示数据源徽章：● 实时数据 / ○ 数据加载中
   · 页面用法：优先 await VPP.api(...) 取真算结果；catch 时回落到页面内置示意数据。
   ============================================================ */
(function () {
  if (window.VPP && window.VPP.__api) return;
  window.VPP = window.VPP || {};
  // 同源优先：经 B/S 服务(http/https)打开时用同源('')，免 CORS、外网可达；
  // 以 file:// 本地双击打开时回落到本机数据服务默认端口。
  var __DESKTOP = !!(window.__TAURI__ && window.__TAURI__.core) ||
                  location.protocol === 'tauri:' || location.hostname === 'tauri.localhost';
  function __invoke(cmd, args){ return window.__TAURI__.core.invoke(cmd, args); }
  if (!window.VPP_API_BASE) {
    window.VPP_API_BASE = (location.protocol === 'http:' || location.protocol === 'https:') ? (location.pathname.match(/^\/(vpp[\w-]*)\//)?('/'+location.pathname.split('/')[1]):'') : 'http://localhost:8060';
  }

  VPP.api = function (path, body) {
    if (__DESKTOP) return __invoke('vpp_data', { path: path, body: (body == null ? null : body) });
    // 鉴权:浏览器同源 cookie 在部分部署(HttpOnly/路径缺失)取不到,与 vpp-auth.js 同口径显式带
    // Authorization: Bearer <localStorage.vpp_auth>;否则鉴权类接口(如 /api/electricity/user-data 全量明细)
    // 会 401 → 页面静默回落示意数据(用户明细 Tab 假数据根因)。无 token(登录页/已登出)时不加该头,行为不变。
    var headers = {};
    try { var __tk = localStorage.getItem('vpp_auth'); if (__tk) headers['Authorization'] = 'Bearer ' + __tk; } catch (e) {}
    var opt = body
      ? { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify(body), credentials: 'same-origin' }
      : { method: 'GET', headers: headers, credentials: 'same-origin' };
    return fetch(window.VPP_API_BASE + path, opt).then(function (r) {
      // 滑动续期:后端在 token 够旧时随响应下发 X-Refresh-Token,这里写回 localStorage,使会话持续顺延。
      try { var __nt = r.headers.get('X-Refresh-Token'); if (__nt) localStorage.setItem('vpp_auth', __nt); } catch (e) {}
      if (r.status === 401) { try { VPP.__onUnauthorized(); } catch (e) {} throw new Error('HTTP 401'); }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  };
  // 收到后端"未登录/401"时:清掉失效 token、提示并回登录页(带回跳);投屏免登页(大屏/功能扩展)除外,避免无人值守大屏被打断。
  VPP.__authRedirecting = false;
  VPP.__onUnauthorized = function () {
    if (VPP.__authRedirecting) return;
    var page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    if (['login.html', 'dashboard__dashboard-main.html', 'extra__extra-main.html'].indexOf(page) >= 0) return;
    VPP.__authRedirecting = true;
    try { localStorage.removeItem('vpp_auth'); } catch (e) {}
    try { if (VPP.toast) VPP.toast('登录已过期或未登录，正在返回登录页…', 'warn'); } catch (e) {}
    var here = (location.pathname.split('/').pop() || 'index.html') + location.search;
    setTimeout(function () { location.replace('login.html?redirect=' + encodeURIComponent(here)); }, 800);
  };

  VPP.LIVE = false;

  function badge(live) {
    var el = document.getElementById('vpp-src-badge');
    if (!el) {
      el = document.createElement('div');
      el.id = 'vpp-src-badge';
      el.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:1200;font-size:12px;' +
        'font-family:"Noto Sans SC",sans-serif;padding:6px 12px;border-radius:999px;' +
        'box-shadow:0 4px 14px rgba(11,27,51,.18);cursor:default;user-select:none;transition:all .2s;';
      document.body.appendChild(el);
    }
    if (live) {
      el.innerHTML = '● 实时数据';
      el.style.background = 'rgba(34,197,94,.12)'; el.style.color = '#15803D';
      el.style.border = '1px solid rgba(34,197,94,.35)';
      el.title = '数据服务已连接';
    } else {
      el.innerHTML = '○ 数据加载中';
      el.style.background = 'rgba(107,122,147,.12)'; el.style.color = '#6B7A93';
      el.style.border = '1px solid rgba(107,122,147,.3)';
      el.title = '数据服务连接中，请稍候刷新';
    }
  }

  // 探活优先复用 vpp-firstpaint.js 在 <head> 里提前发出的那一发(window.__VPP_HEALTH)。
  // 本文件在各页面是排在 body 里加载的,等它执行时已经 ~320ms,而首屏取数全都挂在 VPP.ready 之后;
  // 复用提前的探活可让整条取数链路提前约 250ms。没有该脚本(旧页面)时按原路自己探。
  VPP.ready = (__DESKTOP
      ? __invoke('vpp_data', { path: '/api/sim/health', body: null }).then(function () { return true; })
      : (window.__VPP_HEALTH || fetch(window.VPP_API_BASE + '/api/sim/health').then(function (r) { return r.ok; })))
    .catch(function () { return false; })
    .then(function (ok) {
      VPP.LIVE = !!ok;
      if (document.body) badge(ok);
      else document.addEventListener('DOMContentLoaded', function () { badge(ok); });
      if (ok && typeof VPP.onLive === 'function') { try { VPP.onLive(); } catch (e) {} }
      return ok;
    });

  // 全局统一消息组件：顶部居中浮层(替代各页右下角 toast，消除与右下角数据源徽章重叠)。VPP.toast(msg, type) type∈info/success/warn/error
  /* 底色原来是 rgba(...,.12~.14) —— 只有一层 12~14% 的色纸,浮层固定在 top:24px 正压着顶栏,
     面包屑/时钟/按钮直接透上来,这就是「退出登录提示是透明的」。而且那套色只按亮色配的:
     深色主题下 #B45309 压在近黑底上只有 3.21:1,亮色也才 4.06:1,都不到 AA。
     改成按当前主题各给一套完全不透明的底色 + 对应前景色。浮层只活 2.6s,期间切主题可忽略。
     取色避开 theme-persist 的 TOKENS 表,免得被二次翻色。 */
  VPP.toast = function (msg, type) {
    var LT = false; try { LT = !!(document.body && document.body.classList.contains('light')); } catch (e) {}
    var C = LT
      ? { success: ['#15803D', '#E8F7EE', '#A9E0C0'],
          warn:    ['#9A4A08', '#FDF2E3', '#EFD09B'],
          error:   ['#B91C1C', '#FDEBEB', '#F1B7B7'],
          info:    ['#1D4ED8', '#E8F0FD', '#B4CCF5'] }
      : { success: ['#6EE7A5', '#0D2419', '#1E5537'],
          warn:    ['#FBBF24', '#2B1F09', '#5C4413'],
          error:   ['#FF9E9E', '#2A1212', '#5E2626'],
          info:    ['#93C5FD', '#101C33', '#274874'] };
    var c = C[type] || C.info;
    var t = document.createElement('div');
    t.style.cssText = 'position:fixed;top:24px;left:50%;transform:translateX(-50%) translateY(-8px);' +
      'z-index:2000;font-size:13px;font-family:"Noto Sans SC",sans-serif;padding:10px 18px;border-radius:10px;' +
      'box-shadow:0 8px 24px rgba(11,27,51,.16);opacity:0;transition:opacity .25s,transform .25s;max-width:80vw;' +
      'color:' + c[0] + ';background:' + c[1] + ';border:1px solid ' + c[2] + ';pointer-events:none;';
    t.textContent = String(msg == null ? '' : msg);
    (document.body || document.documentElement).appendChild(t);
    requestAnimationFrame(function () { t.style.opacity = '1'; t.style.transform = 'translateX(-50%) translateY(0)'; });
    setTimeout(function () {
      t.style.opacity = '0'; t.style.transform = 'translateX(-50%) translateY(-8px)';
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 260);
    }, 2600);
  };

  VPP.__api = true;
})();

/* 全局错误守卫:任何未捕获异常/拒绝 → 顶部可见红条(含「返回主页」),杜绝静默白屏并便于诊断 */
(function () {
  function showErr(msg) {
    var id = 'vpp-fatal-guard', el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div'); el.id = id;
      el.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483647;background:#7f1d1d;color:#fff;font:13px/1.5 -apple-system,"PingFang SC",sans-serif;padding:8px 14px;box-shadow:0 2px 12px rgba(0,0,0,.45);max-height:42vh;overflow:auto';
      el.innerHTML = '<b>页面脚本异常(已捕获,未白屏)：</b>';
      var t = document.createElement('span'); t.id = id + '-txt'; el.appendChild(t);
      var home = document.createElement('a'); home.textContent = ' ← 返回主页'; home.href = 'index.html';
      home.style.cssText = 'color:#fff;text-decoration:underline;margin-left:12px;font-weight:700;white-space:nowrap';
      el.appendChild(home);
      (document.body || document.documentElement).appendChild(el);
    }
    var txt = document.getElementById(id + '-txt');
    if (txt) txt.textContent += (txt.textContent ? ' | ' : ' ') + msg;
  }
  window.addEventListener('error', function (e) {
    if (e && e.message) showErr(e.message + (e.filename ? (' @' + String(e.filename).split('/').pop() + ':' + e.lineno) : ''));
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason; showErr('Promise: ' + ((r && r.message) || r || 'unknown'));
  });
})();
