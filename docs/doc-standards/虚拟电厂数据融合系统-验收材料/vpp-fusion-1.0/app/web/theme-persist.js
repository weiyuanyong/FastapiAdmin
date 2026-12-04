/* VPP 浅深主题 · 持久化 + 切换即生效(不刷新页面)。大屏(指挥中心)恒深色——为深色而生,强转浅色看不清。 */
(function(){
  var KEY='vpp_theme';
  var DARK_ONLY=/dashboard-screen|[-_]screen\.html|大屏/i.test(location.pathname);  // 大屏类页恒深
  function saved(){ try{return localStorage.getItem(KEY);}catch(e){return null;} }
  function isLight(){ return !!(document.body && document.body.classList.contains('light')); }

  /* ── 主题重着色 ────────────────────────────────────────────────────────
     背景/边框/文字走 CSS 自定义属性,切 class 即时生效,无需干预。
     但 ECharts 配置项与部分内联样式里存的是「渲染那一刻」由 EXT.C / EXT.echartsBase()
     算出的十六进制值——它们被烤死在 option 和 style 属性里,不刷新就不会跟着主题变。
     这里按下表把它们就地换成当前主题的同位色。
     换法与"来源是哪个主题"无关:凡是表里任一色板的值,一律归到当前色板的同位值,
     因此幂等、可反复切换,也能兜住"切换后页面又自行重绘"的情况。            */
  var TOKENS=[               // [深色值, 浅色值] —— 与 ext-ui.js 的 DARK/LIGHT 色板一一对应
    ['#38BDF8','#0369A1'],   // cyan  主色
    ['#2DD4BF','#0F766E'],   // teal
    ['#F6B83C','#B45309'],   // amber
    ['#9B8CFA','#6D28D9'],   // violet
    ['#34D399','#047857'],   // mint
    ['#F4789B','#BE185D'],   // rose
    /* FAIL / 错误态的淡红(12 个页面在用:自检总判、状态计数、柱图与 tooltip、登录页报错条)。
       原先不在表内 —— 面板底随主题翻白后它仍是淡珊瑚红,白底上只有 1.85:1,数字和 FAIL 字样都糊。
       映射目标 #991B1B 全站未被占用,双向映射不会误伤(白底约 7:1)。 */
    ['#FCA5A5','#991B1B'],   // FAIL / error 前景
    ['#93A6C4','#475569'],   // ink-2 次级文字
    ['#5A6E8E','#64748B'],   // ink-3 三级文字(资源色板"未分类"同值)
    ['#8aa0bf','#475569'],   // 图表轴/图例文字(echartsBase._AT)

    /* ── 图表内两个"淡色文字"常量 ────────────────────────────────
       YL/YLAB=#AEBED6(横向柱图左侧类目名,15 个页面在用)与
       柱图右侧数值标签 #CFE0EE(9 个页面在用),原先都不在表内:
       面板底色随主题翻白了,这两处文字仍是浅灰蓝,白底上对比度只有
       1.89:1 / 1.35:1 —— 就是"亮色模式下柱状图左右两边字太淡"的根因。
       全站这两个值只出现在 ECharts 的 color 属性里(无背景/边框用途),
       映射目标 #2C3E52 / #1F3346 全站未被占用,双向映射不会误伤。 */
    ['#AEBED6','#2C3E52'],   // 类目名   白底对比度 1.89 → 10.95
    ['#CFE0EE','#1F3346'],   // 数值标签 白底对比度 1.35 → 12.96
    ['#E9F1F9','#1E293B'],   // 主文字 / tooltip 文字
    ['rgba(140,170,225,.10)','rgba(30,41,59,.10)'],    // 轴线与网格(_AX)
    ['rgba(8,12,24,.94)','rgba(255,255,255,.97)'],     // tooltip 底
    ['rgba(56,189,248,.32)','rgba(3,105,161,.35)'],    // tooltip 边框

    /* ── 压在亮色渐变上的"近黑前景色" ────────────────────────────
       徽章/主按钮/图例圆点这类元素,深色主题下是「亮青绿渐变底 + 近黑字」。
       切到浅色主题后,渐变底被上面几行换成了深蓝/深青,而这些近黑前景色
       原先不在表内,于是变成「深底 + 深字」——锁定页里大量按钮、标签在
       日间模式下看不清,根因就在这里。补进表内即整体翻白。
       浅色侧不用纯 #FFFFFF:该值在两个主题里都有正当用途(开关滑块、
       勾选框等),反向映射会误伤;改用视觉等同于白、但全站未被占用的值。 */
    ['#04101c','#FCFDFF'],   // 主渐变按钮/徽章前景(34 处)
    ['#070D18','#FBFCFE'],   // 环形图扇区描边(10 处)
    ['#0A1424','#F1F5F9'],   // 深色区块底(9 处)
    ['#05101c','#FCFDFD'],   // 同类前景
    ['#180a0a','#FCFDFE'],   // 暖色渐变上的近黑前景

    /* ── 锁定页 <style> 块里写死的"下沉面"底色 ────────────────────
       20/24 个锁定页把筛选条 .fld、AI 解读分段 .ai-seg 这类下沉面的底色
       直接写成 rgba(9,16,30,.x) 一类的近黑深蓝,既没走 CSS 变量,也不在
       本表内 —— 浅色主题下整片保持黑底,就是"日间模式黑黢黢"的来源。
       补进表内后由下面的 recolorStyles() 就地翻成浅灰面,文字仍走
       var(--ink) 系列(theme-light.css 已翻成深色),即"黑字 + 明亮底"。 */
    ['rgba(9,16,30,.7)',  'rgba(241,245,249,.95)'],
    ['rgba(9,16,30,.6)',  'rgba(241,245,249,.9)'],
    ['rgba(9,16,30,.55)', 'rgba(241,245,249,.85)'],
    ['rgba(9,16,30,.5)',  'rgba(241,245,249,.8)'],
    ['rgba(9,16,30,.4)',  'rgba(241,245,249,.7)'],
    ['rgba(8,14,26,.7)',  'rgba(238,242,247,.95)'],
    ['rgba(8,14,26,.66)', 'rgba(238,242,247,.9)'],
    ['rgba(8,14,26,.5)',  'rgba(238,242,247,.8)'],
    ['rgba(16,26,44,.5)', 'rgba(236,241,247,.8)'],
    ['rgba(12,20,36,.62)','rgba(237,242,248,.88)'],
    ['#060B14','#F4F7FB'],
    ['#040810','#F2F6FA']
    /* 注:rgba(0,0,0,.6~.72) 是遮罩层,两个主题下都该压暗,不入表。 */
  ];
  // 注:浅色的 #475569 同时是 ink-2 与轴文字的取值,反向(浅→深)按表序优先归为 ink-2,
  //    两者同为弱化灰蓝,视觉无差别。
  function esc(s){ return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); }
  var RE=TOKENS.map(function(t){ return [new RegExp(esc(t[0]),'ig'), new RegExp(esc(t[1]),'ig')]; });

  // 把字符串里出现的任意色板值换成当前主题同位值
  function recolorStr(s){
    var L=isLight();
    for(var i=0;i<TOKENS.length;i++) s=s.replace(RE[i][L?0:1], TOKENS[i][L?1:0]);
    return s;
  }
  /* ── 浅色主题下"图形"与"文字"分色板 ──────────────────────────────
     上面 TOKENS 的浅色侧是按「当小字用」定的 -700 阶(白底 5~7:1,过 WCAG AA 的 4.5)。
     可这套色同时也被灌进了 ECharts 的 lineStyle/itemStyle/areaStyle:折线、柱子、
     色块整片压成深藏蓝/深墨绿/深褐,浅色主题的图表看着又闷又重 —— 这就是
     「亮色模式下图表颜色太深」。
     WCAG 对"非文字图形"(1.4.11)只要求 3:1,不是 4.5:1。所以图形单独降一阶到 -600,
     白底落在 3.7~4.2:1,既明显提亮又仍在门槛之上;文字仍走 TOKENS 的 -700,不动。
     下表是「TOKENS 浅色值 → 图形浅色值」,由 chartStr() 在 TOKENS 之后再叠一层。 */
  var CHART=[
    ['#0369A1','#0284C7'],   // cyan   5.93 → 4.10
    ['#0F766E','#0D9488'],   // teal   5.47 → 3.74
    ['#B45309','#C86A08'],   // amber  5.02 → 3.80
    ['#6D28D9','#8B5CF6'],   // violet 7.10 → 4.23
    ['#047857','#059669'],   // mint   5.48 → 3.77
    ['#BE185D','#E1467F']    // rose   6.04 → 3.90
  ];
  var CRE=CHART.map(function(t){ return [new RegExp(esc(t[0]),'ig'), new RegExp(esc(t[1]),'ig')]; });
  /* TOKENS 里 #04101c → #FCFDFF 那条(近黑前景翻白)对 DOM 是对的:浅色下渐变按钮/徽章
     的底被换成了深色,前景就该翻白。可图表里 #04101c 只出现在一个地方 ——
     峰/谷 markPoint 气泡的 label(全站 5 个页面,气泡底恒为 amber 或 mint)。
     气泡底走的是上面的图形色板、是中间调,白字压上去只有 3.70~3.74:1,
     标记里的数字就糊了;仍用近黑字反而是 5.04~5.08:1。
     所以图表这条通道单独把它按回近黑 —— 深色主题下气泡底是亮色,近黑字本来就对(约 10:1),
     两个主题就都是"中间调/亮色底 + 近黑字",不再翻面。 */
  var NEARBLK=new RegExp(esc('#FCFDFF'),'ig');
  // 图形取色:浅色 = 先按 TOKENS 归位再降一阶;深色 = 先升回 -700 再交给 TOKENS 归位。两向都幂等。
  function chartStr(s){
    var i;
    if(isLight()){ s=recolorStr(s); for(i=0;i<CHART.length;i++) s=s.replace(CRE[i][0], CHART[i][1]); s=s.replace(NEARBLK,'#04101c'); }
    else { for(i=0;i<CHART.length;i++) s=s.replace(CRE[i][1], CHART[i][0]); s=recolorStr(s); }
    return s;
  }
  /* option 里文字和图形是混在一起的(label.color 是文字,itemStyle.color 是图形),
     按属性名分流:进了 textStyle/label/axisLabel/… 就切回文字色板,进了
     itemStyle/lineStyle/areaStyle/… 切回图形色板,其余继承父级。
     两张表里只放"容器名",不放 color/borderColor 这类叶子名 —— 叶子名一放进去,
     label:{color:…} 里的 color 就会把刚切成文字的上下文又翻回图形,反而错。 */
  var TXTKEY=/^(textStyle|label|endLabel|axisLabel|nameTextStyle|rich|upperLabel|detail|title|subtextStyle)$/;
  var GFXKEY=/^(itemStyle|lineStyle|areaStyle|inRange|outOfRange|handleStyle|controlStyle|checkpointStyle|iconStyle|shadowStyle|crossStyle|splitLine|axisLine|axisTick|splitArea|dataBackground|selectedDataBackground)$/;
  // 深度遍历 option:只动字符串,函数(formatter)与数值原样保留
  // 图表里的文字:与 DOM 同一套色板,只是同样不把 #04101c 翻白(见上,markPoint 气泡的 label 走的正是这条)
  function chartTxt(s){ s=recolorStr(s); return isLight()?s.replace(NEARBLK,'#04101c'):s; }

  /* 峰/谷 markPoint 气泡再单独提一档。
     气泡跟折线柱子不是一回事:折线要压得住白底(-600 档 3.7~4.2:1 正合适),
     气泡是个 40~46px 的实心大色块、里面还压着数字 —— 同样的 -600 档糊成一坨深褐/深绿,
     显得比线还重。这里让它再亮一档到白底 2.65~2.69:1:块面够大,2.6 档照样一眼看见,
     而里面的近黑数字从 5.04/5.08 升到 7.13/7.24:1,更清楚。
     只作用于 markPoint 里的图形色,折线/柱子/面积仍走上面的 CHART 档。 */
  var MARK=[
    ['#C86A08','#E08A16'],   // 峰 amber  白底 3.80 → 2.69,近黑字压其上 5.04 → 7.13
    ['#059669','#10B57F']    // 谷 mint   白底 3.77 → 2.65,近黑字压其上 5.08 → 7.24
  ];
  var MRE=MARK.map(function(t){ return [new RegExp(esc(t[0]),'ig'), new RegExp(esc(t[1]),'ig')]; });
  function markStr(s){
    var i;
    if(isLight()){ s=chartStr(s); for(i=0;i<MARK.length;i++) s=s.replace(MRE[i][0], MARK[i][1]); }
    else { for(i=0;i<MARK.length;i++) s=s.replace(MRE[i][1], MARK[i][0]); s=chartStr(s); }
    return s;
  }
  var MARKKEY=/^(markPoint|markArea)$/;

  function recolorAny(v, txt, mk){
    if(typeof v==='string') return txt?chartTxt(v):(mk?markStr(v):chartStr(v));
    if(!v || typeof v!=='object') return v;
    if(Object.prototype.toString.call(v)==='[object Array]'){
      for(var i=0;i<v.length;i++) v[i]=recolorAny(v[i], txt, mk);
      return v;
    }
    for(var k in v){ if(Object.prototype.hasOwnProperty.call(v,k)){
      var t = TXTKEY.test(k) ? true : (GFXKEY.test(k) ? false : txt);
      v[k]=recolorAny(v[k], t, mk || MARKKEY.test(k));
    } }
    return v;
  }
  /* 页内 <style> 块:锁定页各自把下沉面底色、渐变上的近黑前景写死在这里,
     这些既不是内联 style 也不是 ECharts option,原来两条重着色通道都够不着。
     link 进来的 vpp-ui.css / theme-light.css 不动(它们本来就分主题写)。 */
  function recolorStyles(){
    var els=document.querySelectorAll('style');
    for(var i=0;i<els.length;i++){
      var t=els[i].textContent;
      if(!t || (t.indexOf('#')<0 && t.indexOf('rgba(')<0)) continue;
      var n=recolorStr(t);
      if(n!==t) els[i].textContent=n;
    }
  }
  // 内联样式(KPI 数字、状态点、数据说明面板等由 EXT.C 直接写进 style 的取色)
  function recolorDom(){
    var els=document.querySelectorAll('[style]');
    for(var i=0;i<els.length;i++){
      var s=els[i].getAttribute('style');
      if(!s || (s.indexOf('#')<0 && s.indexOf('rgba(')<0)) continue;
      var n=recolorStr(s);
      if(n!==s) els[i].setAttribute('style', n);
    }
  }
  // 给实例的 setOption 包一层:页面后续的定时刷新/交互重绘若仍带旧色板值,一并归位
  function wrapSetOption(inst){
    if(!inst || inst.__vppThemed) return;
    inst.__vppThemed=true;
    var raw=inst.setOption;
    inst.setOption=function(opt){
      var a=[].slice.call(arguments);
      a[0]=recolorAny(opt);
      return raw.apply(this,a);
    };
  }
  function recolorCharts(){
    if(!window.echarts || !echarts.getInstanceByDom) return;
    var doms=document.querySelectorAll('[_echarts_instance_]');
    for(var i=0;i<doms.length;i++){
      var inst=echarts.getInstanceByDom(doms[i]);
      if(!inst) continue;
      wrapSetOption(inst);
      try{ var o=inst.getOption(); if(o) inst.setOption(recolorAny(o)); }catch(e){}
    }
  }
  // 切主题后才创建的图表:由 init 处直接接管
  function patchInit(){
    if(!window.echarts || echarts.__vppThemed) return;
    echarts.__vppThemed=true;
    var rawInit=echarts.init;
    echarts.init=function(){ var inst=rawInit.apply(this,arguments); wrapSetOption(inst); return inst; };
  }

  /* ── 给页面用的取色工具 VPP_TONE ──────────────────────────────────
     页面自己的语义色板(行业分类色、温度色带、场景配色…)不在上面的 TOKENS 表内 ——
     它们是页面私有的含义色,主题引擎无从知道该往哪儿归位,只能由页面在浅色下自行降档。
     这类降档以前每页各写一套,标准还不统一(有的按 -700、有的写死 HSL 的 L=42%),
     于是同一页里既有近黑又有隐形。这里给一个统一实现:
       保留色相与饱和度不动,只按「白底 WCAG 对比度 = target」反解 HSL 的 L。
     注意 HSL 的 L 不是感知亮度 —— 同样 L=42%,黄绿是 2.53:1、蓝紫是 10.25:1,
     所以必须按对比度反解,不能直接给 L。
     入参:'#RRGGBB',或 {h:色相度数, s:饱和度 0~1}(按色相铺色的场景用后者)。
     出参:'hsl(h,s%,l%)' —— 刻意不返回十六进制,这样它不会撞上 TOKENS/CHART 表,
           重着色通道不会再对它做二次替换。 */
  function _sr(x){ return x<=0.03928 ? x/12.92 : Math.pow((x+0.055)/1.055,2.4); }
  function _hsl2rgb(h,sa,l){
    h=((h%360)+360)%360/360;
    var C=(1-Math.abs(2*l-1))*sa, X=C*(1-Math.abs((h*6)%2-1)), m=l-C/2,
        t=[[C,X,0],[X,C,0],[0,C,X],[0,X,C],[X,0,C],[C,0,X]][Math.floor(h*6)%6];
    return [t[0]+m,t[1]+m,t[2]+m];
  }
  function _lumHSL(h,sa,l){ var r=_hsl2rgb(h,sa,l); return .2126*_sr(r[0])+.7152*_sr(r[1])+.0722*_sr(r[2]); }
  function _hex2hsl(hex){
    var q=String(hex).replace('#',''), p=[0,2,4].map(function(i){return parseInt(q.substr(i,2),16)/255;});
    var mx=Math.max.apply(null,p), mn=Math.min.apply(null,p), d=mx-mn, l=(mx+mn)/2, h=0,
        sa=d===0?0:d/(1-Math.abs(2*l-1));
    if(d!==0) h = mx===p[0] ? 60*(((p[1]-p[2])/d)%6) : mx===p[1] ? 60*((p[2]-p[0])/d+2) : 60*((p[0]-p[1])/d+4);
    return [(h+360)%360, sa];
  }
  window.VPP_TONE=function(input,target){
    var h,sa;
    if(input && typeof input==='object'){ h=input.h; sa=(input.s==null?0.62:input.s); }
    else { var t=_hex2hsl(input); h=t[0]; sa=t[1]; }
    target=target||2.8;
    var lo=0.05, hi=0.97, mid=0.5;
    for(var i=0;i<22;i++){ mid=(lo+hi)/2;
      if(1.05/(_lumHSL(h,sa,mid)+0.05) > target) lo=mid; else hi=mid; }   /* L 越大越浅、对比度越小 */
    return 'hsl('+h.toFixed(0)+','+(sa*100).toFixed(0)+'%,'+(mid*100).toFixed(1)+'%)';
  };

  document.addEventListener('DOMContentLoaded', function(){
    if(!DARK_ONLY && saved()==='light' && document.body) document.body.classList.add('light');
    patchInit();
    window.addEventListener('vpp:themechange', function(){ patchInit(); recolorStyles(); recolorDom(); recolorCharts(); });

    /* 首屏也要跑一遍重着色。
       原来只在「点主题按钮」时重着色 —— 直接以浅色主题打开页面(localStorage
       记着 light)时,静态 HTML 里烤死的深色前景压根没被处理过,于是"切过来
       看着正常、刷新一下又不对了"。这里在首屏补跑:
         · DOMContentLoaded 抓静态标记;
         · load 与两次延时抓异步渲染(p 页多在 MDReady 之后才写 DOM)。
       重着色本身幂等且方向无关,重复跑没有副作用。                    */
    if(isLight()){
      var sweep=function(){ recolorStyles(); recolorDom(); recolorCharts(); };
      sweep();
      window.addEventListener('load', sweep);
      setTimeout(sweep, 400); setTimeout(sweep, 1400);
    }

    /* 供页面调用:自己在 themechange 里重新渲染过 DOM 的页面,新写进去的
       内联色值(比如 style="--c1:#34D399")没经过本次重着色扫描 —— 本轮 sweep 已经跑完了。
       重画完调一次这个,把新节点补进来。幂等,可重复调用。 */
    window.VPP_RECOLOR=function(){ try{recolorStyles();recolorDom();recolorCharts();}catch(e){} };

    var btn=document.getElementById('vTheme');
    if(btn) btn.addEventListener('click', function(){
      // vpp-shell.js 的 onclick 已切好 body.light,此处延后一拍读取切换后的状态并落盘
      setTimeout(function(){
        var isL=isLight();
        try{localStorage.setItem(KEY, isL?'light':'dark');}catch(e){}
        try{window.dispatchEvent(new CustomEvent('vpp:themechange',{detail:{theme:isL?'light':'dark'}}));}catch(e){}
      },0);
    });
  });
})();
