/* ===== VPP 平台统一外壳:左侧栏 + 顶栏(所有页面共用) =====
   页面用法:
   <div class="app" id="app"><main class="main" id="main"> ...内容... </main></div>
   <script>window.VPP_PAGE={page:'workbench',crumb:['研判工作台']};</script>
   <script src="vpp-shell.js"></script>
*/
/* ── 北京时间基准 ───────────────────────────────────────────────
   本平台面向浙江，页面上一切「今天 / 本月 / 更新时间」都以北京时间为准。
   不能跟着浏览器本地时区走：服务器与演示机不在东八区时，跨零点会整日错位，
   标着 UTC+8 却打出本地时间更是自相矛盾。所有页面统一走这一处。      */
window.VPP_TIME = (function () {
  function parts(d) {
    var f = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai', hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
    var o = {};
    f.formatToParts(d || new Date()).forEach(function (x) { o[x.type] = x.value; });
    if (o.hour === '24') o.hour = '00';      // 个别实现把午夜给成 24
    return o;
  }
  function date(d)       { var p = parts(d); return p.year + '-' + p.month + '-' + p.day; }
  function monthStart(d) { var p = parts(d); return p.year + '-' + p.month + '-01'; }
  function clock(d)      { var p = parts(d); return p.hour + ':' + p.minute + ':' + p.second; }
  function stamp(d)      { return date(d) + ' ' + clock(d); }
  function shiftDay(n, d) {                   // n 为天数偏移，-1 即昨日
    return date(new Date((d || new Date()).getTime() + n * 86400000));
  }
  function minuteOfDay(d) { var p = parts(d); return (+p.hour) * 60 + (+p.minute); }
  return { date: date, monthStart: monthStart, clock: clock,
           stamp: stamp, shiftDay: shiftDay, minuteOfDay: minuteOfDay };
})();

(function(){
  var NAV=[
    /* hidden:true 仅从侧栏隐去,页面与链接均保留,改回 false 即恢复显示 */
    {g:'总览', hidden:true, items:[
      {p:'workbench', ic:'◈', lb:'研判工作台', href:'home__workbench.html'},
      {p:'dashboard', ic:'▦', lb:'指挥大屏',   href:'dashboard-screen.html'}
    ]},
    /* 业务四组:总览为一级项,该模块其余页面折叠于其下(sub)。
       点标题进总览页,点右侧箭头展开/收起;展开态记 localStorage,当前页所属分支强制展开。 */
    {g:'多元数据感知', items:[
      {p:'sense-overview', ic:'◉', lb:'感知总览', href:'sense__sense-overview.html', sub:[
        {p:'sense-collect',  lb:'多元数据采集与监控',   href:'sense__data-collect.html'},
        {p:'sense-external', lb:'外部关联数据实时获取', href:'sense__external-data.html'},
        {p:'sense-profile',  lb:'可调节资源画像',       href:'sense__resource-profile.html'}
      ]},
      /* 与感知总览平级的一级项,不挂在总览之下 */
      {p:'sense-carbon', ic:'◆', lb:'分区分月电碳因子测算', href:'sense__carbon-factor.html'}
    ]},
    {g:'异构资源聚合', items:[
      {p:'agg-overview', ic:'⧉', lb:'聚合总览', href:'aggregate__agg-overview.html', sub:[
        {p:'agg-protocol', lb:'多源设备通信协议转换', href:'aggregate__protocol-convert.html'},
        {p:'agg-pool',     lb:'可调度资源池构建',     href:'aggregate__resource-pool.html'},
        {p:'agg-edge',     lb:'边缘策略管理',         href:'aggregate__edge-strategy.html'}
      ]},
      /* 与本模块总览平级的一级项，不挂在总览之下 */
      {p:'agg-grid', ic:'◆', lb:'网架约束资源池聚合解算', href:'aggregate__grid-aggregation.html'}
    ]},
    {g:'负荷预测', items:[
      {p:'fc-overview', ic:'∿', lb:'省级总览', href:'forecast__forecast-overview.html', sub:[
        {p:'fc-city',      lb:'地市负荷',           href:'forecast__forecast-city.html'},
        {p:'fc-district',  lb:'区县负荷',           href:'forecast__forecast-district.html'},
        {p:'fc-user',      lb:'用户负荷',           href:'forecast__forecast-user.html'},
        {p:'fc-char',      lb:'负荷外特性',         href:'forecast__forecast-characteristic.html'},
        {p:'fc-feature',   lb:'负荷特征提取',       href:'forecast__load-feature.html'},
        {p:'fc-factor',    lb:'多因子动态修正',     href:'forecast__factor-correct.html'},
        {p:'fc-situation', lb:'区域负荷态势可视化', href:'forecast__load-situation.html'}
      ]},
      /* 与本模块总览平级的一级项，不挂在总览之下 */
      {p:'fc-weight', ic:'◆', lb:'多因子修正权重解算', href:'forecast__weight-solve.html'}
    ]},
    {g:'可调能力', items:[
      {p:'cap-overview', ic:'◈', lb:'可调能力总览', href:'capacity__capacity-overview.html', sub:[
        {p:'cap-users',         lb:'用户明细',           href:'capacity__capacity-users.html'},
        {p:'cap-potential',     lb:'潜力挖掘',           href:'capacity__capacity-potential.html'},
        {p:'cap-industry',      lb:'行业维度',           href:'capacity__capacity-industry.html'},
        {p:'cap-history',       lb:'历史实绩',           href:'capacity__capacity-history.html'},
        {p:'cap-detail',        lb:'用户详情',           href:'capacity__capacity-user-detail.html'},
        {p:'cap-char',          lb:'可调外特性',         href:'capacity__capacity-adj-characteristic.html'},
        {p:'cap-boundary',      lb:'调节边界识别',       href:'capacity__adj-boundary.html'},
        {p:'cap-constraint',    lb:'多约束条件整合',     href:'capacity__constraint.html'},
        {p:'cap-potential-map', lb:'区域调节潜力可视化', href:'capacity__potential-map.html'}
      ]},
      /* 与本模块总览平级的一级项，不挂在总览之下 */
      {p:'cap-flex', ic:'◆', lb:'多约束可调能力边界解算', href:'capacity__flex-envelope.html'}
    ]},
    {g:'仿真推演', items:[
      {p:'sim-config', ic:'◆', lb:'调度策略沙盘推演', href:'simulator__sim-config.html', sub:[
        /* 后三步按流程解锁(gate 对应 sessionStorage.vpp_sim_flow 里的标志):
           沙盘推演页点「发起仿真评估」→ 计算执行可用;计算执行跑完 → 结果总览与策略报告同时可用
           (二者用的是同一份评估结果,没有先看总览才能看报告的道理)。
           未解锁时灰显不可点;已解锁的项链接带上本轮参数,回看时保持执行完的数值状态。
           历史记录是归档检索,任何时候都可进,不设门控。 */
        {p:'sim-progress', lb:'计算执行', href:'simulator__sim-progress.html', gate:'launched', tip:'请先在「调度策略沙盘推演」页填写数据并点击「发起仿真评估」'},
        {p:'sim-result',   lb:'结果总览', href:'simulator__sim-result.html',   gate:'result',   tip:'请先完成「计算执行」'},
        {p:'sim-report',   lb:'策略报告', href:'simulator__sim-report.html',   gate:'report',   tip:'请先完成「计算执行」'},
        {p:'sim-history',  lb:'历史记录', href:'simulator__sim-history.html'}
      ]},
      {p:'sim-pareto', ic:'◆', lb:'多目标调度优化', href:'simulator__pareto-dispatch.html', sub:[
        {p:'sim-edge-local', lb:'边缘策略本地推演',   href:'simulator__edge-local.html'},
        {p:'sim-cloud-edge', lb:'云边策略协调优化',   href:'simulator__cloud-edge.html'},
        {p:'sim-multi-obj',  lb:'多目标调度方案仿真', href:'simulator__multi-objective.html'}
      ]}
    ]},
    {g:'平台', hidden:true, items:[
      {p:'portal',    ic:'⊹', lb:'平台门户',   href:'index.html'},
      {p:'extra',     ic:'❖', lb:'能力全景',   href:'extra__extra-main.html'},
      {p:'autonomic', ic:'♥', lb:'平台自治',   href:'autonomic__status.html'},
      {p:'algo-engine', ic:'⚡', lb:'算法引擎成效', href:'algo__algo-engine.html'}
    ]}
  ];

  /* 仿真流程状态与真算结果的会话级存取。四个仿真页(参数配置/计算执行/结果总览/策略报告)
     共 9 处调用,若无人定义则各页只能各算各的,两页数字可能对不上。
     set() 末尾调 syncNav():计算执行跑完时,侧栏「结果总览」「策略报告」要就地从灰显变可点,不必刷新页面。 */
  function flowGet(){try{return JSON.parse(sessionStorage.getItem('vpp_sim_flow')||'null')||{};}catch(e){return {};}}
  window.VPP_FLOW={
    get:flowGet,
    set:function(patch){var f=flowGet();Object.keys(patch||{}).forEach(function(k){f[k]=patch[k];});try{sessionStorage.setItem('vpp_sim_flow',JSON.stringify(f));}catch(e){}syncNav();return f;},
    /* 真算结果的归属:vpp_eval_result 只属于 vpp_eval_id 记下的那一轮。
       上一轮的结果决不能被这一轮当成本轮结论 —— 本轮评估失败时最容易出这种错。
       runId 传空(或本地没记 id)时按兼容处理,照旧取用。 */
    saveEval:function(runId,res){try{sessionStorage.setItem('vpp_eval_result',JSON.stringify(res));sessionStorage.setItem('vpp_eval_id',String(runId||''));}catch(e){}},
    getEval:function(runId){
      try{
        var id=sessionStorage.getItem('vpp_eval_id')||'';
        if(runId&&id&&String(runId)!==id)return null;
        var r=JSON.parse(sessionStorage.getItem('vpp_eval_result')||'null');
        return (r&&typeof r==='object'&&!r.error&&r.summary)?r:null;
      }catch(e){return null;}
    },
    clearEval:function(){try{sessionStorage.removeItem('vpp_eval_result');sessionStorage.removeItem('vpp_eval_id');}catch(e){}}
  };

  /* 流程推进后(计算执行跑完会同时放开结果总览与策略报告),把已解锁的灰显项就地换成可点链接。
     只处理 .navsub.disabled[data-gate];已经是 <a> 的不动,重复调用安全。 */
  function syncNav(){
    var f=flowGet(), els=document.querySelectorAll('.navsub.disabled[data-gate]');
    for(var i=0;i<els.length;i++){
      var el=els[i], g=el.getAttribute('data-gate');
      if(!g||!f[g])continue;
      var a=document.createElement('a');
      a.className=el.className.replace(/\s*\bdisabled\b/,'');
      a.setAttribute('href', el.getAttribute('data-href')+(f.qs?('?'+f.qs):''));
      a.setAttribute('title', el.getAttribute('data-lb')||'');
      a.innerHTML=el.innerHTML;
      el.parentNode.replaceChild(a,el);
    }
  }
  var FLOW=flowGet();

  var P=(window.VPP_PAGE||{}), cur=P.page||'';

  // 折叠状态:localStorage 记忆展开的总览项;当前页所在分支强制展开
  var NAV_OPEN_KEY='vpp_nav_open';
  function readOpen(){ try{ return JSON.parse(localStorage.getItem(NAV_OPEN_KEY)||'{}')||{}; }catch(e){ return {}; } }
  function writeOpen(s){ try{ localStorage.setItem(NAV_OPEN_KEY, JSON.stringify(s)); }catch(e){} }
  var OPEN=readOpen();

  // 侧栏
  var side='<aside class="side"><div class="brand"><img src="assets/logo.svg" alt=""><div class="bt">浙江虚拟电厂<small>VPP 仿真推演平台</small></div></div><div class="navwrap">';
  NAV.forEach(function(grp){
    if(grp.hidden) return;
    side+='<div class="navgrp"><div class="gh">'+grp.g+'</div>';
    grp.items.forEach(function(it){
      var sub=it.sub||[], inSub=false;
      for(var i=0;i<sub.length;i++){ if(sub[i].p===cur){ inSub=true; break; } }
      if(!sub.length){
        side+='<a class="navitem'+(it.p===cur?' active':'')+'" href="'+it.href+'" title="'+it.lb+'"><span class="ico">'+it.ic+'</span><span class="lb">'+it.lb+'</span></a>';
        return;
      }
      var open = inSub || OPEN[it.p]===1;
      side+='<div class="navnode'+(open?' open':'')+'" data-node="'+it.p+'">'
        +'<a class="navitem hassub'+(it.p===cur?' active':'')+'" href="'+it.href+'" title="'+it.lb+'">'
        +'<span class="ico">'+it.ic+'</span><span class="lb">'+it.lb+'</span>'
        +'<span class="caret" data-toggle="'+it.p+'" role="button" tabindex="0" '
        +'title="展开/收起该模块的细分页面" aria-label="展开或收起">▾</span></a>'
        +'<div class="navsubwrap">';
      sub.forEach(function(s){
        /* 带 gate 且流程未到该步:渲染成 <span>(无 href、不可点、灰显,hover 出提示)。
           当前就在该页时视为已解锁,便于直接访问 URL 时仍能在侧栏定位。
           data-* 供 syncNav() 就地替换成 <a>。 */
        var locked = s.gate ? (!FLOW[s.gate] && s.p!==cur) : false;
        if(locked){
          side+='<span class="navsub disabled'+(s.p===cur?' active':'')+'" aria-disabled="true"'
            +' data-gate="'+s.gate+'" data-href="'+s.href+'" data-lb="'+s.lb+'"'
            +' title="'+(s.tip||s.lb)+'"><span class="dot"></span><span class="lb">'+s.lb+'</span></span>';
          return;
        }
        var href=s.href+((s.gate&&FLOW.qs)?('?'+FLOW.qs):'');
        side+='<a class="navsub'+(s.p===cur?' active':'')+'" href="'+href+'" title="'+s.lb+'">'
          +'<span class="dot"></span><span class="lb">'+s.lb+'</span></a>';
      });
      side+='</div></div>';
    });
    side+='</div>';
  });
  side+='</div></aside>';

  // 顶栏
  var crumb=(P.crumb||['']).map(function(c,i,a){return i===a.length-1?'<b>'+c+'</b>':('<span>'+c+'</span><span class="sep">/</span>');}).join('');
  var head='<header class="head">'+
    '<span class="burger" id="vBurger">☰</span>'+
    '<div class="crumb">'+crumb+'</div><span class="sp"></span>'+
    '<span class="pulse" id="vLive"><span class="d"></span><span id="vLiveTxt">连接中…</span></span>'+
    '<span class="clock" id="vClock">--:--:--</span>'+
    '<span class="hbtn" id="vTheme">◐ 主题</span>'+
    '<span class="user" id="vUserWrap" style="position:relative;cursor:pointer" title="点击展开账号菜单">'+
      '<span class="av" id="vAvatar">A</span><span id="vUserName">admin</span>'+
      '<span style="margin-left:6px;font-size:10px;color:var(--ink-3)">▾</span>'+
      '<div class="vmenu" id="vUserMenu">'+
        '<div class="vmhd"><span class="vmav" id="vMenuAv">A</span>'+
          '<span><b id="vMenuName">admin</b><small id="vMenuRole">已登录</small></span></div>'+
        '<div class="vmit" id="vLogout">退出登录</div>'+
      '</div>'+
    '</span>'+
    '</header>';

  // 账号菜单样式随外壳注入,深浅主题各自取色
  var css='.vmenu{position:absolute;right:0;top:calc(100% + 8px);min-width:186px;border-radius:11px;'
    /* 底色必须不透明。原来用的 --sunken 深色板下是 rgba(9,16,30,.40)、浅色板下只有 .04,
       又没有 backdrop-filter,页面内容会直接透上来 —— 菜单正好压在「省级/地市视图」切换和
       「刷新」按钮上时,「已登录」「退出登录」跟底下的字叠成一团。
       改用 --bg-2(深 #0A1424 / 浅 #F4F7FC,两套主题都不透明);走变量而不写死色值,
       免得被 theme-persist 的重着色通道二次翻色。下面 body.light 那条白底覆盖保持不变。 */
    +'background:var(--bg-2);border:1px solid var(--bd);box-shadow:0 12px 30px rgba(0,0,0,.34);'
    +'padding:6px;display:none;z-index:800;cursor:default}'
    +'body.light .vmenu{background:#fff;box-shadow:0 12px 30px rgba(30,41,59,.16)}'
    +'.vmenu.on{display:block}'
    +'.vmhd{display:flex;align-items:center;gap:10px;padding:9px 10px 11px;border-bottom:1px solid var(--bd-2);margin-bottom:5px}'
    +'.vmhd b{display:block;font-size:12.5px;color:var(--ink);font-weight:600;line-height:1.3}'
    +'.vmhd small{display:block;font-size:10.5px;color:var(--ink-3);margin-top:2px}'
    +'.vmav{width:28px;height:28px;border-radius:9px;display:grid;place-items:center;flex-shrink:0;'
    +'background:rgba(56,189,248,.16);color:var(--cyan);font-size:12.5px;font-weight:600}'
    +'.vmit{padding:8px 11px;border-radius:8px;font-size:12.5px;color:var(--ink-2);cursor:pointer}'
    +'.vmit:hover{background:rgba(244,120,155,.12);color:var(--rose)}'
    /* ── 侧栏折叠:总览为一级项,细分页面收于其下 ────────────────────
       颜色一律走 CSS 变量,不写死 #fff —— 深浅主题各自取值,无需再补 light 覆盖。 */
    +'.navnode{position:relative}'
    /* 箭头做成 .navitem 的 flex 末位子项 —— 由 align-items:center 自动垂直居中,
       不依赖 .navitem 行高,也不受 .navnode 外边距折叠影响(曾因此偏上 2.5px)。 */
    +'.navnode>.navitem.hassub{padding-right:6px}'
    +'.navnode>.navitem.hassub>.lb{flex:1;overflow:hidden;text-overflow:ellipsis}'
    +'.navitem>.caret{flex:0 0 26px;height:26px;display:grid;place-items:center;font-size:15px;'
    +'line-height:1;color:var(--ink-3);cursor:pointer;border-radius:7px;'
    +'-webkit-user-select:none;user-select:none;transform:rotate(-90deg);'
    +'transition:transform .18s,background .18s,color .18s}'
    +'.navitem>.caret:hover{background:rgba(56,189,248,.18);color:var(--cyan)}'
    +'.navitem>.caret:focus-visible{outline:2px solid var(--cyan);outline-offset:1px}'
    +'.navnode.open .navitem>.caret{transform:rotate(0);color:var(--ink-2)}'
    +'.navsubwrap{display:none}'
    +'.navnode.open>.navsubwrap{display:block;margin:2px 0 6px}'
    /* 子项比总览小一号:13.5px → 12px,并左缩进对齐总览文字 */
    +'.navsub{display:flex;align-items:center;gap:8px;padding:6px 12px 6px 31px;margin:1px 0;'
    +'border-radius:var(--r-sm);color:var(--ink-3);font-size:12px;text-decoration:none;'
    +'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:.16s}'
    +'.navsub .dot{flex:0 0 4px;height:4px;border-radius:50%;background:currentColor;opacity:.5}'
    +'.navsub:hover{background:rgba(56,189,248,.07);color:var(--ink-2)}'
    +'.navsub.active{background:rgba(56,189,248,.13);color:var(--ink)}'
    +'.navsub.active .dot{opacity:1;background:var(--cyan);box-shadow:0 0 6px var(--cyan)}'
    /* 流程未到的步骤:灰显、不可点、不响应 hover 高亮 */
    +'.navsub.disabled{opacity:.42;cursor:not-allowed}'
    +'.navsub.disabled:hover{background:transparent;color:var(--ink-3)}'
    +'.navsub.disabled .dot{opacity:.35;background:currentColor;box-shadow:none}'
    /* 侧栏收窄为图标态时,箭头与子项一并隐藏,总览图标保持居中 */
    +'.app.collapsed .navitem>.caret,.app.collapsed .navsubwrap{display:none}'
    +'.app.collapsed .navnode>.navitem.hassub{padding-right:0}';
  var st=document.createElement('style'); st.textContent=css; document.head.appendChild(st);

  var app=document.getElementById('app'), main=document.getElementById('main');
  if(app&&main){ main.insertAdjacentHTML('beforebegin', side+head); }
  // 原型角标在真应用里与顶栏数据源指示重复 → 隐藏(顶栏 pulse 为唯一数据源指示)
  document.querySelectorAll('.proto-badge').forEach(function(b){b.style.display='none';});

  // 总览项的展开/收起(点箭头切换,点标题仍进总览页)
  [].forEach.call(document.querySelectorAll('.navitem>.caret'), function(c){
    function toggle(e){
      e.preventDefault(); e.stopPropagation();
      var key=c.getAttribute('data-toggle'), node=c.parentNode&&c.parentNode.parentNode;
      if(!node) return;
      var on=node.classList.toggle('open');
      var s=readOpen();
      if(on) s[key]=1; else delete s[key];
      writeOpen(s);
    }
    c.addEventListener('click', toggle);
    c.addEventListener('keydown', function(e){ if(e.key==='Enter'||e.key===' ') toggle(e); });
  });

  // 折叠
  var burger=document.getElementById('vBurger');
  if(burger)burger.onclick=function(){app.classList.toggle('collapsed');setTimeout(function(){window.dispatchEvent(new Event('resize'));},260);};
  var theme=document.getElementById('vTheme');
  if(theme)theme.onclick=function(){document.body.classList.toggle('light');};

  // 时钟
  function tick(){var el=document.getElementById('vClock');if(el)el.textContent=window.VPP_TIME.clock();}
  setInterval(tick,1000);tick();

  // 顶栏指示器只反映后端链路状态,不描述数据性质
  var liveTries=0;
  function updateLive(){
    var t=document.getElementById('vLiveTxt'), pulse=document.getElementById('vLive'),
        live=window.VPP&&window.VPP.LIVE===true;
    if(live){
      if(t)t.textContent='已连接';
      return true;
    }
    liveTries++;
    if(t)t.textContent = liveTries>8 ? '未连接' : '连接中…';
    if(liveTries>8 && pulse) pulse.style.opacity='.7';
    return false;
  }
  var liveTimer=setInterval(function(){ if(updateLive()) clearInterval(liveTimer); }, 1200);
  updateLive();

  /* ── 账号:用户名 / 账号菜单 / 退出登录 ─────────────────────────── */
  // 一律走同源相对路径(开发指南 §2:绝不硬编码主机/IP/端口/域名)
  function token(){
    var t=''; try{ t=localStorage.getItem('vpp_auth')||''; }catch(e){}
    if(!t){ var m=document.cookie.match(/vpp_auth=([^;]+)/); if(m) t=m[1]; }
    return t;
  }
  function setUserName(n){
    if(!n) return;
    var ini=(n.trim().charAt(0)||'A').toUpperCase();
    [['vUserName',n],['vMenuName',n],['vAvatar',ini],['vMenuAv',ini]].forEach(function(x){
      var el=document.getElementById(x[0]); if(el) el.textContent=x[1];
    });
  }
  /* 角色提示:管理员见完整信息,只读用户见脱敏后的企业名称。
     仅作展示——可见数据由后端按令牌里的角色决定,改这里不会改变返回内容。 */
  var ROLE_TXT={admin:'管理员 · 可见完整信息', user:'只读用户 · 企业名称已脱敏'};
  function setRoleTag(r){
    var el=document.getElementById('vMenuRole');
    if(el&&r) el.textContent=ROLE_TXT[r]||('角色 '+r);
  }
  try{ setUserName(localStorage.getItem('vpp_user')||''); }catch(e){}
  try{ setRoleTag(localStorage.getItem('vpp_role')||''); }catch(e){}

  var uwrap=document.getElementById('vUserWrap'), umenu=document.getElementById('vUserMenu');
  if(uwrap&&umenu){
    uwrap.addEventListener('click',function(e){ e.stopPropagation(); umenu.classList.toggle('on'); });
    document.addEventListener('click',function(){ umenu.classList.remove('on'); });
  }
  window.vppLogout=function(){
    try{ localStorage.removeItem('vpp_auth'); localStorage.removeItem('vpp_user'); }catch(e){}
    document.cookie='vpp_auth=; Max-Age=0; path=/';
    fetch((window.VPP_API_BASE||'')+'/api/logout',{credentials:'same-origin'})['catch'](function(){})
      .then(function(){ location.replace('login.html'); });
  };
  var lo=document.getElementById('vLogout');
  if(lo) lo.addEventListener('click',function(e){ e.stopPropagation(); window.vppLogout(); });

  /* ── 登录守卫 ──────────────────────────────────────────────────
     锁定页在 <head> 就由 auth-guard.js 拦过了(不闪内容);p 页面不引
     auth-guard.js,由这里补一次。逻辑同源:只看本地凭据,无凭据即跳登录。
     __vppGateDone 保证两处只生效一次。                              */
  if (typeof window.__vppGate === 'function') { window.__vppGate(); }
  else {
    (function(){
      if(window.__vppGateDone) return; window.__vppGateDone=true;
      var EXEMPT=['login.html','dashboard-screen.html','extra__extra-main.html'];
      var page=(location.pathname.split('/').pop()||'index.html').toLowerCase();
      if(EXEMPT.indexOf(page)>=0) return;
      if(token()) return;
      var here=(location.pathname.split('/').pop()||'index.html')+location.search;
      location.replace('login.html?redirect='+encodeURIComponent(here));
    })();
  }

  /* 用户名与角色回填:向后端补问一次 whoami。
     用户名本地缓存过就不必再问,但角色是后来才加的字段,老会话里没有,
     故只有「用户名与角色都已缓存」时才跳过,否则仍问一次。
     这里只影响顶栏显示,不参与登录判定,也不决定可见数据(后端按令牌角色定),拿不到就算了。 */
  (function(){
    var has='', hasRole=''; 
    try{ has=localStorage.getItem('vpp_user')||''; hasRole=localStorage.getItem('vpp_role')||''; }catch(e){}
    if((has && hasRole) || !token() || !window.fetch) return;
    fetch((window.VPP_API_BASE||'')+'/api/whoami',{credentials:'same-origin'})
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(d){
        if(!d) return;
        if(d.user){ try{localStorage.setItem('vpp_user',d.user);}catch(e){} setUserName(d.user); }
        /* 角色提示:管理员见完整信息,只读用户见脱敏后的企业名称。
           后端按令牌里的角色决定响应内容,此处仅作展示,改这里不会改变可见数据。 */
        try{ localStorage.setItem('vpp_role', d.role||''); }catch(e){}
        setRoleTag(d.role);
      })
      ['catch'](function(){});
  })();
})();
