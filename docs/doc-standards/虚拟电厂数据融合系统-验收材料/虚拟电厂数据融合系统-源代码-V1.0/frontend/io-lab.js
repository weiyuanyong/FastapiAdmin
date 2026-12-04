/* ===== 输入输出解算页公共构件 =====
   供各解算页复用：折叠卡、统计卡、符号说明行、文献条目、MathML 公式排版。
   公式采用 MathML 原生排版（各主流浏览器均已支持 MathML Core），
   不依赖第三方库，排版效果与论文、公文中的公式一致。                        */

window.IOLAB = (function () {

  // 折叠卡：默认收起，点击标题行展开
  function fold(title, sub, body) {
    return '<details class="fold"><summary>' + title
      + '<span class="sub">' + sub + '</span><span class="ar">&#9650;</span></summary>'
      + '<div class="body">' + body + '</div></details>';
  }

  // 统计卡
  function st(k, v, u, col, s) {
    return '<div class="stat"><div class="k">' + k + '</div>'
      + '<div class="v" style="color:' + col + '">' + v + '<small>' + u + '</small></div>'
      + '<div class="s">' + s + '</div></div>';
  }

  // 符号说明表的一行
  function nom(sym, mean, unit) {
    return '<tr><td class="sym">' + sym + '</td><td>' + mean + '</td><td class="u">' + unit + '</td></tr>';
  }

  // 文献条目
  function cite(n, txt, use) {
    return '<div class="cite"><span class="no">[' + n + ']</span>' + txt
      + '<div style="padding-left:20px;color:var(--ink-3);font-size:11px;margin-top:2px">用途：'
      + use + '</div></div>';
  }

  /* 单字母变量的兜底处理。
     浏览器的 MathML 实现会把只含一个字符的 <mi> 自动映射到 Unicode 的
     数学字母数字符号区（G 映射为 U+1D43A），以此实现变量的斜体。
     一旦所在机器的字体没有覆盖该字块，这些字符就会整个消失——
     公式框还在、高度也正常，但变量看不见，只测高度查不出来。
     这里给单字符 <mi> 加上 mathvariant="normal" 关掉该映射，
     字符按普通拉丁字母渲染，斜体改由 CSS 的 font-style 给出。
     判断"单字符"时，实体（如表示 δ 的那种）先折成一个字符再数长度。   */
  function fixMi(ml) {
    return String(ml).replace(/<mi>([^<]+)<\/mi>/g, function (m, c) {
      var n = c.replace(/&#\d+;|&#x[0-9a-fA-F]+;|&[a-zA-Z]+;/g, 'x');
      return n.length === 1 ? '<mi mathvariant="normal">' + c + '</mi>' : m;
    });
  }

  // 编号公式：no 为式号，mathml 为公式体，cap 为"式中，…"的说明
  function fml(no, mathml, cap) {
    return '<span class="fml"><span class="no">(' + no + ')</span>'
      + '<math display="block">' + fixMi(mathml) + '</math>'
      + (cap ? '<span class="cap">' + cap + '</span>' : '') + '</span>';
  }

  var SUM = function (sub) { return '<munder><mo>&#8721;</mo><mi>' + sub + '</mi></munder>'; };
  var MUL = '<mo>&#8901;</mo>';

  // 输入控件改动后加琥珀色边框，便于辨认当前偏离默认值的参数
  function markDirty() {
    [].forEach.call(document.querySelectorAll('input[data-def],select[data-def]'), function (i) {
      var d = i.getAttribute('data-def');
      var same = (i.tagName === 'SELECT') ? (i.value === d) : (parseFloat(i.value) === parseFloat(d));
      i.classList.toggle('dirty', !same);
    });
  }

  return { fold: fold, st: st, nom: nom, cite: cite, fml: fml, fixMi: fixMi, SUM: SUM, MUL: MUL,
           markDirty: markDirty };
})();
