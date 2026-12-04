/* ===== 共享:临时示意数据 + 图表渲染逻辑(两套主题共用) =====
   每个页面在调用 initTheme() 前定义主题色变量:
   PAL, PLAN_COLOR, AXIS_LINE, AXIS_TXT, YLAB, TOOLTIP_BD, BAR_MAIN, BAR_TOP,
   LINE_MAIN, LINE_GLOW, AREA, SCEN_BAR, SCEN_LINE, DQ_COLORS, KPI_DEF, KPI_MODE
   可选: MAP_BUBBLE, MAP_SEL, FONT
*/
var MAP_BUBBLE = window.MAP_BUBBLE || '#38BDF8';
var MAP_SEL    = window.MAP_SEL    || '#FBBF24';
var FONT = window.FONT || 'Inter,"Space Grotesk","Noto Sans SC",sans-serif';

function planColor(n){for(var k in PLAN_COLOR){if(n&&n.indexOf(k)>=0)return PLAN_COLOR[k];}return PAL[1];}
function grad(c0,c1,vertical){return new echarts.graphic.LinearGradient(0,0,vertical?0:1,vertical?1:0,[{offset:0,color:c0},{offset:1,color:c1}]);}
function fmt(n,d){d=(d==null?2:d);if(n==null||isNaN(n))return '--';var s=Number(n).toFixed(d),p=s.split('.');p[0]=p[0].replace(/\B(?=(\d{3})+(?!\d))/g,',');return p.join('.');}
function pct(n){if(n==null||isNaN(n))return '--';var v=Number(n);return (v>=0?'+':'')+v.toFixed(2)+'%';}
/* from 缺省为 0(首次进场从 0 滚起);重渲染时传上一次的值,数字就从当前值滚到新值,
   而不是先归零再滚一遍 —— 大屏拿到后端数据后会再调一次 renderKPI,原来那一下"全部归零重播"
   看着就是页面又刷新了一次(实测 1.31s 处 2,097 → 0 → 2,097)。 */
function rollNum(el,target,dec,dur,from){dec=dec||0;dur=dur||900;target=Number(target)||0;
  from=Number(from);if(!isFinite(from))from=0;
  if(from===target){el.textContent=fmt(target,dec);return;}
  var st=performance.now();
  function step(t){var k=Math.min(1,(t-st)/dur),e=1-Math.pow(1-k,3);el.textContent=fmt(from+(target-from)*e,dec);if(k<1)requestAnimationFrame(step);}requestAnimationFrame(step);}
var KPI_LAST=[];   /* 上一轮各 KPI 的终值,供 rollNum 作为起点 */
function fitStage(){var s=Math.min(window.innerWidth/1920,window.innerHeight/1080);document.getElementById('stage').style.transform='translate(-50%,-50%) scale('+s+')';fitChrome(s);}
/* 左上「← 返回平台」与右上「指挥大屏 V2」是视口 fixed、不随舞台缩放的常驻控件。
   视口接近 16:9 时舞台铺满、上下左右都没有留白带,这两块就正好压在 topbar 的品牌行和时钟上
   (1920x1080 / 1600x900 / 1366x768 / 2560x1440 实测均被糊住;2560x1080、1920x1200 等有留白带的不受影响)。
   这里按"实际压进舞台多少"给 .brand / .tright 让出等宽内边距(视口 px ÷ s 换回舞台坐标)。
   两侧都是 flex:0 0 470px + border-box,内边距只吃自己槽位里的余量,中间大标题的居中不受影响。 */
function fitChrome(s){
  var brand=document.querySelector('.topbar .brand'),tr=document.querySelector('.topbar .tright');
  if(!brand||!tr)return;
  var GAP=12;
  /* 两侧槽位都是 flex:0 0 470px + border-box,自身矩形不随内边距变化,可安全用作基准(不会来回震荡) */
  function need(el,slot,right){
    if(!el||!slot)return 0;
    var r=el.getBoundingClientRect(),b=slot.getBoundingClientRect();
    if(r.bottom<=b.top+2||r.top>=b.bottom-2)return 0;             /* 竖直方向不相交(落在留白带里),压不到 */
    var over=right ? (b.right-(r.left-GAP)) : ((r.right+GAP)-b.left);
    return over>0 ? Math.round(over/s) : 0;                       /* 视口 px → 舞台 px */
  }
  brand.style.paddingLeft=need(document.getElementById('scrBack'),brand,false)+'px';
  tr.style.paddingRight=need(document.getElementById('scrBadge'),tr,true)+'px';
}
/* 大屏不挂 vpp-shell.js,自带一份北京时间取法:面向浙江的大屏必须打东八区,
   跟浏览器本地时区走的话,部署或演示机不在东八区时整块日期都是错的。 */
var WK=['日','一','二','三','四','五','六'];
function bjParts(){
  var f=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',hour12:false,
    year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit',weekday:'short'});
  var o={}; f.formatToParts(new Date()).forEach(function(x){o[x.type]=x.value;});
  if(o.hour==='24') o.hour='00';
  o.wk=WK[['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(o.weekday)];
  return o;
}
function tick(){var d=bjParts();
  document.getElementById('clock').textContent=d.hour+':'+d.minute+':'+d.second;
  document.getElementById('date').textContent=d.year+'年'+d.month+'月'+d.day+'日 星期'+d.wk;}

var charts={};
function patchEcharts(){if(window.echarts&&!echarts.__p){echarts.__p=1;var _ei=echarts.init;
  echarts.init=function(){var c=_ei.apply(echarts,arguments);var _so=c.setOption.bind(c);
    c.setOption=function(opt,o2){if(opt&&typeof opt==='object'&&opt.series){
      if(opt.animationDuration==null)opt.animationDuration=640;if(opt.animationDurationUpdate==null)opt.animationDurationUpdate=360;
      if(opt.animationEasing==null)opt.animationEasing='cubicOut';if(opt.textStyle==null)opt.textStyle={fontFamily:FONT};
      if(opt.tooltip&&!opt.tooltip.backgroundColor){opt.tooltip.backgroundColor='rgba(8,12,24,.94)';opt.tooltip.borderColor=TOOLTIP_BD;opt.tooltip.borderWidth=1;opt.tooltip.textStyle={color:'#EAF0FA',fontSize:12};opt.tooltip.extraCssText='backdrop-filter:blur(4px);border-radius:9px;box-shadow:0 10px 30px rgba(0,0,0,.55)';}
    }return _so(opt,o2);};return c;};}}
function C(id){var el=document.getElementById(id);if(!el)return null;if(!charts[id])charts[id]=echarts.init(el);return charts[id];}
function setOpt(id,opt){var c=C(id);if(c)c.setOption(opt,false);}
function resizeAll(){for(var k in charts){try{charts[k].resize();}catch(e){}}}

/* ===== 浙江地图数据 ===== */
var CITY_LL={'杭州':[120.15,30.05],'宁波':[121.55,29.75],'温州':[120.67,27.9],'嘉兴':[120.85,30.78],'湖州':[120.05,30.78],'绍兴':[120.55,29.95],'金华':[119.75,29.05],'衢州':[118.9,28.9],'舟山':[122.2,30.1],'台州':[121.3,28.65],'丽水':[119.9,28.1]};
var HUB='杭州', ZJ_REAL={"type":"FeatureCollection","features":[
 {"type":"Feature","properties":{"name":"湖州"},"geometry":{"type":"Polygon","coordinates":[[[119.6,31.05],[120.5,31.15],[120.6,30.6],[120.0,30.45],[119.5,30.6],[119.6,31.05]]]}},
 {"type":"Feature","properties":{"name":"嘉兴"},"geometry":{"type":"Polygon","coordinates":[[[120.5,31.15],[121.2,30.95],[121.15,30.45],[120.6,30.6],[120.5,31.15]]]}},
 {"type":"Feature","properties":{"name":"杭州"},"geometry":{"type":"Polygon","coordinates":[[[118.9,30.5],[119.5,30.6],[120.0,30.45],[120.6,30.6],[120.6,30.0],[119.9,29.5],[119.2,29.6],[118.9,30.0],[118.9,30.5]]]}},
 {"type":"Feature","properties":{"name":"绍兴"},"geometry":{"type":"Polygon","coordinates":[[[120.0,30.45],[120.6,30.6],[121.15,30.45],[121.0,29.7],[120.4,29.5],[119.9,29.5],[120.0,30.45]]]}},
 {"type":"Feature","properties":{"name":"宁波"},"geometry":{"type":"Polygon","coordinates":[[[121.15,30.45],[122.1,30.2],[122.2,29.4],[121.4,29.2],[121.0,29.7],[121.15,30.45]]]}},
 {"type":"Feature","properties":{"name":"舟山"},"geometry":{"type":"Polygon","coordinates":[[[121.9,30.45],[122.5,30.4],[122.5,29.9],[122.0,29.95],[121.9,30.45]]]}},
 {"type":"Feature","properties":{"name":"衢州"},"geometry":{"type":"Polygon","coordinates":[[[118.4,29.3],[119.2,29.6],[119.5,29.1],[119.2,28.5],[118.5,28.6],[118.4,29.3]]]}},
 {"type":"Feature","properties":{"name":"金华"},"geometry":{"type":"Polygon","coordinates":[[[119.2,29.6],[119.9,29.5],[120.4,29.5],[120.3,28.8],[119.6,28.6],[119.5,29.1],[119.2,29.6]]]}},
 {"type":"Feature","properties":{"name":"台州"},"geometry":{"type":"Polygon","coordinates":[[[120.8,29.2],[121.4,29.2],[121.9,28.7],[121.5,28.1],[120.9,28.3],[120.8,29.2]]]}},
 {"type":"Feature","properties":{"name":"丽水"},"geometry":{"type":"Polygon","coordinates":[[[118.8,28.5],[119.6,28.6],[120.3,28.8],[120.9,28.3],[120.4,27.6],[119.5,27.5],[118.9,27.8],[118.8,28.5]]]}},
 {"type":"Feature","properties":{"name":"温州"},"geometry":{"type":"Polygon","coordinates":[[[119.5,27.5],[120.4,27.6],[121.0,27.8],[121.3,27.2],[120.7,27.0],[120.0,27.1],[119.5,27.5]]]}}
]};
fetch('assets/zhejiang.geo.json').then(function(r){return r.json();}).then(function(geo){ZJ_REAL=geo;(geo.features||[]).forEach(function(f){var p=f.properties||{};if(p.name&&p.centroid)CITY_LL[p.name]=p.centroid;});renderMap();}).catch(function(){});

/* ===== 临时示意数据(沿用大屏内置) ===== */
var DATA={
  dashboard:{total:{u:2097,cap:745.44,peak:4820.5},
    by_city:[{city:'杭州',wan:62.4,u:487},{city:'宁波',wan:51.8,u:312},{city:'温州',wan:38.6,u:256},{city:'绍兴',wan:31.5,u:201},{city:'嘉兴',wan:29.3,u:187},{city:'金华',wan:27.9,u:178},{city:'台州',wan:24.1,u:155},{city:'湖州',wan:22.7,u:143},{city:'衢州',wan:15.2,u:98},{city:'丽水',wan:12.8,u:82},{city:'舟山',wan:8.6,u:54}],
    by_industry:[{ind:'电解铝/有色冶炼',wan:68.4},{ind:'水泥建材',wan:52.7},{ind:'造纸印刷',wan:43.1},{ind:'化工化纤',wan:38.9},{ind:'钢铁冶炼',wan:31.6},{ind:'纺织印染',wan:27.3},{ind:'汽车零部件',wan:22.8},{ind:'电子制造',wan:18.4}],
    scen_cov:[{name:'迎峰度夏',users:1820},{name:'迎峰度冬',users:1456},{name:'暴雨内涝',users:642},{name:'强对流大风',users:518},{name:'冰冻雨雪',users:387}],
    plan_split:[{name:'集中检修',wan:400.75,users:561},{name:'需求响应',wan:281.0,users:1215},{name:'移峰填谷',wan:63.69,users:321}]},
  core:{kw:4820.5,yoy:6.82,maxTime:'14:30',maxGap:1865,spike:5234.0},
  curve:(function(){var t=[],a=[];for(var i=0;i<96;i++){var hh=Math.floor(i/4),mm=(i%4)*15;t.push((hh<10?'0'+hh:hh)+':'+(mm<10?'0'+mm:mm));a.push(+(2050+360*Math.sin((i-32)/96*6.28)+(i>68&&i<88?180:0)+Math.sin(i*1.7)*22).toFixed(2));}return {times:t,actual:a};})(),
  rank:{ranking:[{name:'杭州',value:62.4},{name:'宁波',value:51.8},{name:'温州',value:38.6},{name:'绍兴',value:31.5},{name:'嘉兴',value:29.3},{name:'金华',value:27.9},{name:'台州',value:24.1},{name:'湖州',value:22.7},{name:'衢州',value:15.2},{name:'丽水',value:12.8},{name:'舟山',value:8.6}]},
  weather:{heat:42,cold:31,rainstorm:12,freezerain:6,gale5:27},
  overlap:{segments:[{label:'仅移峰填谷',count:642},{label:'仅需求响应',count:418},{label:'仅集中检修',count:236},{label:'移峰+响应',count:387},{label:'移峰+检修',count:198},{label:'响应+检修',count:142},{label:'三场景全覆盖',count:133}]},
  scan:{scan:[{scenario_name:'迎峰度夏-尖峰',completion:96.4,satisfiable:true,selected_users:1820,excellent_users:1240,fallback:false},{scenario_name:'迎峰度冬-早高峰',completion:91.2,satisfiable:true,selected_users:1456,excellent_users:980,fallback:false},{scenario_name:'需求响应-紧急',completion:88.7,satisfiable:true,selected_users:1320,excellent_users:870,fallback:false},{scenario_name:'移峰填谷-常态',completion:99.1,satisfiable:true,selected_users:1980,excellent_users:1560,fallback:false},{scenario_name:'集中检修-春检',completion:82.5,satisfiable:true,selected_users:980,excellent_users:610,fallback:false},{scenario_name:'暴雨内涝-应急',completion:74.3,satisfiable:true,selected_users:642,excellent_users:380,fallback:true},{scenario_name:'强对流大风',completion:68.9,satisfiable:false,selected_users:518,excellent_users:290,fallback:true},{scenario_name:'冰冻雨雪-极寒',completion:61.2,satisfiable:false,selected_users:387,excellent_users:210,fallback:true},{scenario_name:'电网N-1校核',completion:93.6,satisfiable:true,selected_users:1680,excellent_users:1120,fallback:false}]},
  userDetail:{records:(function(){var nm=['浙江某有色金属冶炼有限公司','宁波某特种钢铁集团','杭州某半导体制造股份公司','绍兴某印染产业园','嘉兴某化纤集团','金华某水泥建材有限公司','温州某电子制造基地','台州某汽车零部件公司','湖州某造纸印刷厂','衢州某化工股份公司','丽水某有色金属公司','舟山某海洋装备制造','杭州某数据中心','宁波某石化基地','绍兴某纺织印染集团'];
    var rg=['金华','宁波','杭州','绍兴','嘉兴','金华','温州','台州','湖州','衢州','丽水','舟山','杭州','宁波','绍兴'];var ind=['有色冶炼','钢铁冶炼','电子制造','纺织印染','化工化纤','水泥建材','电子制造','汽车零部件','造纸印刷','化工化纤','有色冶炼','装备制造','数据中心','化工化纤','纺织印染'];
    var pl=['移峰填谷','需求响应','集中检修','移峰填谷','需求响应','集中检修','移峰填谷','需求响应','集中检修','移峰填谷','需求响应','集中检修','移峰填谷','需求响应','集中检修'];var cp=[18.2,15.6,9.8,8.7,7.6,6.9,6.1,5.5,4.8,4.3,3.9,3.5,3.1,2.8,2.5];
    return nm.map(function(n,i){return {userName:n,region:rg[i],industry:ind[i],assignedPlan:pl[i],capacityWan:cp[i]};});})()}
};

/* ===== KPI ===== */
function sparkSVG(i,id){var pts=[];for(var k=0;k<20;k++){pts.push(50+Math.sin((k+i*3)/2.6)*22+Math.sin(k/1.3+i)*10+k*0.4);}
  var mn=Math.min.apply(null,pts),mx=Math.max.apply(null,pts),W=96,H=20;
  function X(k){return (k/(pts.length-1))*W;}function Y(v){return H-2-((v-mn)/((mx-mn)||1))*(H-4);}
  var line='';for(var k=0;k<pts.length;k++){line+=(k?'L':'M')+X(k).toFixed(1)+' '+Y(pts[k]).toFixed(1);}
  var c=KPI_DEF[i].g;
  return '<svg width="100%" height="20" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none">'+
    '<defs><linearGradient id="sg'+id+i+'" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="'+c[0]+'"/><stop offset="1" stop-color="'+c[1]+'"/></linearGradient>'+
    '<linearGradient id="sf'+id+i+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+c[1]+'" stop-opacity="0.35"/><stop offset="1" stop-color="'+c[1]+'" stop-opacity="0"/></linearGradient></defs>'+
    '<path d="'+line+'L'+W+' '+H+'L0 '+H+'Z" fill="url(#sf'+id+i+')"/>'+
    '<path d="'+line+'" fill="none" stroke="url(#sg'+id+i+')" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}
function renderKPI(){
  var d=DATA.dashboard,co=DATA.core,w=DATA.weather;
  var items=[
    {lab:'可调资源用户',val:d.total.u,unit:'户',dec:0,sub:'纳入可调资源池'},
    {lab:'可调能力总量',val:d.total.cap,unit:'万千瓦',dec:2,sub:'移峰 / 响应 / 检修'},
    {lab:'实时负荷',val:co.kw,unit:'万千瓦',dec:2,chip:pct(co.yoy),chipUp:co.yoy>=0,sub:'同比'},
    {lab:'峰值负荷',val:co.spike,unit:'万千瓦',dec:2,sub:'最高时刻 '+co.maxTime},
    {lab:'最大峰谷差',val:co.maxGap,unit:'万千瓦',dec:2,sub:'调峰潜力空间'},
    {lab:'覆盖地市',val:11,unit:'个',dec:0,sub:'全省全覆盖'},
    {lab:'极端场景天数',val:w.heat+w.cold+w.rainstorm+w.freezerain+w.gale5,unit:'天/年',dec:0,sub:'高温/寒潮/暴雨'}
  ];
  var box=document.getElementById('kpibar');box.innerHTML='';var mode=window.KPI_MODE||'spark';
  items.forEach(function(it,i){
    var def=KPI_DEF[i],chip=it.chip?'<span class="chip '+(it.chipUp?'up':'down')+'">'+(it.chipUp?'▲':'▼')+' '+it.chip.replace(/^[+\-]/,'')+'</span>':'';
    var el=document.createElement('div');el.className='kpi glass';el.style.animationDelay=(i*0.04)+'s';
    el.style.setProperty('--g1',def.g[0]);el.style.setProperty('--g2',def.g[1]);
    if(mode==='bold'){
      el.innerHTML='<div class="kacc"></div><div class="klab">'+it.lab+'</div>'+
        '<div class="kval"><span class="n">0</span><span class="u">'+it.unit+'</span></div>'+
        '<div class="ksub">'+chip+'<span>'+it.sub+'</span></div>';
    }else{
      el.innerHTML='<div class="top"><span class="lab">'+it.lab+'</span><span class="ic">'+def.ic+'</span></div>'+
        '<div class="val"><span class="n">0</span><span class="u">'+it.unit+'</span></div>'+
        '<div class="spark">'+sparkSVG(i,'A')+'</div>'+
        '<div class="sub">'+chip+'<span>'+it.sub+'</span></div>';
    }
    box.appendChild(el);rollNum(el.querySelector('.n'),it.val,it.dec,950,KPI_LAST[i]);KPI_LAST[i]=Number(it.val)||0;
  });
}

/* ===== 图表 ===== */
function renderPlan(){
  var data=DATA.dashboard.plan_split.map(function(p){return {name:p.name,value:p.wan,users:p.users,itemStyle:{color:planColor(p.name)}};});
  var total=data.reduce(function(s,d){return s+d.value;},0);
  setOpt('c_plan',{tooltip:{trigger:'item',formatter:function(p){return '<b>'+p.name+'</b><br/>'+fmt(p.value)+' 万千瓦('+p.percent+'%)<br/>纳入 '+fmt(p.data.users,0)+' 户';}},
    legend:{bottom:2,left:'center',icon:'circle',itemWidth:8,itemHeight:8,itemGap:16,textStyle:{fontSize:11.5,color:AXIS_TXT},type:'scroll'},
    graphic:[{type:'text',left:'center',top:'36%',style:{text:fmt(total,1),fill:'#fff',fontSize:22,fontWeight:600,fontFamily:'Space Grotesk'}},{type:'text',left:'center',top:'50%',style:{text:'可调总能力 · 万千瓦',fill:AXIS_TXT,fontSize:10.5}}],
    series:[{type:'pie',radius:['47%','72%'],center:['50%','43%'],itemStyle:{borderColor:'rgba(5,7,15,.9)',borderWidth:3,shadowBlur:18,shadowColor:'rgba(0,0,0,.45)'},label:{show:false},labelLine:{show:false},data:data,emphasis:{scale:true,scaleSize:7,itemStyle:{shadowBlur:26,shadowColor:PAL[1]}}}]});
}
function barH(id,arr,colorFn,dec){setOpt(id,{grid:{left:6,right:50,top:10,bottom:6,containLabel:true},
  tooltip:{trigger:'axis',axisPointer:{type:'shadow',shadowStyle:{color:'rgba(56,189,248,.06)'}},valueFormatter:function(v){return fmt(v)+' 万千瓦';}},
  xAxis:{type:'value',splitLine:{lineStyle:{color:AXIS_LINE}},axisLabel:{color:AXIS_TXT,fontSize:10},axisLine:{show:false},axisTick:{show:false}},
  yAxis:{type:'category',data:arr.map(function(x){return x.name;}),axisLabel:{color:YLAB,fontSize:11,interval:0},axisLine:{lineStyle:{color:AXIS_LINE}},axisTick:{show:false}},
  series:[{type:'bar',barWidth:'56%',data:arr.map(function(x,i){return {value:x.value,itemStyle:{borderRadius:[0,6,6,0],color:colorFn(i,arr.length)}};}),
    label:{show:true,position:'right',formatter:function(p){return fmt(p.value,dec==null?1:dec);},color:'#CFE0EE',fontSize:11,fontFamily:'Space Grotesk'}}]});}
function renderIndustry(){var arr=DATA.dashboard.by_industry.map(function(x){return {name:x.ind,value:x.wan};}).sort(function(a,b){return b.value-a.value;}).slice(0,8).reverse();
  barH('c_ind',arr,function(){return grad(BAR_MAIN[0],BAR_MAIN[1]);});}
function renderOverlap(){var data=DATA.overlap.segments.map(function(s,i){return {name:s.label,value:s.count,itemStyle:{color:PAL[i%PAL.length]}};});
  setOpt('c_overlap',{tooltip:{trigger:'item',formatter:function(p){return '<b>'+p.name+'</b><br/>'+fmt(p.value,0)+' 户 ('+p.percent+'%)';}},
    legend:{type:'scroll',orient:'vertical',right:6,top:'center',icon:'circle',itemWidth:7,itemHeight:7,itemGap:8,textStyle:{fontSize:10.5,color:AXIS_TXT}},
    series:[{type:'pie',radius:['34%','64%'],center:['32%','52%'],itemStyle:{borderColor:'rgba(5,7,15,.9)',borderWidth:2.5},label:{show:false},labelLine:{show:false},data:data,emphasis:{scale:true,scaleSize:6}}]});}
function renderCurve(){var c=DATA.curve;setOpt('c_curve',{tooltip:{trigger:'axis',valueFormatter:function(v){return v==null?'-':fmt(v)+' 万千瓦';}},
  grid:{left:8,right:18,top:22,bottom:18,containLabel:true},
  xAxis:{type:'category',boundaryGap:false,data:c.times,axisLabel:{color:AXIS_TXT,fontSize:10,interval:11},axisLine:{lineStyle:{color:AXIS_LINE}},axisTick:{show:false},splitLine:{show:false}},
  /* 轴名默认离轴线 15px(nameGap),而这块图只有 114px 高、grid.top 才 22 —— containLabel 只算刻度标签、
     不把轴名算进去,于是「万千瓦」被顶到画布外(实测包围盒 y=-3,上面 3px 被裁,字看着像断了半截)。
     把 nameGap 收到 6,轴名落回画布内(y≈6),与下面第一条刻度「2,500」(y=25)也不打架。 */
  /* splitNumber:3 —— 这块图只有 114px 高,默认切出 6 条刻度、行距只有 8px,而字高 10px,
     实测每条压住上一条 2px(2,500/2,400/…/2,000 挤成一坨)。切成 3 段后行距 ~25px,不再相压。 */
  yAxis:{type:'value',name:'万千瓦',nameGap:6,splitNumber:3,nameTextStyle:{fontSize:10,color:AXIS_TXT},splitLine:{lineStyle:{color:AXIS_LINE}},axisLabel:{color:AXIS_TXT,fontSize:10},scale:true},
  series:[{name:'实测负荷',type:'line',data:c.actual,smooth:true,symbol:'none',sampling:'lttb',lineStyle:{width:2.4,color:LINE_MAIN,shadowBlur:14,shadowColor:LINE_GLOW},
    areaStyle:{color:grad(AREA[0],AREA[1],true)},markPoint:{symbol:'circle',symbolSize:8,itemStyle:{color:KPI_DEF[3].g[0]},data:[{type:'max',name:'峰'},{type:'min',name:'谷'}],label:{fontSize:10,color:'#fff',formatter:function(p){return Math.round(p.value);},offset:[0,-12]}}}]});}
var MAP_DRILL=null;
function renderRank(rk,suffix){var arr=(rk.ranking||[]).slice(0,12).slice().reverse();
  var rt=document.getElementById('rankTitle');if(rt)rt.textContent=suffix?('行业排行 · '+suffix):'地市可调能力排行';
  barH('c_rank',arr,function(i,n){var top=i>=n-3;return grad(top?BAR_TOP[0]:BAR_MAIN[0],top?BAR_TOP[1]:BAR_MAIN[1]);});}
function renderScan(){var arr=DATA.scan.scan.slice(0,9);var cat=arr.map(function(x){return x.scenario_name;}).reverse();
  var vals=arr.map(function(x){var color=!x.satisfiable?'#5E6E92':(x.fallback?KPI_DEF[3].g[0]:(x.completion>=90?'#34D399':PAL[0]));
    return {value:+Number(x.completion).toFixed(1),itemStyle:{color:grad(color+'33',color),borderRadius:[0,5,5,0]},_i:x};}).reverse();
  setOpt('c_scan',{grid:{left:6,right:58,top:6,bottom:6,containLabel:true},
    tooltip:{trigger:'item',formatter:function(p){var x=p.data._i;return '<b>'+x.scenario_name+'</b><br/>完成度 <b>'+fmt(x.completion,1)+'%</b><br/>入选 '+fmt(x.selected_users,0)+' 户 · 优质 '+fmt(x.excellent_users,0)+' 户<br/>'+(x.satisfiable?(x.fallback?'<span style="color:'+KPI_DEF[3].g[0]+'">满足(含回退)</span>':'<span style="color:#34D399">可满足</span>'):'<span style="color:#8190B2">不可满足</span>');}},
    xAxis:{type:'value',max:100,splitLine:{lineStyle:{color:AXIS_LINE}},axisLabel:{formatter:'{value}%',fontSize:10,color:AXIS_TXT},axisLine:{show:false},axisTick:{show:false}},
    yAxis:{type:'category',data:cat,axisLabel:{color:YLAB,fontSize:10.5,interval:0,formatter:function(v){return v.length>8?v.slice(0,8)+'…':v;}},axisLine:{lineStyle:{color:AXIS_LINE}},axisTick:{show:false}},
    series:[{type:'bar',data:vals,barWidth:'54%',label:{show:true,position:'right',color:'#CFE0EE',fontSize:10.5,fontFamily:'Space Grotesk',formatter:function(p){var x=p.data._i;return fmt(x.completion,1)+'%'+(!x.satisfiable?' ✕':(x.fallback?' ↺':''));}}}]});}
function renderScen(){var cov=DATA.dashboard.scen_cov,w=DATA.weather;
  var wmap={'迎峰度夏':w.heat,'迎峰度冬':w.cold,'暴雨':w.rainstorm,'内涝':w.rainstorm,'冰冻':w.freezerain,'雨雪':w.freezerain,'强':w.gale5,'风':w.gale5};
  function hit(name){for(var k in wmap){if(name.indexOf(k)>=0)return wmap[k]||0;}return 0;}
  var cats=cov.map(function(c){return c.name;});
  setOpt('c_scen',{tooltip:{trigger:'axis',axisPointer:{type:'shadow',shadowStyle:{color:'rgba(56,189,248,.06)'}}},
    /* 图例原来贴右上(right:8),而这是双 Y 轴图 —— 右轴名「天」按 ECharts 默认也画在右上角,
       两者实测重叠(「天」x=384~393,图例「天气命中(天)」x=341~403,同在 y≈6~18 这一带),
       「天」就被图例盖住了。图例挪到居中:左上让给「户」、右上让给「天」,三块各占一处。 */
    legend:{top:2,left:'center',itemWidth:11,itemHeight:11,textStyle:{fontSize:11,color:AXIS_TXT},data:['覆盖用户(户)','天气命中(天)']},
    grid:{left:8,right:8,top:30,bottom:6,containLabel:true},
    xAxis:[{type:'category',data:cats,axisLabel:{color:YLAB,fontSize:10.5,interval:0},axisLine:{lineStyle:{color:AXIS_LINE}},axisTick:{show:false}}],
    yAxis:[{type:'value',name:'户',nameTextStyle:{fontSize:9,color:AXIS_TXT},splitLine:{lineStyle:{color:AXIS_LINE}},axisLabel:{color:AXIS_TXT,fontSize:10}},{type:'value',name:'天',nameTextStyle:{fontSize:9,color:AXIS_TXT},splitLine:{show:false},axisLabel:{color:AXIS_TXT,fontSize:10}}],
    series:[{name:'覆盖用户(户)',type:'bar',yAxisIndex:0,barWidth:'44%',data:cov.map(function(c){return c.users;}),itemStyle:{borderRadius:[5,5,0,0],color:grad(SCEN_BAR[0],SCEN_BAR[1],true)}},
      {name:'天气命中(天)',type:'line',yAxisIndex:1,smooth:true,symbolSize:7,data:cats.map(function(n){return hit(n);}),lineStyle:{width:2.4,color:SCEN_LINE,shadowBlur:8,shadowColor:SCEN_LINE},itemStyle:{color:SCEN_LINE}}]});}

/* ===== 地图(SVG + 地形晕渲) ===== */
function _eachLL(g,cb){(function w(a){if(typeof a[0]==='number')cb(a[0],a[1]);else for(var i=0;i<a.length;i++)w(a[i]);})(g.coordinates);}
function _path(g,prj){function ring(c){var s='';for(var i=0;i<c.length;i++){var p=prj(c[i][0],c[i][1]);s+=(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1);}return s+'Z';}
  function poly(ps){var s='';for(var i=0;i<ps.length;i++)s+=ring(ps[i]);return s;}
  if(g.type==='Polygon')return poly(g.coordinates);if(g.type==='MultiPolygon'){var s='';for(var i=0;i<g.coordinates.length;i++)s+=poly(g.coordinates[i]);return s;}return '';}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
/* 方块格子地图:11 地市按地理方位排进 4×3 网格,铺满矩形面板,色深=可调能力 */
var CITY_GRID={'湖州':[0,0],'嘉兴':[1,0],'宁波':[2,0],'舟山':[3,0],'杭州':[0,1],'绍兴':[1,1],'金华':[2,1],'台州':[3,1],'衢州':[0,2],'丽水':[1,2],'温州':[2,2]};
function hexRgb(h){h=String(h).replace('#','');if(h.length===3)h=h[0]+h[0]+h[1]+h[1]+h[2]+h[2];return [parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)];}
var TILE_CSS=".tilemap{position:absolute;inset:4px;display:grid;grid-template-columns:repeat(4,1fr);grid-template-rows:repeat(3,1fr);gap:11px}"
+".tile{position:relative;border-radius:13px;border:1px solid rgba(140,170,225,.15);overflow:hidden;cursor:pointer;display:flex;flex-direction:column;justify-content:space-between;padding:13px 15px;transition:transform .2s,box-shadow .2s,border-color .2s;box-shadow:inset 0 1px 0 rgba(255,255,255,.05)}"
+".tile:hover{transform:translateY(-3px);border-color:var(--hb);box-shadow:0 14px 30px -12px rgba(0,0,0,.65)}"
+".tile .tn{font-size:14.5px;font-weight:600;color:#EAF2FA;letter-spacing:.02em}"
+".tile .tv{font-size:25px;font-weight:600;font-family:'Space Grotesk',sans-serif;color:#fff;line-height:1;font-variant-numeric:tabular-nums}"
+".tile .tv small{font-size:11px;color:#9DB1CC;font-weight:400;margin-left:5px}"
+".tile .tu{margin-top:4px;font-size:11px;color:#8DA1BE}"
+".tile .tbar{position:absolute;left:0;bottom:0;height:3px;background:var(--hb);box-shadow:0 0 8px var(--hb)}"
+".tile.sel{border-color:var(--sel);box-shadow:0 0 0 1px var(--sel),0 0 26px -4px var(--sel)}"
+".tile .tdot{position:absolute;right:13px;top:15px;width:7px;height:7px;border-radius:50%;background:var(--hb);box-shadow:0 0 9px var(--hb)}"
+".tile .trk{position:absolute;right:11px;bottom:11px;font-family:'Space Grotesk',sans-serif;font-size:11px;font-weight:700;color:var(--hb);opacity:.55;letter-spacing:.02em}";
/* 地图模式开关:window.MAP_MODE==='geo' → 真实浙江地形地图;否则 → 方块格子地图(默认) */
function renderMap(){return (window.MAP_MODE==='geo'?renderMapGeo:renderMapTile)();}

/* —— 真实地形地图(满不透明地形晕渲 + 发光海岸线 + 实心涟漪标记) —— */
function renderMapGeo(){if(!ZJ_REAL||!ZJ_REAL.features)return;var dash=DATA.dashboard;
  var byCity={};dash.by_city.forEach(function(c){byCity[c.city]=c;});var maxCap=Math.max.apply(null,dash.by_city.map(function(c){return c.wan;}))||1;
  var mnx=999,mxx=-999,mny=999,mxy=-999;ZJ_REAL.features.forEach(function(f){_eachLL(f.geometry,function(lng,lat){if(lng<mnx)mnx=lng;if(lng>mxx)mxx=lng;if(lat<mny)mny=lat;if(lat>mxy)mxy=lat;});});
  var W=1000,pad=30,lngSpan=(mxx-mnx)||1,latSpan=(mxy-mny)||1,cosLat=Math.cos((mny+mxy)/2*Math.PI/180)||0.86,H=Math.round((W-2*pad)*(latSpan/(lngSpan*cosLat))+2*pad);
  function prj(lng,lat){return [(lng-mnx)/lngSpan*(W-2*pad)+pad,(mxy-lat)/latSpan*(H-2*pad)+pad];}
  var sel=MAP_DRILL,P=['<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="xMidYMid meet" style="width:100%;height:100%;display:block">'];
  P.push('<defs><radialGradient id="sea" cx="50%" cy="46%" r="62%"><stop offset="0" stop-color="#0a2236"/><stop offset="1" stop-color="#061320"/></radialGradient></defs>');
  P.push('<rect width="'+W+'" height="'+H+'" fill="url(#sea)"/>');
  (function(){var RW=118.008378,RN=31.198782,RE=122.859378,RS=27.115782,tl=prj(RW,RN),br=prj(RE,RS);
    var clipD=ZJ_REAL.features.map(function(f){return _path(f.geometry,prj);}).join('');
    P.push('<defs><clipPath id="zjc">'+'<path d="'+clipD+'"/></clipPath></defs>');
    P.push('<image href="assets/zhejiang-relief.jpg" xlink:href="assets/zhejiang-relief.jpg" x="'+tl[0].toFixed(1)+'" y="'+tl[1].toFixed(1)+'" width="'+(br[0]-tl[0]).toFixed(1)+'" height="'+(br[1]-tl[1]).toFixed(1)+'" preserveAspectRatio="none" clip-path="url(#zjc)" opacity="1" pointer-events="none" style="filter:saturate(1.16) contrast(1.07) brightness(1.03)"/>');
    P.push('<path d="'+clipD+'" fill="none" stroke="rgba(193,228,250,.6)" stroke-width="1.5" stroke-linejoin="round" pointer-events="none" style="filter:drop-shadow(0 1px 5px rgba(60,140,195,.55))"/>');})();
  ZJ_REAL.features.forEach(function(f){var nm=f.properties.name,d=_path(f.geometry,prj),isSel=sel===nm;
    P.push('<path d="'+d+'" '+(isSel?'fill="'+MAP_SEL+'" fill-opacity="0.12"':'fill="none"')+' stroke="'+(isSel?MAP_SEL:'rgb(232,244,254)')+'" stroke-opacity="'+(isSel?'1':'0.22')+'" stroke-width="'+(isSel?'2':'0.6')+'" class="zj-region" data-city="'+esc(nm)+'" pointer-events="all" style="cursor:pointer"><title>'+esc(nm)+'</title></path>');});
  Object.keys(CITY_LL).forEach(function(nm){var c=byCity[nm]||{wan:0},ll=CITY_LL[nm];if(!ll)return;var p=prj(ll[0],ll[1]),r=5+15*Math.sqrt((c.wan||0)/maxCap),isHub=nm===HUB,x=p[0].toFixed(1),y=p[1].toFixed(1);
    var dotR=(isHub?5:3)+8*Math.sqrt((c.wan||0)/maxCap),col=isHub?MAP_SEL:MAP_BUBBLE;
    P.push('<circle cx="'+x+'" cy="'+y+'" r="'+dotR.toFixed(1)+'" fill="none" stroke="'+col+'" stroke-width="1.3" pointer-events="none"><animate attributeName="r" values="'+dotR.toFixed(1)+';'+(dotR+13).toFixed(1)+'" dur="2.9s" repeatCount="indefinite"/><animate attributeName="stroke-opacity" values="0.9;0" dur="2.9s" repeatCount="indefinite"/></circle>');
    P.push('<circle cx="'+x+'" cy="'+y+'" r="'+dotR.toFixed(1)+'" fill="'+col+'" fill-opacity="0.95" stroke="rgba(255,255,255,.6)" stroke-width="0.9" pointer-events="none" style="filter:drop-shadow(0 0 5px '+col+')"/>');
    P.push('<text x="'+x+'" y="'+(p[1]+dotR+13).toFixed(1)+'" text-anchor="middle" font-size="12.5" font-weight="600" fill="#EAF6FF" stroke="rgb(4,10,22)" stroke-opacity="0.92" stroke-width="3" paint-order="stroke" pointer-events="none">'+esc(nm)+(isHub?' ★':'')+'</text>');});
  P.push('</svg>');var el=document.getElementById('c_map');if(!el)return;el.innerHTML=P.join('');
  el.querySelectorAll('.zj-region').forEach(function(pa){pa.addEventListener('click',function(){var city=this.getAttribute('data-city');if(!CITY_LL[city])return;if(MAP_DRILL===city)exitDrill();else enterDrill(city);});});}

/* —— 方块格子地图(默认) —— */
function renderMapTile(){
  var el=document.getElementById('c_map');if(!el)return;
  if(!document.getElementById('tilemap-css')){var st=document.createElement('style');st.id='tilemap-css';st.textContent=TILE_CSS;document.head.appendChild(st);}
  var dash=DATA.dashboard,byCity={};dash.by_city.forEach(function(c){byCity[c.city]=c;});
  var maxCap=Math.max.apply(null,dash.by_city.map(function(c){return c.wan;}))||1,totalCap=0;dash.by_city.forEach(function(x){totalCap+=x.wan;});
  var rb=hexRgb(MAP_BUBBLE),sb=hexRgb(MAP_SEL),H='<div class="tilemap">';
  /* 按可调能力降序铺格子(高→低,左上→右下),非地理方位 */
  var order=Object.keys(CITY_GRID).sort(function(a,b){return ((byCity[b]||{}).wan||0)-((byCity[a]||{}).wan||0);});
  order.forEach(function(nm,gi){
    var col=gi%4,row=Math.floor(gi/4),c=byCity[nm]||{wan:0,u:0},ratio=Math.min(1,(c.wan||0)/maxCap),isHub=nm===HUB,sel=MAP_DRILL===nm,hb=isHub?MAP_SEL:MAP_BUBBLE,bc=isHub?sb:rb;
    var a=(0.06+0.5*ratio).toFixed(3),bg='linear-gradient(150deg,rgba('+bc[0]+','+bc[1]+','+bc[2]+','+a+'),rgba('+bc[0]+','+bc[1]+','+bc[2]+',0.015))';
    H+='<div class="tile'+(sel?' sel':'')+'" data-city="'+nm+'" style="grid-column:'+(col+1)+';grid-row:'+(row+1)+';background:'+bg+';--hb:'+hb+';--sel:'+MAP_SEL+'">'
      +'<div class="trk">#'+(gi+1)+'</div>'
      +'<div class="tn">'+nm+(isHub?' <span style="color:'+MAP_SEL+'">★</span>':'')+'</div><span class="tdot"></span>'
      +'<div><div class="tv">'+fmt(c.wan,1)+'<small>万千瓦</small></div><div class="tu">'+fmt(c.u||0,0)+' 户 · 占比 '+(100*(c.wan||0)/(totalCap||1)).toFixed(1)+'%</div></div>'
      +'<div class="tbar" style="width:'+(8+92*ratio).toFixed(0)+'%"></div></div>';
  });
  el.innerHTML=H+'</div>';
  el.querySelectorAll('.tile').forEach(function(t){t.addEventListener('click',function(){var city=this.getAttribute('data-city');if(MAP_DRILL===city)exitDrill();else enterDrill(city);});});
}
function enterDrill(city){MAP_DRILL=city;document.getElementById('mapBack').classList.add('show');document.getElementById('mapScope').textContent=city+' · 下钻视图';renderMap();
  var dash=DATA.dashboard,byCity={};dash.by_city.forEach(function(c){byCity[c.city]=c;});var ratio=((byCity[city]||{}).wan||0)/(dash.by_city.reduce(function(s,c){return s+c.wan;},0)||1);
  if(window.__showRank)window.__showRank();
  renderRank({ranking:dash.by_industry.map(function(x){return {name:x.ind,value:+(x.wan*ratio).toFixed(2)};}).sort(function(a,b){return b.value-a.value;}).slice(0,10)},city);}
/* 「← 返回全省」按钮:此前只有"再点一次同一个市"能退出下钻,按钮本身从未绑过 click,点了没反应 */
function bindMapBack(){var mb=document.getElementById('mapBack');if(mb&&!mb.__bound){mb.__bound=1;mb.addEventListener('click',function(){if(MAP_DRILL)exitDrill();});}}
function exitDrill(){MAP_DRILL=null;document.getElementById('mapBack').classList.remove('show');document.getElementById('mapScope').textContent='全省 · 11 地市';renderMap();renderRank(DATA.rank);}

function renderRoll(){var recs=DATA.userDetail.records.slice(0,30);var seq=recs.concat(recs);
  document.getElementById('rollList').innerHTML=seq.map(function(r,i){var idx=(i%recs.length)+1,noCls=idx===1?'no t1':idx===2?'no t2':idx===3?'no t3':'no';
    return '<div class="rrow"><span class="'+noCls+'">'+idx+'</span><span class="nm">'+r.userName+'<small>'+r.region+' · '+r.industry+'</small></span><span class="pl"><i style="background:'+planColor(r.assignedPlan)+'"></i>'+r.assignedPlan+'</span><span class="cap">'+fmt(r.capacityWan,2)+'</span></div>';}).join('');}
function renderDQ(){var box=document.getElementById('dqBox');var items=[{cap:'数据完整性',val:99.2,color:DQ_COLORS[0]},{cap:'实时可信度',val:97.6,color:DQ_COLORS[1]},{cap:'模型一致性',val:95.8,color:DQ_COLORS[2]}];
  box.innerHTML=items.map(function(it,i){return '<div class="item"><div class="dqring" id="dq'+i+'"></div><div class="cap">'+it.cap+'</div></div>';}).join('');
  items.forEach(function(it,i){var c=echarts.init(document.getElementById('dq'+i));charts['dq'+i]=c;
    c.setOption({series:[{type:'gauge',startAngle:225,endAngle:-45,radius:'90%',center:['50%','52%'],progress:{show:true,width:8,roundCap:true,itemStyle:{color:it.color,shadowBlur:10,shadowColor:it.color}},
      axisLine:{lineStyle:{width:8,color:[[1,'rgba(150,170,235,.13)']]}},pointer:{show:false},axisTick:{show:false},splitLine:{show:false},axisLabel:{show:false},anchor:{show:false},title:{show:false},
      detail:{valueAnimation:true,offsetCenter:[0,0],fontSize:21,fontWeight:600,color:'#fff',fontFamily:'Space Grotesk',formatter:function(v){return v.toFixed(1)+'%';}},data:[{value:it.val}]}]});});}

var focusables=[],fi=0;
function startFocus(){focusables=[].slice.call(document.querySelectorAll('.panel[data-focus]'));setInterval(function(){focusables.forEach(function(p){p.classList.remove('focus');});focusables[fi%focusables.length].classList.add('focus');fi++;},4200);}

function initTheme(){patchEcharts();setInterval(tick,1000);tick();
  renderKPI();renderPlan();renderIndustry();renderOverlap();renderCurve();renderRank(DATA.rank);renderScan();renderScen();renderMap();renderRoll();renderDQ();
  bindMapBack();
  fitStage();resizeAll();startFocus();window.addEventListener('resize',function(){fitStage();resizeAll();});}
