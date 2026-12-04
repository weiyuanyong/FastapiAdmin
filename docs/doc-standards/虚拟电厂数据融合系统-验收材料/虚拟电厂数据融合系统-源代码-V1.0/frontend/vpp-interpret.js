/* ===== VPP 深度解读引擎(规则模板拼接 · 智能分析引擎深度解读) =====
   解读库:window.VPP_TPL_{FORECAST,CAPACITY,SIM,SCENARIO,GOVERN}(各 agent 生成)
   用法:
     VPP.interpret({dom, tags:[], data:{}, topics?, max?}) → [{topic,text,id}]
     VPP.renderInterpret(el, opts)            → 渲染分段(可选打字机流式)
   标签匹配:模板 tags 为触发条件(子集匹配:模板的每个 tag 都在 ctx.tags 里才命中);tags 为空=通用,任何上下文可用。
   选取:每个 topic 取"标签最具体(命中 tag 最多)"的一条,同分随机(每次解读略有不同)。
*/
window.VPP = window.VPP || {};
(function(){
  var VPP = window.VPP;
  function lib(){ return [].concat(
    window.VPP_TPL_FORECAST||[], window.VPP_TPL_CAPACITY||[], window.VPP_TPL_SIM||[],
    window.VPP_TPL_SCENARIO||[], window.VPP_TPL_GOVERN||[]); }

  function fmt(v){ if(v==null) return '—';
    if(typeof v==='number'){ var s=(Math.abs(v)>=100?v.toFixed(0):v.toFixed(2)); return s.replace(/\.00$/,'').replace(/\B(?=(\d{3})+(?!\d))/g,','); }
    return String(v); }
  /* ===== 关键信息着色 =====
     解读正文原本整段同色,数值与结论词淹没在长句里。这里做两件事:
     1) 占位符替换出来的数值统一包 .intp-v(等宽+高亮色);
     2) 结论/风险类词按语义分四色,单次扫描、按长词优先,避免嵌套重复包裹。 */
  var HL_MAP={}, HL_RE=null;
  (function(){
    var G={
      'intp-good':['超额覆盖','满足判定成立','稳态消纳','可满足','已满足','达标','富余','冗余','优质','可信度高','正向','闭合'],
      'intp-warn':['抗扰动能力弱','不确定性','资源集中度','集中度','波动','风险','警示','复核','退出','偏低','承压','P1'],
      /* 「缺口」是中性业务名词(缺口规模/缺口覆盖率),不着负面色,只标真正的负面判定 */
      'intp-bad' :['不能依赖','无法','未满足','不满足','不足','失约','告警','P0'],
      'intp-act' :['研判','建议','须在','必须','应同步','优先调用','扩容','储备','预案']
    };
    var words=[];
    Object.keys(G).forEach(function(cls){ G[cls].forEach(function(w){ if(!HL_MAP[w]){HL_MAP[w]=cls; words.push(w);} }); });
    words.sort(function(a,b){ return b.length-a.length; });   /* 长词优先,防「缺口闭合」被拆成两段 */
    HL_RE=new RegExp(words.map(function(w){return w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}).join('|'),'g');
  })();
  /* 只在"未插入任何标签的原始模板文本"上跑,替换后的片段不会被再次扫描 */
  function hilite(text){ return String(text).replace(HL_RE, function(m){ return '<span class="'+HL_MAP[m]+'">'+m+'</span>'; }); }

  function fill(text, data){ data=data||{}; return String(text).replace(/\{(\w+)\}/g, function(m,k){
    return data[k]!=null ? '<b class="intp-v">'+fmt(data[k])+'</b>' : '<span class="intp-blank">—</span>'; }); }

  /* 打字机按"可见字符数"截断,遇标签整段输出并自动闭合,避免半截标签渲染成乱码 */
  function visLen(html){ return String(html).replace(/<[^>]*>/g,'').length; }
  function htmlPrefix(html,n){
    var out='',stack=[],i=0,c=0;
    while(i<html.length&&c<n){
      if(html.charAt(i)==='<'){
        var e=html.indexOf('>',i); if(e<0) break;
        var tag=html.slice(i,e+1); out+=tag;
        var m=tag.match(/^<\/?\s*([a-zA-Z][\w-]*)/);
        if(m){ if(tag.charAt(1)==='/') stack.pop(); else if(!/\/>$/.test(tag)) stack.push(m[1]); }
        i=e+1;
      }else{ out+=html.charAt(i); i++; c++; }
    }
    for(var k=stack.length-1;k>=0;k--) out+='</'+stack[k]+'>';
    return out;
  }
  function nmatch(tpl, ctxTags){ if(!tpl.tags||!tpl.tags.length) return 0; // 返回命中tag数;-1=不命中
    for(var i=0;i<tpl.tags.length;i++){ if(ctxTags.indexOf(tpl.tags[i])<0) return -1; } return tpl.tags.length; }

  VPP.interpret = function(opts){
    opts=opts||{}; var ctxTags=opts.tags||[], data=opts.data||{};
    var pool=lib().filter(function(t){
      if(opts.dom && t.dom!==opts.dom && !(opts.doms&&opts.doms.indexOf(t.dom)>=0)) return false;
      return nmatch(t,ctxTags)>=0; });   // -1=有tag但不命中 → 排除;0=通用;>0=命中
    var byTopic={}; pool.forEach(function(t){ (byTopic[t.topic]=byTopic[t.topic]||[]).push(t); });
    var paras=[]; var topicOrder=opts.topics||Object.keys(byTopic);
    topicOrder.forEach(function(topic){
      var cands=byTopic[topic]; if(!cands||!cands.length) return;
      var best=-2; cands.forEach(function(c){ var s=nmatch(c,ctxTags); if(s>best)best=s; });
      var top=cands.filter(function(c){ return nmatch(c,ctxTags)===best; });
      /* 同分候选里优先挑「占位符都能取到值」的:否则 {x} 会被填成「—」留在句中,
         出现「累计响应—万千瓦时」这类读不通的句子。全都缺值时退回原行为。 */
      var full=top.filter(function(c){
        var ks=String(c.text).match(/\{(\w+)\}/g)||[];
        for(var i=0;i<ks.length;i++){ if(data[ks[i].slice(1,-1)]==null) return false; }
        return true; });
      /* 全部候选都缺值时略过该主题:与其留一句「累计响应—万千瓦时」,不如少一条。 */
      if(!full.length) return;
      var pick=full[Math.floor(Math.random()*full.length)];
      paras.push({topic:topic, text:fill(hilite(pick.text),data), id:pick.id});
    });
    if(opts.max) paras=paras.slice(0,opts.max);
    return paras;
  };

  // 渲染:分段标题+正文,可选打字机流式(stream:true)、可选输出完折叠收起(collapse:true)
  VPP.renderInterpret = function(el, opts){
    if(!el) return; opts=opts||{};
    var paras=VPP.interpret(opts);
    if(!paras.length){ el.innerHTML='<div class="muted" style="padding:10px 4px">暂无匹配解读(引擎未加载或场景无覆盖)</div>'; return; }
    var body=paras.map(function(p,i){
      return '<div class="intp-sec"><div class="intp-h"><span class="intp-no">'+('0'+(i+1)).slice(-2)+'</span>'+p.topic+'</div><div class="intp-t" data-full="'+encodeURIComponent(p.text)+'">'+(opts.stream?'':p.text)+'</div></div>';
    }).join('');
    el.innerHTML = (opts.collapse? '<div class="intp-fold" style="display:none"><span class="intp-chev">▸</span><span class="intp-foldt"></span></div>':'')
      + '<div class="intp-body">'+body+'</div>';
    var fold=el.querySelector('.intp-fold'), bodyEl=el.querySelector('.intp-body'),
        chev=el.querySelector('.intp-chev'), foldt=el.querySelector('.intp-foldt');
    function setCollapsed(c){ if(!bodyEl)return; bodyEl.classList.toggle('collapsed',c);
      if(chev)chev.textContent=c?'▸':'▾';
      if(foldt)foldt.textContent=c?('解读完成 · '+paras.length+' 段研判 · 点击展开'):'收起解读'; }
    if(fold)fold.onclick=function(){ setCollapsed(!bodyEl.classList.contains('collapsed')); };
    function finish(){ if(opts.collapse&&fold){ fold.style.display='flex'; setCollapsed(true); } }
    if(opts.stream){ // 逐段打字机,全部打完后 finish()
      var secs=[].slice.call(el.querySelectorAll('.intp-t')), si=0;
      (function next(){ if(si>=secs.length){ finish(); return; } var s=secs[si], full=decodeURIComponent(s.getAttribute('data-full')), vlen=visLen(full), j=0;
        (function type(){ s.innerHTML=htmlPrefix(full,j); j+=Math.max(2,Math.round(vlen/40));
          if(j<vlen){ setTimeout(type, 22); } else { s.innerHTML=full; si++; setTimeout(next, 120); } })();
      })();
    } else { finish(); }
    return paras.length;
  };

  // 常用标签计算助手(页面把真实数据传进来,得到 ctx.tags) —— 引擎对未知数据宽容
  VPP.tags = {
    level: function(v,hi,lo){ return 'level:'+(v>=hi?'high':v<=lo?'low':'mid'); },
    trend: function(v){ return 'trend:'+(v>0.5?'up':v<-0.5?'down':'flat'); },
    sim: function(sm){ sm=sm||{}; var t=[]; var comp=+sm.completion||0;
      t.push('coverage:'+(comp>=110?'over':comp>=98?'meet':'short'));
      if(sm.quality!=null) t.push('quality:'+(sm.quality>=80?'good':sm.quality>=65?'normal':'poor'));
      if(sm.satisfiable!=null) t.push('satisfiable:'+(sm.satisfiable?'yes':'no'));
      if(comp<90) t.push('risk:p0'); else if(+sm.quality<65) t.push('risk:p1'); else t.push('risk:p2');
      if(sm.scene) t.push('scene:'+sm.scene);
      return t; }
  };
})();
