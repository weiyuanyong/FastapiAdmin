/* 大屏真实数据加载器(排雷:把指挥大屏的硬编码示意换成真实接口)。
   theme-data.js 定义全局 DATA + render*();本脚本拉真接口覆盖 DATA 再重渲染。
   缺真实匿名源的(天气/场景覆盖/扫描)保留示意。失败静默回落,不破坏页面。 */
(function(){
  /* 接口基址按项目路径前缀分流,与 assets/vpp-api.js 保持一致:
     大屏挂在 /vpp_yc/ 下,接口须走 /vpp_yc/api/,否则会打到站点根的共用后端。 */
  var API_BASE = (window.VPP_API_BASE != null) ? window.VPP_API_BASE
      : ((location.protocol === 'http:' || location.protocol === 'https:')
          ? (location.pathname.match(/^\/(vpp[\w-]*)\//) ? ('/' + location.pathname.split('/')[1]) : '')
          : '');
  function J(u){return fetch(API_BASE+u,{credentials:'same-origin'}).then(function(r){return r.json();});}
  function num(v){v=parseFloat(v);return isNaN(v)?0:v;}
  function R(fn,arg){try{if(typeof window[fn]==='function')window[fn](arg);}catch(e){}}
  function go(){
    if(typeof DATA==='undefined'||!DATA.dashboard)return setTimeout(go,300);
    var D=DATA;
    // 1) 可调能力总量 + 方案能力构成
    J('/api/capacity/summary').then(function(d){
      var c=d['可调能力']||{},ps=d['方案分项']||[];
      if(c.totalCapacityKw!=null)D.dashboard.total.cap=num(c.totalCapacityKw);
      if(c.dedupUserCount!=null)D.dashboard.total.u=num(c.dedupUserCount);
      if(ps.length)D.dashboard.plan_split=ps.map(function(p){return {name:p.planName,wan:num(p.capacityKw),users:num(p.userCount)};});
      R('renderKPI');R('renderPlan');
    }).catch(function(){});
    // 2) 各市可调能力(地图 + 排行)
    J('/api/capacity/region?level=province').then(function(d){
      var rk=d['可调能力排行']||[];if(!rk.length)return;
      D.dashboard.by_city=rk.map(function(r){return {city:r.regionName,wan:num(r.capacityKw),u:num(r.userCount)};});
      D.rank={ranking:rk.map(function(r){return {name:r.regionName,value:num(r.capacityKw)};})};
      R('renderMap');R('renderRank',D.rank);
    }).catch(function(){});
    // 3) 重点行业可调
    J('/api/capacity/industry?level=province').then(function(d){
      var rk=d['可调能力排行']||[];if(!rk.length)return;
      D.dashboard.by_industry=rk.map(function(r){return {ind:r.regionName,wan:num(r.capacityKw)};});
      R('renderIndustry');
    }).catch(function(){});
    // 4) 场景重叠
    J('/api/capacity/overlap').then(function(d){
      if(!d||!d.segments)return;
      D.overlap={totalUsers:d.totalUsers,segments:d.segments.map(function(s){return {label:s.label,count:s.count};})};
      R('renderOverlap');
    }).catch(function(){});
    // 5) 全省负荷曲线 + 峰值 KPI
    J('/api/forecast/curve-rich?level=province').then(function(d){
      if(!d||!d.times)return;
      D.curve={times:d.times,actual:d.actual};
      var pk=d.peak||{};if(pk.time)D.core.maxTime=pk.time; /* 实时负荷由 forecast/core 设,勿用日峰值覆盖 */
      R('renderCurve');R('renderKPI');
    }).catch(function(){});
    // 6) 实名大用户可调能力榜
    J('/api/capacity/user-detail?size=12').then(function(d){
      if(!d||!d.records)return;
      D.userDetail.records=d.records.map(function(r){return {userName:r.maskName||r.userName,region:r.region,industry:r.industry,assignedPlan:r.assignedPlan,capacityWan:num(r.capacityKw)};});
      R('renderRoll');
    }).catch(function(){});
    // 7) 省级实时负荷/峰值/峰谷差/同比(真源 forecast/core)——修大屏 3 个 KPI 错值:
    //    原 theme-data 硬编码 实时负荷取日峰值2649/峰值5234/峰谷差1865/同比+6.82(方向反),真值如下覆盖
    J('/api/forecast/core?level=province').then(function(d){
      var rt=d['实时负荷']||{},pkv=d['峰值负荷']||{},mg=d['最大峰谷差']||{};
      if(rt.kw!=null)D.core.kw=num(rt.kw);
      if(rt.yoy!=null)D.core.yoy=num(rt.yoy);
      if(pkv.spikeKw!=null)D.core.spike=num(pkv.spikeKw);
      if(mg.maxGapKw!=null)D.core.maxGap=num(mg.maxGapKw);
      R('renderKPI');
    }).catch(function(){});
  }
  /* 原来是 DOMContentLoaded 之后再干等 500ms 才开始取数,首个请求实测拖到 1,205ms —— 
     那 500ms 本意是"让本地渲染先跑完再覆盖",现在首屏骨架接管了这件事,不需要靠延时排队。
     go() 里本来就有 DATA 未就绪就重排的兜底,直接开跑是安全的。 */
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',go);
  else go();
})();
