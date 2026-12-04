/* 可研3.2.1扩展 · 纯数据加载器(无导航,导航由 vpp-shell.js 统一提供)。
   数据源:静态快照 data/masterdata.json。
   提供 window.MD / window.MDReady,页面代码零改动。

   ── 数据源开关 ────────────────────────────────────────────────
   USE_LIVE=true :先打实时端点 /api/ext/*,失败再回退静态快照 data/masterdata.json。
   USE_LIVE=false:只读静态快照。

   2026-08-23 置回 true。此前置 false 的理由是「实时端点返回的是旧数据」,
   已核实差异只有三处且均已解决:
     · 碳因子   端点写死 0.5568(2021 全国口径,错)→ 改从 zhejiang_vpp_data_extend.dim_meta_param
                读取,现为 0.4974(浙江省 2023 年,公告2025年第47号 附件表3)
     · 极端天气日  端点写死 LIMIT 8 → 改由 dim_meta_param.extremeDayLimit 控制,现为 17 条
     · dataDate  端点的 2025-12-31 才是对的(真实采集止于此;2026 年数据是推演生成的),
                 快照里的 2026-08-09 是制作快照那天的日期
   其余(六类资源容量与户数、分类型 96 点负荷、省级负荷、地市容量、三方案分项)
   端点与快照逐项一致,已实测比对。
   接口不可用时仍自动回退快照,页面不白屏。   */
(function(){
  var USE_LIVE = true;

  window.MD = null;

  function fromLive(){
    var base = (window.VPP_API_BASE!=null) ? window.VPP_API_BASE
             : (location.pathname.match(/^\/(vpp[\w-]*)\//)?('/'+location.pathname.split('/')[1]) : '');
    /* 单个端点带退避重试:网络瞬断常成簇发生,固定短间隔重试会撞进同一波 */
    function g(p,tries,wait){
      tries=(tries==null)?2:tries; wait=(wait==null)?400:wait;
      return fetch(base+p).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json()})
        ['catch'](function(e){
          if(tries<=0) throw e;
          return new Promise(function(res){setTimeout(res,wait);})
                 .then(function(){return g(p,tries-1,wait*2);});
        });
    }
    return Promise.all([g('/api/ext/master'),g('/api/ext/resources'),g('/api/ext/load-by-type'),
      g('/api/ext/province-load'),g('/api/ext/city-capacity'),g('/api/ext/radar'),g('/api/ext/external'),g('/api/ext/plan-stats')])
      .then(function(a){
        var m=a[0];
        return {meta:{project:'融合大模型智能体的虚拟电厂仿真能力建设',projectCode:'KJKY20250638',
          dataDate:m.dataDate,realDataEnd:m.realDataEnd,adjustableWan:m.adjustableWan,dedupUsers:m.dedupUsers,
          profileUsers:(m.profileUsers!=null?m.profileUsers:3561),points:96,minutesPerPoint:15,
          gridCarbonFactor:m.gridCarbonFactor,
          /* 单位与出处也随实时结构带上,与快照 meta 保持同形 */
          gridCarbonFactorUnit:m.gridCarbonFactorUnit,gridCarbonFactorNote:m.gridCarbonFactorNote,
          ceaCarbonPrice:m.ceaCarbonPrice,times:m.times},
          resources:a[1].resources, loadByType:a[2].loadByType, provinceLoad:a[3].provinceLoad,
          /* radar 端点返回单个对象,快照里是长度 1 的数组 —— 统一成数组,消费方两种写法都能用 */
          cityCapacity:a[4].cityCapacity, radarSample:(Array.isArray(a[5].radar)?a[5].radar:[a[5].radar]),
          extremeDays:a[6].extremeDays, weatherCities:(a[6].weatherCities||[]).map(function(c){return {city:c}}),
          cities:a[4].cityCapacity.map(function(c){return {name:c.name,users:c.users}}),
          planStats:a[7].planStats, _live:true};
      });
  }

  // no-cache:每次都跟服务器校验一次,避免浏览器缓存住旧快照(改了 JSON 却看不到更新)
  // 同样带重试:回退路径如果也撞上网络瞬断而失败,MDReady 会整个 reject,
  // 页面的 MDReady.then(...) 不执行 —— 结果是整页空白,比显示旧数据糟得多。
  function fromSnapshot(tries,wait){
    tries=(tries==null)?2:tries; wait=(wait==null)?400:wait;
    return fetch('data/masterdata.json',{cache:'no-cache'})
      .then(function(r){ if(!r.ok) throw new Error('masterdata.json '+r.status); return r.json(); })
      .then(function(d){ d._live=false; return d; })
      ['catch'](function(e){
        if(tries<=0) throw e;
        return new Promise(function(res){setTimeout(res,wait);})
               .then(function(){return fromSnapshot(tries-1,wait*2);});
      });
  }

  window.MDReady = (USE_LIVE ? fromLive()['catch'](function(){ return fromSnapshot(); }) : fromSnapshot())
    .then(function(d){ window.MD=d; return d; })
    ['catch'](function(e){
      /* 实时与快照都取不到:明确告知,不要留一张空白页让人以为"没数据" */
      try{ if(window.VPP&&VPP.toast) VPP.toast('数据加载失败，请刷新页面重试','error'); }catch(_e){}
      throw e;
    });
})();
