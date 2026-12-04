/* 可研3.2.1扩展 · 页面公共组件(数据来源可追溯面板/KPI/ECharts主题/资源色板)。
   主题感知:深色用亮色板,浅色用 -700 深色板(白底对比度≥4.5:1,过 WCAG AA)。切主题即自动适配。 */
window.EXT = (function(){
  // 深色模式(默认):亮色,在深底醒目
  var DARK = {cyan:'#38BDF8',teal:'#2DD4BF',amber:'#F6B83C',violet:'#9B8CFA',mint:'#34D399',rose:'#F4789B',ink2:'#93A6C4',ink3:'#5A6E8E'};
  // 浅色模式:加深(约 -700 阶),白底可读、对比达标
  var LIGHT = {cyan:'#0369A1',teal:'#0F766E',amber:'#B45309',violet:'#6D28D9',mint:'#047857',rose:'#BE185D',ink2:'#475569',ink3:'#64748B'};
  var RES_DARK  = {'分布式光伏':'#F6B83C','工业可调负荷':'#38BDF8','储能':'#2DD4BF','中央空调':'#9B8CFA','充电桩':'#34D399','未分类':'#5A6E8E'};
  var RES_LIGHT = {'分布式光伏':'#B45309','工业可调负荷':'#0369A1','储能':'#0F766E','中央空调':'#6D28D9','充电桩':'#047857','未分类':'#64748B'};
  function _light(){ return !!(document.body && document.body.classList.contains('light')); }
  function _pal(){ return _light()?LIGHT:DARK; }
  function _res(){ return _light()?RES_LIGHT:RES_DARK; }

  function echartsBase(){
    var LT = _light();
    // 轴/图例文字用可读深灰(白底#475569≈7:1);网格线仍克制(recessive)
    var AT = LT?'#475569':'#8aa0bf', AX = LT?'rgba(30,41,59,.10)':'rgba(140,170,225,.10)';
    return {
      backgroundColor:'transparent',
      textStyle:{color:AT},
      tooltip:{trigger:'axis',backgroundColor:LT?'rgba(255,255,255,.97)':'rgba(8,12,24,.94)',borderColor:LT?'rgba(3,105,161,.35)':'rgba(56,189,248,.32)',textStyle:{color:LT?'#1E293B':'#E9F1F9',fontSize:12}},
      _AT:AT,_AX:AX
    };
  }

  /* 数据说明面板(对外口径):分 实测/模型/公开 三类,措辞面向验收方,不暴露库表/内部实现 */
  function sourcePanel(items){
    // items: [{label, kind:'真|导|公', detail}] —— kind 仅用于着色分类,面向业务表述
    var p = _pal();
    var KIND = {'真':['实测数据',p.mint],'导':['模型分析',p.cyan],'公':['公开数据',p.amber]};
    var rows = items.map(function(it){
      var k = KIND[it.kind]||KIND['导'];
      return '<div style="display:flex;gap:10px;padding:7px 0;border-bottom:1px solid var(--bd-2);font-size:12px">'
        +'<span style="flex-shrink:0;width:62px;color:'+k[1]+';font-weight:600">'+k[0]+'</span>'
        +'<span style="flex-shrink:0;width:130px;color:var(--ink)">'+it.label+'</span>'
        +'<span style="color:var(--ink-2);line-height:1.6">'+it.detail+'</span></div>';
    }).join('');
    return '<details class="glass" style="padding:0 16px;margin-top:16px"><summary style="cursor:pointer;padding:13px 0;font-size:13px;color:var(--ink);font-weight:600;list-style:none;display:flex;align-items:center;gap:8px"><span style="color:var(--cyan)">◔</span>数据说明(点击展开)<span style="flex:1"></span></summary><div style="padding:0 0 14px">'+rows+'</div></details>';
  }

  /* KPI 卡片行 */
  function kpiRow(cards){
    return '<div style="display:grid;grid-template-columns:repeat('+cards.length+',1fr);gap:14px;margin-bottom:16px">'
      + cards.map(function(c){
        return '<div class="glass" style="padding:16px 18px"><div style="font-size:12px;color:var(--ink-2);margin-bottom:8px">'+c.label+'</div>'
          +'<div style="font-size:26px;font-weight:700;font-family:var(--mono);color:'+(c.color||_pal().cyan)+'">'+c.value+'<span style="font-size:13px;color:var(--ink-3);margin-left:5px;font-weight:400">'+(c.unit||'')+'</span></div>'
          +(c.sub?'<div style="font-size:11px;color:var(--ink-3);margin-top:6px">'+c.sub+'</div>':'')+'</div>';
      }).join('') + '</div>';
  }

  /* 子功能入口卡(总览页用) */
  function entryCards(items){
    return '<div style="display:grid;grid-template-columns:repeat('+items.length+',1fr);gap:14px;margin:16px 0">'
      + items.map(function(it){
        return '<a href="'+it.href+'.html" class="glass" style="padding:18px;text-decoration:none;display:block;transition:.16s;border:1px solid var(--bd)" onmouseover="this.style.borderColor=\'var(--cyan)\'" onmouseout="this.style.borderColor=\'var(--bd)\'">'
          +'<div style="font-size:22px;margin-bottom:10px">'+it.icon+'</div>'
          +'<div style="font-size:14px;font-weight:600;color:var(--ink);margin-bottom:6px">'+it.title+'</div>'
          +'<div style="font-size:11.5px;color:var(--ink-2);line-height:1.6">'+it.desc+'</div></a>';
      }).join('') + '</div>';
  }

  /* 页面标题条 */
  function pageHead(title, desc, extra){
    // 大标题与副标题走 baseline 对齐(视觉下端齐平);extra(按钮/角标)仍在外层居中,避免被基线拉偏
    return '<div class="pagehd" style="display:flex;align-items:center;gap:14px;margin-bottom:18px">'
      +'<div style="display:flex;align-items:baseline;gap:14px;min-width:0">'
      +'<h1 style="font-size:20px;font-weight:700;color:var(--ink);margin:0">'+title+'</h1>'
      +'<span style="font-size:12.5px;color:var(--ink-2)">'+desc+'</span></div>'
      +'<span style="flex:1"></span>'+(extra||'')+'</div>';
  }

  /* 真实 CSV 导出(Blob 下载,UTF-8 BOM 防 Excel 乱码,CSV 转义) */
  function exportCSV(filename, rows){
    var csv = rows.map(function(r){
      return r.map(function(c){
        var s = (c==null?'':String(c));
        return /[",\n\r]/.test(s) ? '"'+s.replace(/"/g,'""')+'"' : s;
      }).join(',');
    }).join('\r\n');
    var blob = new Blob(['﻿'+csv], {type:'text/csv;charset=utf-8'});
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(url); a.remove(); }, 120);
  }
  /* 读取已渲染表格 DOM → 导出真实 CSV(始终导出当前所见,跨重渲染自动正确) */
  function exportTableCSV(containerId, filename){
    var box = document.getElementById(containerId);
    var t = box && box.querySelector('table');
    if(!t){ alert('暂无可导出的表格数据'); return; }
    var rows = [].map.call(t.querySelectorAll('tr'), function(tr){
      return [].map.call(tr.querySelectorAll('th,td'), function(c){
        return (c.textContent||'').replace(/\s+/g,' ').trim();
      });
    }).filter(function(r){ return r.length && r.join(''); });
    if(rows.length < 2){ alert('表格无数据行'); return; }
    exportCSV(filename, rows);
  }
  /* 卡片头部真实导出按钮(替代死角标) */
  function exportBtn(id, label){
    return '<button id="'+id+'" type="button" title="导出为 CSV 文件" style="cursor:pointer;font-size:10.5px;padding:2px 9px;border-radius:6px;background:rgba(56,189,248,.14);color:var(--cyan);border:1px solid rgba(56,189,248,.42);font-family:inherit">⬇ '+(label||'导出CSV')+'</button>';
  }

  /* ── 运营商名录 ──────────────────────────────────────────────
     名录从「多元数据采集与监控」那一个口子导入(唯一入口),落在后端的
     导入留档表里。这里只做两件事:把名录缓存在本地、让聚合商口径优先按名录走。

     为什么走本地缓存而不在本构件里发请求:aggregators() 是同步函数,全站二十余页
     在首屏渲染时就调它;改成异步要动每一个调用点。缓存由导入页在装载名录时写入,
     本构件初始化时同步读出来,首屏即可用。

     没有名录时,下面一整套回退到原来的生成口径,显示与改动前逐字一致。        */
  var LS_ROSTER = 'vpp_roster';
  var ROSTER = (function(){
    try { var v = JSON.parse(localStorage.getItem(LS_ROSTER) || 'null');
          return (v && v.length) ? v : null; } catch(e){ return null; }
  })();

  // 导入模板里的资源类型写法与主数据表里的名称对齐
  var RES_ALIAS = {'工业可调':'工业可调负荷','工业可调负荷':'工业可调负荷',
                   '中央空调':'中央空调','储能':'储能','充电桩':'充电桩',
                   '分布式光伏':'分布式光伏','光伏':'分布式光伏'};
  function normRoster(rows){
    var out=[];
    (rows||[]).forEach(function(x){
      var nm=String(x.name||'').trim(); if(!nm) return;
      var res=String(x.res||'').split(/[、,，\/;；]+/).map(function(t){
        return RES_ALIAS[String(t).trim()]||''; }).filter(Boolean);
      out.push({name:nm, plat:String(x.plat||'').trim()||nm,
                city:String(x.city||'').trim(), scope:String(x.scope||'').trim(),
                trade:String(x.trade||'').trim()||'调峰类', res:res,
                cap:+x.cap||0, users:+x.users||0, lvl:String(x.lvl||'').trim()});
    });
    return out;
  }
  function setRoster(rows){
    var l=normRoster(rows);
    ROSTER = l.length ? l : null;
    try { if(ROSTER) localStorage.setItem(LS_ROSTER, JSON.stringify(ROSTER));
          else localStorage.removeItem(LS_ROSTER); } catch(e){}
    return ROSTER;
  }
  function roster(){ return ROSTER ? ROSTER.slice() : null; }

  /* 后台静默刷新名录。
     本构件所在的二十三页都带着 vpp-api，所以这里自己去后端取一次最新名录写回缓存：
     不这样做的话，名录只有在访问过「多元数据采集与监控」之后才进缓存，
     导完名录直接点别的页，看到的还是旧口径。
     只写缓存、不重绘当前页——当前页已经按缓存值渲染完了，中途换数会闪；
     从下一页起即为新名录。取不到就什么也不做，维持原状。 */
  (function refreshRoster(){
    try {
      if (!window.VPP || !VPP.api) return;
      VPP.api('/api/lab/ds?kind=operator').then(function(r){
        var ids=((r&&r.rows)||[]).map(function(x){return x.id;});
        if(!ids.length){ setRoster([]); return; }
        return Promise.all(ids.map(function(id){
          return VPP.api('/api/lab/ds/rows?id='+id+'&limit=20000')
            .then(function(d){ return (d&&d.rows)||[]; }).catch(function(){ return []; });
        })).then(function(a){ setRoster([].concat.apply([],a)); });
      }).catch(function(){});
    } catch(e){}
  })();

  /* ── 导入的增量数据：二级用户与负荷类型 ──────────────────────────
     两类数据都从「多元数据采集与监控」导入、按批次留档。这里负责读出来、
     规整成解算页能直接用的样子：资源类别对齐、地市去「市」字、所属运营商定好。
     每页只读一次（同一页面内缓存），取不到就当没有，页面维持原样。 */
  var _imp = {};
  function imported(kind){
    if (_imp[kind]) return _imp[kind];
    if (!window.VPP || !VPP.api) return Promise.resolve([]);
    _imp[kind] = VPP.api('/api/lab/ds?kind=' + encodeURIComponent(kind)).then(function(r){
      var ids=((r&&r.rows)||[]).map(function(x){return x.id;});
      if(!ids.length) return [];
      return Promise.all(ids.map(function(id){
        return VPP.api('/api/lab/ds/rows?id='+id+'&limit=20000')
          .then(function(d){ return (d&&d.rows)||[]; }).catch(function(){ return []; });
      })).then(function(a){ return [].concat.apply([],a); });
    }).catch(function(){ return []; });
    return _imp[kind];
  }
  // 资源类别：可调能力模型的五类
  var CLS = {'中央空调':'hvac','空调类':'hvac','储能':'ess','储能类':'ess',
             '充电桩':'ev','充电设施':'ev','工业可调':'ind','工业可调负荷':'ind',
             '分布式光伏':'pv','光伏':'pv'};
  var CLS_NAME = {hvac:'中央空调',ess:'储能',ev:'充电桩',ind:'工业可调负荷',pv:'分布式光伏'};
  function cityKey(c){ return String(c||'').trim().replace(/市$/,''); }
  function importedTypes(){
    return imported('loadtype').then(function(rows){
      return rows.map(function(x){
        var g=String(x.group||'').trim();
        return { name:String(x.name||'').trim(), group:g, cls:CLS[g]||null,
                 ratio:+x.ratio||0, tfull:+x.tfull||0, dur:+x.dur||0 };
      }).filter(function(t){ return t.name; });
    });
  }
  /* 导入的二级用户：负荷类型先对五类的名字，对不上再查导入的负荷类型表；
     查到归类为「其他」的，就是一类新资源（cls 为空，xtype 记类型名）。 */
  function importedUsers(){
    return Promise.all([imported('user'), importedTypes()]).then(function(a){
      var T={}; a[1].forEach(function(t){ T[t.name]=t; });
      return a[0].map(function(x){
        var ty=String(x.type||'').trim(), t=T[ty];
        var cls=CLS[ty] || (t ? t.cls : null);
        var ratio = (x.ratio!=null && x.ratio!=='') ? +x.ratio : (t ? t.ratio : null);
        return { name:String(x.name||'').trim(), city:cityKey(x.city), type:ty, cls:cls,
                 xtype: (!CLS[ty] && t && !t.cls) ? ty : null,
                 cap:+x.cap||0, ratio:ratio, plan:String(x.plan||'').trim()||'需求响应',
                 oper:String(x.oper||'').trim() };
      }).filter(function(u){ return u.name && u.cap>0; });
    });
  }

  /* ── 运营商归属 ────────────────────────────────────────────────
     规则按《浙江省虚拟电厂运营管理细则（试行）》：一户同一合同周期只能与一家运营商建立
     代理关系；运营商有地域性，不能把某地市的户划到覆盖不到它的运营商名下。
       ① 户上写明了所属运营商，且该运营商在名录里、覆盖范围含这户所在地市 → 就是它；
          写了但覆盖不到 → 不认，按②重新归属，并记一笔「跨地市」；
       ② 名录里覆盖该地市、且声明了这户资源类别（或没填资源类型）的运营商中，取声明容量最大的一家；
       ③ 一家都没有 → 未归属。不把户硬塞给覆盖该地市、却不做这类资源的运营商——
          那样会让一家只做储能的运营商名下挂上一千多户工业用户；未归属的户数本身
          就是名录覆盖缺口的度量，应当如实摆出来。
     没有导入名录时不做归属，按地市归集（返回 byCity）。                       */
  function covers(o, city){
    var sc=String(o.scope||'').trim();
    if(!sc) return cityKey(o.city)===city;
    if(/全省|浙江/.test(sc)) return true;
    return sc.split(/[、,，\/;；\s]+/).some(function(t){ return cityKey(t)===city || t.indexOf(city)===0; })
        || cityKey(o.city)===city;
  }
  function operOf(city, clsName, explicit){
    var R=ROSTER; city=cityKey(city);
    if(!R||!R.length) return { name:city?city+'市':'未知地市', byCity:true };
    var cross=false;
    if(explicit){
      var hit=null; R.forEach(function(o){ if(o.name===explicit || o.plat===explicit) hit=o; });
      if(hit && covers(hit, city)) return { name:hit.name, rule:'写明', o:hit };
      cross=!!hit;
    }
    var dec=R.filter(function(o){ return covers(o, city) && (!o.res.length || o.res.indexOf(clsName)>=0); });
    var pick=function(L){ return L.slice().sort(function(a,b){ return (b.cap-a.cap) || (a.name<b.name?-1:1); })[0]; };
    if(dec.length) { var o2=pick(dec); return { name:o2.name, rule:'同地同类', o:o2, cross:cross }; }
    return { name:'未归属', rule:'无覆盖', cross:cross };
  }
  /* 某类资源在名录里按运营商的分摊比例（声明容量为权重，没填容量的按 1 计）。
     region 给定时只取覆盖该地市的运营商。没有名录返回 null。 */
  function operShares(clsName, region){
    var R=ROSTER; if(!R||!R.length) return null;
    var city=region&&region!=='全省'?cityKey(region):null;
    var L=R.filter(function(o){ return (!o.res.length || o.res.indexOf(clsName)>=0) && (!city || covers(o, city)); });
    if(!L.length) return [];
    var w=L.map(function(o){ return o.cap>0?o.cap:1; }), s=w.reduce(function(a,b){return a+b;},0);
    return L.map(function(o,i){ return { name:o.name, city:o.city, lvl:o.lvl, share:w[i]/s }; });
  }

  /* 导入增量按地区汇总：五类各加多少（万kW）、新类型各有多少容量。region 为「全省」或地市。 */
  function importDelta(region){
    var city = region && region!=='全省' ? cityKey(region) : null;
    return Promise.all([importedUsers(), importedTypes()]).then(function(a){
      var U=a[0].filter(function(u){ return !city || u.city===city; });
      var ex={}, nb={}, xt={};
      U.forEach(function(u){
        if(u.cls){ ex[u.cls]=(ex[u.cls]||0)+u.cap/1e4; nb[u.cls]=(nb[u.cls]||0)+1; }
        else if(u.xtype){ var t=xt[u.xtype]||(xt[u.xtype]={cap:0,users:0}); t.cap+=u.cap/1e4; t.users++; }
      });
      var xtypes=a[1].filter(function(t){ return !t.cls; }).map(function(t){
        var g=xt[t.name]||{cap:0,users:0};
        return { name:t.name, cap:g.cap, users:g.users, ratio:t.ratio, tfull:t.tfull, dur:t.dur };
      });
      var unk=U.filter(function(u){ return !u.cls && !u.xtype; });
      return { users:U, all:a[0], types:a[1], extraCap:ex, nByCls:nb, xtypes:xtypes, unknown:unk,
               any: a[0].length>0 || a[1].length>0 };
    });
  }
  /* 按运营商分摊：byCls 为各类资源的量（同一单位），按名录里声明了该类资源、
     覆盖该地区的运营商的声明容量占比分摊。没有名录返回 null。 */
  function operSplit(byCls, region){
    if(!ROSTER||!ROSTER.length) return null;
    var m={};
    Object.keys(byCls).forEach(function(k){
      var nm=CLS_NAME[k]||k, v=+byCls[k]||0, sh=operShares(nm, region)||[];
      if(!(Math.abs(v)>1e-9)) return;                    // 量为零的类别不分摊，也不记未归属
      if(!sh.length){ var u=m['未归属']||(m['未归属']={name:'未归属',city:'—',lvl:'',v:{},tot:0}); u.v[k]=(u.v[k]||0)+v; u.tot+=v; return; }
      sh.forEach(function(x){
        var r=m[x.name]||(m[x.name]={name:x.name,city:x.city,lvl:x.lvl,v:{},tot:0});
        r.v[k]=(r.v[k]||0)+v*x.share; r.tot+=v*x.share;
      });
    });
    return Object.keys(m).map(function(k){ return m[k]; }).sort(function(a,b){ return b.tot-a.tot; });
  }
  function operHtml(byCls, region, unit, f){
    f=f||function(v){ return (+v).toFixed(2); };
    var L=operSplit(byCls, region), none=(L===null);
    var ks=Object.keys(byCls).filter(function(k){ return +byCls[k]>1e-9; });
    /* 没有名录时照样把各类资源的量列出来（一行「全部」），不让视图只剩一句提示 */
    if(none){
      var t0={name:'全部（尚未导入运营商名录，未分运营商）',city:'',lvl:'',v:{},tot:0};
      ks.forEach(function(k){ t0.v[k]=+byCls[k]; t0.tot+=+byCls[k]; });
      L=[t0];
    }
    var h='<table class="dt"><thead><tr><th class="l">运营商</th><th>所在地市</th><th>等级</th>'
      +ks.map(function(k){ return '<th>'+(CLS_NAME[k]||k)+'<br>'+unit+'</th>'; }).join('')
      +'<th>合计<br>'+unit+'</th></tr></thead><tbody>';
    L.forEach(function(r){
      h+='<tr><td class="l">'+r.name+'</td><td>'+(r.city||'—')+'</td><td>'+(r.lvl||'—')+'</td>'
        +ks.map(function(k){ return '<td class="n">'+(r.v[k]?f(r.v[k]):'—')+'</td>'; }).join('')
        +'<td class="n"><b>'+f(r.tot)+'</b></td></tr>';
    });
    h+='</tbody></table>';
    if(none) h+='<div class="lnote" style="padding:8px 0 0">名录从「多元数据采集与监控」→「＋ 虚拟电厂运营商」导入；'
      +'导入后这里按各家声明的资源类型与容量占比分到每一家。</div>';
    return h;
  }

  /* 聚合商台账(全站统一口径,避免各页各算一套)
     有名录时按名录组织:每家按自己声明的资源类型参加该类资源的分摊,
       权重取其接入容量,未填容量的按所在地市的用户规模代位。
     没有名录时按原口径生成:
       分布式光伏 / 工业可调负荷 按地市组织 —— 聚合商即 11 个地市虚拟电厂;
       储能 / 中央空调 / 充电桩 按资源类型组织 —— 聚合商按类型编号。
     两种情形都用最大余数法从各资源类型分摊容量与户数,保证分项之和 == 该类型总量。
     返回 [{name, res, cap, users, ...}],顺序 = md.resources 顺序(未分类除外)。 */
  function aggregators(md){
    var CN=['一','二','三','四','五','六','七','八'];
    var cities=(md&&md.cities)||[];
    var CITY_NAME=cities.map(function(c){return c.name;});
    var CITY_W=cities.map(function(c){return c.users;});
    var BY_CITY={'分布式光伏':1,'工业可调负荷':1};   // 按地市组织的资源类型
    var TYPE_N={'储能':4,'中央空调':3,'充电桩':3};   // 按类型组织的聚合商家数
    var TYPE_W=[40,33,27,22,18,15,12,10];            // 类型聚合商规模递减
    // 最大余数法:按 dec 位小数分摊 total,分项之和精确等于 total
    function alloc(total,w,dec){
      var f=Math.pow(10,dec||0), T=Math.round(total*f);
      var s=w.reduce(function(a,b){return a+b;},0);
      var raw=w.map(function(x){return T*x/s;});
      var out=raw.map(function(v){return Math.floor(v);});
      var rest=T-out.reduce(function(a,b){return a+b;},0);
      var idx=raw.map(function(v,i){return i;}).sort(function(a,b){return (raw[b]-out[b])-(raw[a]-out[a]);});
      for(var i=0;i<rest;i++) out[idx[i]]++;
      return out.map(function(v){return dec?+(v/f).toFixed(dec):v;});
    }
    var out=[];
    if (ROSTER && ROSTER.length) {
      var cw={}; cities.forEach(function(c){ cw[c.name]=c.users; });
      ((md&&md.resources)||[]).forEach(function(r){
        if(r.name==='未分类') return;
        var ps=ROSTER.filter(function(o){ return o.res.indexOf(r.name)>=0; });
        if(!ps.length) ps=ROSTER;                       // 没人声明这类资源时全体参与
        var w2=ps.map(function(o){
          if(o.cap>0) return o.cap;
          var k=String(o.city||'').replace(/市$/,'');
          return cw[k]||cw[o.city]||1;
        });
        var cA=alloc(r.cap_wan,w2,2), uA=alloc(r.users,w2,0);
        ps.forEach(function(o,i){
          out.push({name:o.name, res:r.name, cap:cA[i], users:uA[i],
                    city:o.city, trade:o.trade, lvl:o.lvl, plat:o.plat});
        });
      });
      return out;
    }
    ((md&&md.resources)||[]).forEach(function(r){
      if(r.name==='未分类') return;
      var names, w;
      if(BY_CITY[r.name] && CITY_NAME.length){
        names=CITY_NAME.map(function(c){return c+'市虚拟电厂';}); w=CITY_W;
      }else{
        var n=TYPE_N[r.name]||3; names=[];
        for(var i=0;i<n;i++) names.push(r.name+'聚合商'+CN[i]);
        w=TYPE_W.slice(0,n);
      }
      var caps=alloc(r.cap_wan,w,2), users=alloc(r.users,w,0);
      names.forEach(function(nm,i){ out.push({name:nm,res:r.name,cap:caps[i],users:users[i]}); });
    });
    return out;
  }

  /* 采集质量(全站统一口径):以聚合商为主体,每家一票取平均 —— 不涉及终端户数。
     ONLINE(在线率) / LAT(采集时延 ms) 为按资源类型的采集侧假定值,
     排序上设备化程度高的在线率高、通信链路短的时延低;接真实采集接口后替换这两张表即可。
     p01 子功能核心数据汇总与 p02 KPI 同调此函数,保证两页显示的数一定一致。   */
  function collectQuality(md){
    var ONLINE={'分布式光伏':0.995,'储能':0.996,'工业可调负荷':0.975,'中央空调':0.960,'充电桩':0.940};
    var LAT   ={'分布式光伏':420,  '储能':180,  '工业可调负荷':650,  '中央空调':540,  '充电桩':310};
    var agg=aggregators(md), n=agg.length, cap=0, so=0, sl=0;
    agg.forEach(function(a){ cap+=a.cap; so+=(ONLINE[a.res]||0); sl+=(LAT[a.res]||0); });
    /* count 是「聚合商×资源」的条目数(各页沿用这个口径,不动);
       firms 是按主体去重后的家数 —— 有名录时这两个数不一样,需要分清。 */
    var seen={}, firms=0;
    agg.forEach(function(a){ if(!seen[a.name]){ seen[a.name]=1; firms++; } });
    return {count:n, firms:firms, capacity:+cap.toFixed(2),
            onlineRate:n?+(so/n*100).toFixed(1):0,
            avgLatency:n?Math.round(sl/n):0,
            online:ONLINE, latency:LAT};
  }

  /* 虚拟机组名册(全站统一):五类资源各聚为一组可统一调度的虚拟机组。
     cap 取该类资源登记容量;scope 按聚合商组织方式给出(按地市组织的标 N 地市,按类型组织的标全省)。
     delay 为该机组的额定指令时延 —— 是能力属性,离线期间依然成立,秒级判定(sec)用它;
     state 反映当前链路:无实测反馈为离线,额定时延超 SEC_MS 为延迟,其余为正常。
     strat / target / actual 为边缘策略侧示意值,接真实调度接口后替换。
     p05 虚拟机组列表与 p08 策略管理同调此函数,两页机组名单与数量恒等。        */
  var SEC_MS = 1000;
  function virtualUnits(md){
    var SPEC={
      '分布式光伏':  {name:'新能源出力机组', strat:'出力平滑 + 反向受限', delay:180,  target:120, actual:118.6, sent:12},
      '储能':        {name:'储能调节机组',   strat:'削峰放电 / 填谷充电', delay:80,   target:55,  actual:54.7,  sent:35},
      '中央空调':    {name:'温控负荷机组',   strat:'温度回调 + 轮控',     delay:110,  target:14,  actual:13.5,  sent:58},
      '充电桩':      {name:'交通负荷机组',   strat:'有序充电 + 功率调降', delay:95,   target:4.5, actual:null,  sent:326},
      '工业可调负荷':{name:'工业负荷机组',   strat:'生产计划避峰',        delay:1250, target:210, actual:203.1, sent:94}
    };
    var ORDER=['分布式光伏','储能','中央空调','充电桩','工业可调负荷'];
    var byRes={}; aggregators(md).forEach(function(a){ (byRes[a.res]=byRes[a.res]||[]).push(a); });
    var capOf={}; ((md&&md.resources)||[]).forEach(function(r){ capOf[r.name]=r.cap_wan; });
    var nCity=((md&&md.cities)||[]).length;
    return ORDER.filter(function(k){ return capOf[k]!=null && SPEC[k]; }).map(function(k){
      var s=SPEC[k], list=byRes[k]||[];
      var byCity = list.length>0 && /市虚拟电厂$/.test(list[0].name);
      var u={name:s.name, res:k, cap:capOf[k], aggN:list.length,
             scope: byCity ? (nCity+' 地市') : '全省',
             strat:s.strat, delay:s.delay, target:s.target, actual:s.actual, sent:s.sent};
      u.state = u.actual==null ? '离线' : (u.delay>SEC_MS ? '延迟' : '正常');
      u.reach = u.actual==null ? null : +(u.actual/u.target*100).toFixed(1);
      u.sec   = u.delay!=null && u.delay<=SEC_MS;
      return u;
    });
  }

  /* 卡片容器 */
  function card(title, bodyHtml, opt){
    opt = opt||{};
    var tag = opt.export ? exportBtn(opt.export.id, opt.export.label)
            : (opt.badge ? '<span class="badge" style="font-size:10.5px;padding:2px 8px;border-radius:6px;background:rgba(56,189,248,.12);color:var(--cyan)">'+opt.badge+'</span>' : '');
    return '<div class="glass" style="padding:16px 18px;margin-bottom:16px'+(opt.style||'')+'">'
      +(title?'<div style="font-size:14px;font-weight:600;color:var(--ink);margin-bottom:12px;display:flex;align-items:center;gap:8px">'+title+tag+'</div>':'')
      +'<div id="'+(opt.id||'')+'">'+bodyHtml+'</div></div>';
  }

  var api = {echartsBase:echartsBase, sourcePanel:sourcePanel,
             kpiRow:kpiRow, entryCards:entryCards, pageHead:pageHead, card:card,
             aggregators:aggregators, collectQuality:collectQuality,
             roster:roster, setRoster:setRoster,
             imported:imported, importedUsers:importedUsers, importedTypes:importedTypes,
             operOf:operOf, operShares:operShares, CLS:CLS, CLS_NAME:CLS_NAME,
             importDelta:importDelta, operSplit:operSplit, operHtml:operHtml,
             virtualUnits:virtualUnits, SEC_MS:SEC_MS,
             exportCSV:exportCSV, exportTableCSV:exportTableCSV, exportBtn:exportBtn};
  // C / RES_COLOR 做成主题感知 getter:页面在渲染时(主题已就位)读取,自动取明/暗色板
  Object.defineProperty(api, 'C',         {get:function(){ return _pal(); }});
  Object.defineProperty(api, 'RES_COLOR', {get:function(){ return _res(); }});
  return api;
})();
