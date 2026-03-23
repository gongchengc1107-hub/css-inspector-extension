let _dpr = 1;
let _tabId = null;
let _annotations = [];
let _pageElems = [];
let _figmaRows = [];
let _figmaValueIndex = {};
let _pageTokens = {};
let _rowMeta = {};

(function initTheme() {
  function applyTheme(theme) {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isLight = theme === 'light' || (theme === 'system' && !prefersDark);
    document.documentElement.classList.toggle('light', isLight);
    const btnLight = document.getElementById('btnLight');
    const btnDark  = document.getElementById('btnDark');
    if (btnLight) btnLight.style.color = isLight ? 'var(--accent)' : '';
    if (btnDark)  btnDark.style.color  = !isLight ? 'var(--accent)' : '';
  }
  chrome.storage.local.get('theme', ({ theme }) => {
    applyTheme(theme || 'system');
    const btnLight = document.getElementById('btnLight');
    const btnDark  = document.getElementById('btnDark');
    if (btnLight) btnLight.addEventListener('click', () => {
      chrome.storage.local.set({ theme: 'light' });
      applyTheme('light');
    });
    if (btnDark) btnDark.addEventListener('click', () => {
      chrome.storage.local.set({ theme: 'dark' });
      applyTheme('dark');
    });
  });
})();

function esc(v) {
  if (v === null || v === undefined || v === '') return '—';
  return String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function cssColorToHex(str) {
  const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!m) return str;
  const hex = '#' + [m[1],m[2],m[3]].map(n => (+n).toString(16).padStart(2,'0')).join('').toUpperCase();
  const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
  return a < 1 ? 'rgba(' + m[1] + ',' + m[2] + ',' + m[3] + ',' + a + ')' : hex;
}
function buildPageRows(elems) {
  if (!elems || !elems.length) return [];
  const PROP_MAP = {
    fontSize:        { label:'font-size',     fmt: v => v },
    fontWeight:      { label:'font-weight',   fmt: v => v },
    color:           { label:'color',         fmt: v => cssColorToHex(v) },
    backgroundColor: { label:'background',    fmt: v => v === 'rgba(0, 0, 0, 0)' ? '' : cssColorToHex(v) },
    borderRadius:    { label:'border-radius', fmt: v => v === '0px' ? '' : v },
  };
  const rows = [];
  for (const el of elems) {
    for (const [key, { label, fmt }] of Object.entries(PROP_MAP)) {
      const raw = el.styles[key];
      if (!raw || raw === 'normal' || raw === 'none') continue;
      const val = fmt(raw);
      if (!val) continue;
      rows.push({ prop: label, elem: el.name, val, rect: el.rect });
    }
    const { paddingTop: pt, paddingRight: pr, paddingBottom: pb, paddingLeft: pl } = el.styles;
    if (pt && pt !== '0px') {
      const val = [pt,pr,pb,pl].every(v => v === pt) ? pt : pt + ' ' + pr + ' ' + pb + ' ' + pl;
      rows.push({ prop: 'padding', elem: el.name, val, rect: el.rect });
    }
  }
  return rows;
}
function buildAnnotations(pageElems, figmaVI) {
  figmaVI = figmaVI || {};
  const candidates = [];

  for (const el of (pageElems || [])) {
    if (!el.rect) continue;
    const s = el.styles;
    const diffLines = [];

    function checkLine(label, rawVal, prop) {
      if (!rawVal || rawVal === 'rgba(0, 0, 0, 0)') return;
      const displayVal = (prop === 'color' || prop === 'backgroundColor')
        ? cssColorToHex(rawVal) : rawVal;
      const vals = figmaVI[prop] || [];
      if (!vals.length) return;
      const matched = vals.find(function(v) { return normalizeVal(v) === normalizeVal(displayVal); });
      if (!matched) diffLines.push({ label: label, implVal: displayVal, figmaVal: vals[0] });
    }

    checkLine('font-size', s.fontSize,    'font-size');
    checkLine('color',     s.color,       'color');
    checkLine('weight',    s.fontWeight && s.fontWeight !== '400' ? s.fontWeight : '', 'font-weight');
    checkLine('radius',    s.borderRadius && s.borderRadius !== '0px' ? s.borderRadius : '', 'border-radius');
    if (s.paddingTop) {
      const padVal = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' ');
      checkLine('pad', padVal, 'padding');
    }
    checkLine('gap', s.gap && s.gap !== 'normal' ? s.gap : '', 'gap');
    const margins = [s.marginTop, s.marginRight, s.marginBottom, s.marginLeft];
    const nonZeroMargins = margins.filter(function(v) { return v && v !== '0px'; });
    if (nonZeroMargins.length) {
      const marginVal = margins.every(function(v) { return v === margins[0]; }) ? margins[0] : margins.join(' ');
      checkLine('margin', marginVal, 'gap');
    }

    if (!diffLines.length) continue;
    candidates.push({ rect: el.rect, elem: el.name, lines: diffLines, score: diffLines.length });
  }

  candidates.sort(function(a, b) { return b.score - a.score; });

  const MAX = 20;
  const kept = [];
  const OVERLAP_THRESH = 0.5;

  for (const c of candidates) {
    if (kept.length >= MAX) break;
    const overlaps = kept.some(function(k) {
      return rectOverlap(c.rect, k.rect) > OVERLAP_THRESH;
    });
    if (!overlaps) kept.push(c);
  }

  return kept.map(function(c) {
    return { rect: c.rect, elem: c.elem, lines: c.lines.slice(0, 5), hasDiff: true };
  });
}

function buildManualAnnotation(el, figmaVI) {
  figmaVI = figmaVI || {};
  const s = el.styles;
  const lines = [];

  function checkProp(label, rawVal, prop) {
    if (!rawVal || rawVal === 'rgba(0, 0, 0, 0)') return;
    const displayVal = (prop === 'color' || prop === 'backgroundColor')
      ? cssColorToHex(rawVal) : rawVal;
    const vals = figmaVI[prop] || [];
    if (!vals.length) {
      lines.push({ label: label, implVal: displayVal, figmaVal: null, matched: false });
      return;
    }
    const matched = vals.find(function(v) { return normalizeVal(v) === normalizeVal(displayVal); });
    lines.push({ label: label, implVal: displayVal, figmaVal: matched ? null : vals[0], matched: !!matched });
  }

  checkProp('font-size', s.fontSize,    'font-size');
  checkProp('color',     s.color,       'color');
  checkProp('weight',    s.fontWeight && s.fontWeight !== '400' ? s.fontWeight : '', 'font-weight');
  checkProp('radius',    s.borderRadius && s.borderRadius !== '0px' ? s.borderRadius : '', 'border-radius');
  if (s.paddingTop) {
    const padVal = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' ');
    checkProp('pad', padVal, 'padding');
  }
  checkProp('gap', s.gap && s.gap !== 'normal' ? s.gap : '', 'gap');
  const margins = [s.marginTop, s.marginRight, s.marginBottom, s.marginLeft];
  const nonZeroMargins = margins.filter(function(v) { return v && v !== '0px'; });
  if (nonZeroMargins.length) {
    const marginVal = margins.every(function(v) { return v === margins[0]; }) ? margins[0] : margins.join(' ');
    checkProp('margin', marginVal, 'gap');
  }

  const hasDiff = lines.some(function(l) { return !l.matched; });
  return { rect: el.rect, elem: el.name, lines: lines.slice(0, 5), hasDiff: hasDiff, manual: true };
}

function rectOverlap(a, b) {
  const ix = Math.max(0, Math.min(a.x + a.width,  b.x + b.width)  - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const inter = ix * iy;
  const minArea = Math.min(a.width * a.height, b.width * b.height);
  return minArea > 0 ? inter / minArea : 0;
}

function render(data) {
  const { screenshotDataUrl, pageInfo, pageStyles, figmaStyles } = data;
  const title   = ((pageInfo && pageInfo.title) || 'Untitled').replace(/</g,'&lt;');
  const pageUrl = ((pageInfo && pageInfo.url)   || '');
  const dateStr = new Date().toLocaleString('zh-CN');

  _pageElems = (pageStyles && pageStyles.rows) || (Array.isArray(pageStyles) ? pageStyles : []);
  _dpr       = (pageStyles && pageStyles.dpr)  || 1;
  _tabId     = (pageInfo && pageInfo.tabId) || null;
  _pageTokens      = (pageStyles && pageStyles.pageTokens)   || {};
  _figmaRows       = (figmaStyles && figmaStyles.rows)       || [];
  _figmaValueIndex = (figmaStyles && figmaStyles.valueIndex) || {};
  _annotations = buildAnnotations(_pageElems, _figmaValueIndex);

  const figmaVI  = _figmaValueIndex;
  const hasFigma = _figmaRows.length > 0;

  const allPageRows  = buildPageRows(_pageElems);
  const diffRowsHTML = buildDiffTableHTML(allPageRows, figmaVI, hasFigma, _annotations, _pageTokens);

  const screenshotSection =
    '<div class="compare-cols">' +
    '<div class="compare-col">' +
    '<div class="col-label"><div class="col-dot" style="background:#FF6B35"></div>当前页面截图<span style="margin-left:auto;font-size:11px;color:var(--text3)">框 = 差异元素</span></div>' +
    '<div class="img-wrap" style="position:relative">' +
    '<img id="screenImg" src="' + screenshotDataUrl + '" style="display:block;width:100%"/>' +
    '<canvas id="annotateCanvas" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></canvas>' +
    '</div></div></div>';

  const tableHead = hasFigma
    ? '<th style="width:36px">#</th><th style="width:120px">属性</th><th style="width:150px">元素</th><th>设计稿值</th><th>实现值</th><th style="width:100px">状态</th><th>备注</th><th style="width:32px"></th>'
    : '<th style="width:36px">#</th><th style="width:120px">属性</th><th style="width:180px">元素</th><th>实现值</th><th style="width:100px">状态</th><th>备注</th><th style="width:32px"></th>';

  document.title = 'CSS 走查报告 — ' + title;
  document.getElementById('app').innerHTML =
    '<div class="header">' +
    '<div class="logo"><svg viewBox="0 0 18 18" fill="none" stroke="white" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="14" height="14" rx="3"/><circle cx="9" cy="9" r="2.5"/><line x1="9" y1="2" x2="9" y2="4.5"/><line x1="9" y1="13.5" x2="9" y2="16"/><line x1="2" y1="9" x2="4.5" y2="9"/><line x1="13.5" y1="9" x2="16" y2="9"/></svg></div>' +
    '<div class="header-text"><h1>CSS 走查报告</h1><p>' + title + '</p></div>' +
    '</div>' +
    '<div class="meta-bar">' +
    '<span>📅 ' + dateStr + '</span>' +
    '<span>🔗 <a href="' + pageUrl + '" target="_blank">' + pageUrl.slice(0,80) + (pageUrl.length>80?'…':'') + '</a></span>' +
    (hasFigma ? '<span class="badge">已对比 Figma 样式</span>' : '') +
    '</div>' +
    '<div class="section-label">页面截图</div>' +
    screenshotSection +
    '<div class="diff-section">' +
    '<div class="section-label">CSS 元素属性' + (hasFigma ? ' — 设计稿 vs 实现' : '') + '</div>' +
    '<p class="hint">' + (hasFigma
      ? '<span style="color:#FF6B35">橙色框</span> = 与设计稿存在差异'
      : '橙框 = 差异元素') + '</p>' +
    '<table class="diff-table"><thead><tr>' + tableHead + '</tr></thead><tbody id="diffBody">' + diffRowsHTML + '</tbody></table>' +
    '</div>' +
    '<div class="export-bar">' +
    '<button class="export-btn" id="btnExport">导出 PDF</button>' +
    '<button class="secondary-btn" id="btnCopy">复制表格数据</button>' +
    '</div>';

  document.getElementById('btnExport').addEventListener('click', () => window.print());
  document.getElementById('btnCopy').addEventListener('click', copyTable);
  bindDelBtns();
  bindRowMeta();
  drawAnnotations(_annotations, _dpr);
  if (_tabId) attachClickInspect();
  initLightbox();
}

function buildDiffTableHTML(pageRows, figmaVI, hasFigma, annotations, pageTokens) {
  const annMap = {};
  let diffNum = 0;
  (annotations || []).forEach(function(ann) {
    if (ann.hasDiff) {
      diffNum++;
      annMap[ann.elem] = { num: diffNum };
    }
  });

  const DEL_SVG = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">' +
    '<line x1="2" y1="2" x2="8" y2="8"/><line x1="8" y1="2" x2="2" y2="8"/></svg>';

  const STATUS_OPTS = [
    { value: '',        label: '\u2014' },
    { value: 'modified', label: '\u4fee\u6539' },
    { value: 'verified', label: '\u9a8c\u6536' },
    { value: 'delayed',  label: '\u5ef6\u671f' },
  ];

  function metaKey(elem, prop) { return elem + '\x00' + prop; }

  function checkCell(elem, prop) {
    const key = metaKey(elem, prop);
    const meta = _rowMeta[key] || {};
    const cur = meta.status || '';
    const opts = STATUS_OPTS.map(function(o) {
      return '<option value="' + o.value + '"' + (cur === o.value ? ' selected' : '') + '>' + o.label + '</option>';
    }).join('');
    return '<td class="check-cell">' +
      '<select class="status-select" data-key="' + esc(key) + '">' + opts + '</select>' +
    '</td>';
  }

  function noteCell(elem, prop) {
    const key = metaKey(elem, prop);
    const meta = _rowMeta[key] || {};
    const val = esc(meta.note || '');
    return '<td class="note-cell">' +
      '<input class="note-input" type="text" placeholder="备注…" ' +
      'data-key="' + esc(key) + '" value="' + val + '"/>' +
    '</td>';
  }

  function numCell(elem) {
    const a = annMap[elem];
    return '<td>' + (a ? '<span class="ann-num diff">' + a.num + '</span>' : '') + '</td>';
  }

  function delBtn(elem) {
    return '<button class="del-btn" data-elem="' + elem.replace(/"/g, '&quot;') + '" title="删除标记">' + DEL_SVG + '</button>';
  }

  function rowClass(elem, prop, base) {
    const key = metaKey(elem, prop);
    const st = (_rowMeta[key] || {}).status || '';
    const cls = [base];
    if (st === 'verified') cls.push('row-verified');
    else if (st === 'modified') cls.push('row-modified');
    else if (st === 'delayed') cls.push('row-delayed');
    return cls.filter(Boolean).join(' ');
  }

  const COLS_NO_FIGMA = 7;
  const COLS_FIGMA    = 8;

  if (!pageRows.length && !hasFigma) {
    return '<tr><td colspan="' + COLS_NO_FIGMA + '" style="text-align:center;color:var(--text3);padding:24px">未检测到页面元素数据</td></tr>';
  }

  if (!hasFigma) {
    return pageRows.map(function(r, i) {
      return '<tr class="' + rowClass(r.elem, r.prop, i%2===0?'even':'') + '">' +
        numCell(r.elem) +
        '<td class="prop">' + esc(r.prop) + '</td>' +
        '<td>' + esc(r.elem) + '</td>' +
        '<td class="' + (r.val?'':'empty') + '">' + esc(r.val) + '</td>' +
        checkCell(r.elem, r.prop) +
        noteCell(r.elem, r.prop) +
        '<td class="del-cell">' + delBtn(r.elem) + '</td>' +
        '</tr>';
    }).join('');
  }

  const annotatedElems = new Set(Object.keys(annMap));

  const diffRows = pageRows.filter(function(r) {
    if (!annotatedElems.has(r.elem)) return false;
    const vals = figmaVI[r.prop] || [];
    if (!vals.length) return false;
    return !vals.find(function(v) { return normalizeVal(v) === normalizeVal(r.val); });
  }).sort(function(a, b) {
    return (annMap[a.elem].num || 0) - (annMap[b.elem].num || 0);
  });

  if (!diffRows.length) {
    return '<tr><td colspan="' + COLS_FIGMA + '" style="text-align:center;color:var(--text3);padding:24px">✓ 标注元素的属性与设计稿一致</td></tr>';
  }

  return diffRows.map(function(r, i) {
    const figmaVals = figmaVI[r.prop] || [];
    const designVal = figmaVals.length ? figmaVals[0] : null;
    return '<tr class="' + rowClass(r.elem, r.prop, i%2===0?'even':'') + '">' +
      numCell(r.elem) +
      '<td class="prop">' + esc(r.prop) + '</td>' +
      '<td>' + esc(r.elem) + '</td>' +
      '<td class="' + (designVal ? '' : 'empty') + '">' + esc(designVal || '—') + '</td>' +
      '<td class="has-diff">' + esc(r.val) + '</td>' +
      checkCell(r.elem, r.prop) +
      noteCell(r.elem, r.prop) +
      '<td class="del-cell">' + delBtn(r.elem) + '</td>' +
      '</tr>';
  }).join('');
}

function normalizeVal(v) {
  if (!v) return '';
  return v.toLowerCase().replace(/\s+/g,' ').trim();
}

function drawSpacing(ctx, ann, dpr) {
  if (!ann || !ann.spacing || !ann.rect) return;
  const { x, y, width, height } = ann.rect;
  const sp = ann.spacing;
  const isLight = document.documentElement.classList.contains('light');

  const rx = x * dpr, ry = y * dpr;
  const rw = width * dpr, rh = height * dpr;

  const LINE_COLOR  = '#FF2D55';
  const FILL_COLOR  = isLight ? 'rgba(255,45,85,0.08)' : 'rgba(255,45,85,0.12)';
  const LABEL_BG    = isLight ? 'rgba(255,255,255,0.95)' : 'rgba(14,15,16,0.9)';
  const LABEL_TEXT  = LINE_COLOR;
  const TICK        = 4 * dpr;

  ctx.save();

  ctx.fillStyle = FILL_COLOR;
  ctx.fillRect(rx, ry, rw, rh);
  ctx.strokeStyle = LINE_COLOR;
  ctx.lineWidth = 1 * dpr;
  ctx.strokeRect(rx, ry, rw, rh);

  const dirs = [
    { key: 'top',    x1: rx + rw/2, y1: ry,       x2: rx + rw/2, y2: ry - sp.top * dpr,    horiz: false },
    { key: 'bottom', x1: rx + rw/2, y1: ry + rh,  x2: rx + rw/2, y2: ry + rh + sp.bottom * dpr, horiz: false },
    { key: 'left',   x1: rx,        y1: ry + rh/2, x2: rx - sp.left * dpr,   y2: ry + rh/2, horiz: true },
    { key: 'right',  x1: rx + rw,   y1: ry + rh/2, x2: rx + rw + sp.right * dpr, y2: ry + rh/2, horiz: true },
  ];

  dirs.forEach(function(d) {
    const val = sp[d.key];
    if (val <= 0) return;

    ctx.beginPath();
    ctx.setLineDash([3 * dpr, 2 * dpr]);
    ctx.strokeStyle = LINE_COLOR;
    ctx.lineWidth = 1 * dpr;
    ctx.moveTo(d.x1, d.y1);
    ctx.lineTo(d.x2, d.y2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.strokeStyle = LINE_COLOR;
    ctx.lineWidth = 1 * dpr;
    if (d.horiz) {
      ctx.moveTo(d.x2, d.y2 - TICK); ctx.lineTo(d.x2, d.y2 + TICK);
      ctx.moveTo(d.x1, d.y1 - TICK); ctx.lineTo(d.x1, d.y1 + TICK);
    } else {
      ctx.moveTo(d.x2 - TICK, d.y2); ctx.lineTo(d.x2 + TICK, d.y2);
      ctx.moveTo(d.x1 - TICK, d.y1); ctx.lineTo(d.x1 + TICK, d.y1);
    }
    ctx.stroke();

    const lx = (d.x1 + d.x2) / 2;
    const ly = (d.y1 + d.y2) / 2;
    const label = val + 'px';
    ctx.font = 'bold ' + (10 * dpr) + 'px -apple-system, sans-serif';
    const tw = ctx.measureText(label).width;
    const pw = tw + 6 * dpr, ph = 14 * dpr;
    const bx = lx - pw / 2, by = ly - ph / 2;

    ctx.fillStyle = LABEL_BG;
    ctx.beginPath();
    ctx.roundRect(bx, by, pw, ph, 3 * dpr);
    ctx.fill();

    ctx.fillStyle = LABEL_TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, lx, ly);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  });

  ctx.restore();
}

function drawAnnotationsOnCtx(ctx, annotations, natW, natH, dpr, hoveredIdx, previewAnn) {
  ctx.clearRect(0, 0, natW, natH);

  const COL_ORANGE      = '#FF6B35';
  const COL_ORANGE_HOV  = 'rgba(255,107,53,0.18)';
  const COL_ORANGE_BDGE = 'rgba(255,107,53,0.7)';
  const COL_ORANGE_TEXT = '#ffb899';
  const COL_BLUE_TEXT   = '#7ec8e3';
  const COL_GREEN       = '#34C759';
  const COL_GREEN_HOV   = 'rgba(52,199,89,0.15)';
  const COL_GREEN_BDGE  = 'rgba(52,199,89,0.7)';
  const COL_GREEN_TEXT  = '#86efac';
  const COL_WHITE_DIM   = 'rgba(255,255,255,0.55)';

  function colFor(ann) { return ann.hasDiff ? COL_ORANGE : COL_GREEN; }

  function drawBadge(ann, label) {
    const { x, y, width, height } = ann.rect;
    const rx = x * dpr, ry = y * dpr;
    const rw = width * dpr, rh = height * dpr;

    const isLight = document.documentElement.classList.contains('light');

    const diffLines    = ann.lines.filter(function(l) { return !l.matched; });
    const matchedLines = ann.lines.filter(function(l) { return  l.matched; });
    const displayLines = diffLines.concat(matchedLines).slice(0, 5);
    if (!displayLines.length) return;

    const BADGE_PAD = 8, LINE_H = 17, GROUP_GAP = 5;
    const accentCol  = colFor(ann);
    const accentBdge = ann.hasDiff ? COL_ORANGE_BDGE : COL_GREEN_BDGE;

    ctx.font = '11px "SF Mono", Menlo, monospace';
    const labelW = label ? ctx.measureText(label).width : 0;
    const maxTextW = Math.max.apply(null, [labelW].concat(displayLines.map(function(l) {
      if (l.matched) return ctx.measureText('\u2713 ' + l.label + ': ' + l.implVal).width;
      const figmaW = l.figmaVal ? ctx.measureText('\u2191 ' + l.label + ': ' + l.figmaVal).width : 0;
      const implW  = ctx.measureText('\u2193 ' + l.label + ': ' + l.implVal).width;
      return Math.max(figmaW, implW);
    })));
    const BADGE_W = Math.min(maxTextW + BADGE_PAD * 2, 420);

    const subRowCount = displayLines.reduce(function(n, l) { return n + (l.matched ? 1 : 2); }, 0);
    const gapCount    = displayLines.length - 1;
    const BADGE_H     = 16 + LINE_H * subRowCount + GROUP_GAP * gapCount + 8;

    let bx = rx, by = ry - BADGE_H - 4;
    if (by < 2)              by = ry + rh + 4;
    if (by + BADGE_H > natH) by = Math.max(2, natH - BADGE_H - 2);
    if (bx + BADGE_W > natW) bx = natW - BADGE_W - 4;
    if (bx < 2)              bx = 2;

    const bgCol      = isLight ? 'rgba(255,255,255,0.97)' : 'rgba(14,15,16,0.94)';
    const labelCol   = accentCol;
    const diffFgCol  = isLight ? '#cc4400'   : COL_ORANGE_TEXT;
    const designCol  = isLight ? '#0055cc'   : COL_BLUE_TEXT;
    const matchedCol = isLight ? '#1a7f37'   : COL_GREEN_TEXT;

    ctx.fillStyle = bgCol;
    ctx.beginPath(); ctx.roundRect(bx, by, BADGE_W, BADGE_H, 5); ctx.fill();
    ctx.strokeStyle = accentBdge;
    ctx.lineWidth = 1; ctx.stroke();

    ctx.font = 'bold 11px "SF Mono", Menlo, monospace';
    ctx.fillStyle = labelCol;
    ctx.fillText(label || ann.elem, bx + BADGE_PAD, by + 14);

    ctx.font = '11px "SF Mono", Menlo, monospace';
    let curY = by + 14 + LINE_H;
    displayLines.forEach(function(line, li) {
      if (li > 0) curY += GROUP_GAP;
      if (line.matched) {
        ctx.fillStyle = matchedCol;
        ctx.fillText('\u2713 ' + line.label + ': ' + line.implVal, bx + BADGE_PAD, curY);
        curY += LINE_H;
      } else {
        if (line.figmaVal) {
          ctx.fillStyle = designCol;
          ctx.fillText('\u2191 ' + line.label + ': ' + line.figmaVal, bx + BADGE_PAD, curY);
        }
        curY += LINE_H;
        ctx.fillStyle = diffFgCol;
        ctx.fillText('\u2193 ' + line.label + ': ' + line.implVal, bx + BADGE_PAD, curY);
        curY += LINE_H;
      }
    });
  }

  annotations.forEach(function(ann, idx) {
    const { x, y, width, height } = ann.rect;
    const rx = x * dpr, ry = y * dpr;
    const rw = width * dpr, rh = height * dpr;
    const isHovered = idx === hoveredIdx;
    const col = colFor(ann);

    ctx.strokeStyle = col;
    ctx.lineWidth = isHovered ? 2.5 : 1.5;
    ctx.strokeRect(rx, ry, rw, rh);
    if (isHovered) {
      ctx.fillStyle = ann.hasDiff ? COL_ORANGE_HOV : COL_GREEN_HOV;
      ctx.fillRect(rx, ry, rw, rh);
    }

    if (ann.hasDiff) {
      const diffNum = annotations.slice(0, idx + 1).filter(function(a) { return a.hasDiff; }).length;
      ctx.fillStyle = col;
      ctx.font = '11px "SF Mono", Menlo, monospace';
      const numW = ctx.measureText(String(diffNum)).width + 8;
      ctx.beginPath(); ctx.roundRect(rx+3, ry+3, numW, 16, 3); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px -apple-system, sans-serif';
      ctx.fillText(String(diffNum), rx+7, ry+15);
    }
  });

  if (hoveredIdx != null && hoveredIdx >= 0 && hoveredIdx < annotations.length) {
    const ann = annotations[hoveredIdx];
    const diffNum = ann.hasDiff
      ? annotations.slice(0, hoveredIdx + 1).filter(function(a) { return a.hasDiff; }).length
      : null;
    const label = diffNum ? diffNum + '. ' + ann.elem : ann.elem;
    drawSpacing(ctx, ann, dpr);
    drawBadge(ann, label);
  }

  if (previewAnn) {
    const { x, y, width, height } = previewAnn.rect;
    const rx = x * dpr, ry = y * dpr;
    const rw = width * dpr, rh = height * dpr;
    const col = colFor(previewAnn);

    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.fillStyle = previewAnn.hasDiff ? COL_ORANGE_HOV : COL_GREEN_HOV;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.restore();

    drawSpacing(ctx, previewAnn, dpr);
    drawBadge(previewAnn, previewAnn.elem + ' \u2014 \u70b9\u51fb\u6dfb\u52a0');
  }
}

function drawAnnotations(annotations, dpr) {
  const screenEl = document.getElementById('screenImg');
  const ac       = document.getElementById('annotateCanvas');
  if (!ac) return;
  const actx = ac.getContext('2d');

  const wrap = ac.parentElement;
  let overlay = wrap.querySelector('.ann-hover-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'ann-hover-overlay';
    overlay.style.cssText = 'position:absolute;inset:0;cursor:default;z-index:1;';
    wrap.appendChild(overlay);
  }

  let hoveredIdx  = null;
  let previewAnn  = null;
  let previewTimer = null;

  overlay._getPreviewAnn = function() { return previewAnn; };
  overlay._clearPreview  = function() { previewAnn = null; redraw(); };

  function hitTest(ex, ey) {
    if (!screenEl.naturalWidth) return null;
    const ratioX = ex / overlay.offsetWidth;
    const ratioY = ey / overlay.offsetHeight;
    const px = ratioX * screenEl.naturalWidth;
    const py = ratioY * screenEl.naturalHeight;
    for (let i = annotations.length - 1; i >= 0; i--) {
      const r = annotations[i].rect;
      if (px >= r.x * dpr && px <= (r.x + r.width) * dpr &&
          py >= r.y * dpr && py <= (r.y + r.height) * dpr) return i;
    }
    return null;
  }

  function toPageCoords(ex, ey) {
    return {
      x: Math.round((ex / overlay.offsetWidth)  * screenEl.naturalWidth  / dpr),
      y: Math.round((ey / overlay.offsetHeight) * screenEl.naturalHeight / dpr),
    };
  }

  function redraw() {
    drawAnnotationsOnCtx(actx, annotations, ac.width, ac.height, dpr, hoveredIdx, previewAnn);
  }

  overlay.onmousemove = function(e) {
    const rect = overlay.getBoundingClientRect();
    const ex = e.clientX - rect.left, ey = e.clientY - rect.top;
    const idx = hitTest(ex, ey);

    overlay.style.cursor = idx != null ? 'pointer' : (_tabId ? 'crosshair' : 'default');

    if (idx !== hoveredIdx) { hoveredIdx = idx; }

    if (idx != null) {
      if (previewAnn) { previewAnn = null; }
      if (previewTimer) { clearTimeout(previewTimer); previewTimer = null; }
      redraw();
      return;
    }

    redraw();

    if (!_tabId) return;
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(function() {
      const { x, y } = toPageCoords(ex, ey);
      chrome.runtime.sendMessage({ action: 'inspectPoint', tabId: _tabId, x: x, y: y }, function(res) {
        if (!res || res.error || !res.element) return;
        const already = annotations.some(function(a) { return a.elem === res.element.name; });
        if (already) return;
        previewAnn = buildManualAnnotation(res.element, _figmaValueIndex);
        previewAnn._sourceEl = res.element;
        previewAnn.spacing   = res.element.spacing || null;
        redraw();
      });
    }, 80);
  };

  overlay.onmouseleave = function() {
    hoveredIdx = null;
    previewAnn = null;
    if (previewTimer) { clearTimeout(previewTimer); previewTimer = null; }
    redraw();
  };

  function doDraw() {
    const natW = screenEl.naturalWidth;
    const natH = screenEl.naturalHeight;
    if (!natW || !natH) return;
    ac.width  = natW;
    ac.height = natH;
    redraw();
  }

  if (screenEl.complete && screenEl.naturalWidth) { doDraw(); }
  else { screenEl.addEventListener('load', doDraw, { once: true }); }
}

function rebuildTable() {
  const tbody = document.getElementById('diffBody');
  if (!tbody) return;
  const hasFigma = !!_figmaRows.length;
  const figmaVI  = hasFigma ? _figmaValueIndex : {};
  const allRows  = buildPageRows(_pageElems);
  tbody.innerHTML = buildDiffTableHTML(allRows, figmaVI, hasFigma, _annotations, _pageTokens);
  bindDelBtns();
  bindRowMeta();
}

function bindDelBtns() {
  document.querySelectorAll('.del-btn[data-elem]').forEach(function(btn) {
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      removeElem(btn.dataset.elem);
    });
  });
}

function bindRowMeta() {
  document.querySelectorAll('.status-select[data-key]').forEach(function(sel) {
    sel.addEventListener('change', function() {
      const key = sel.dataset.key;
      if (!_rowMeta[key]) _rowMeta[key] = {};
      _rowMeta[key].status = sel.value;
      const tr = sel.closest('tr');
      if (tr) {
        tr.classList.toggle('row-modified', sel.value === 'modified');
        tr.classList.toggle('row-verified', sel.value === 'verified');
        tr.classList.toggle('row-delayed',  sel.value === 'delayed');
      }
    });
  });
  document.querySelectorAll('.note-input[data-key]').forEach(function(input) {
    input.addEventListener('input', function() {
      const key = input.dataset.key;
      if (!_rowMeta[key]) _rowMeta[key] = {};
      _rowMeta[key].note = input.value;
    });
  });
}

function copyTable() {
  const hasFigma = !!_figmaRows.length;
  const header = hasFigma
    ? '#\t属性\t元素\t设计稿值\t实现值'
    : '#\t属性\t元素\t实现值';
  const rows = [...document.querySelectorAll('#diffBody tr')];
  const tsv = rows.map(tr =>
    [...tr.querySelectorAll('td')]
      .slice(0, hasFigma ? 5 : 4)
      .map(td => td.textContent.trim() || '—')
      .join('\t')
  ).join('\n');
  navigator.clipboard.writeText(header + '\n' + tsv).then(() => alert('已复制到剪贴板'));
}

function attachClickInspect() {
  const screenImg = document.getElementById('screenImg');
  if (!screenImg) return;

  const wrap = screenImg.closest('.img-wrap');
  if (!wrap) return;

  let pickHint = document.getElementById('pickHint');
  if (!pickHint) {
    pickHint = document.createElement('div');
    pickHint.id = 'pickHint';
    pickHint.className = 'pick-hint';
    pickHint.textContent = '悬停预览，点击添加标注';
    wrap.appendChild(pickHint);
  }

  const overlay = wrap.querySelector('.ann-hover-overlay');
  if (!overlay) return;

  overlay.addEventListener('click', function(e) {
    if (!screenImg.naturalWidth) return;

    const rect   = overlay.getBoundingClientRect();
    const ratioX = (e.clientX - rect.left) / rect.width;
    const ratioY = (e.clientY - rect.top)  / rect.height;
    const pageX  = Math.round(ratioX * screenImg.naturalWidth  / _dpr);
    const pageY  = Math.round(ratioY * screenImg.naturalHeight / _dpr);

    const hitAnn = _annotations.find(function(ann) {
      const r = ann.rect;
      return pageX >= r.x && pageX <= r.x + r.width &&
             pageY >= r.y && pageY <= r.y + r.height;
    });
    if (hitAnn) {
      pickHint.textContent = '已删除: ' + hitAnn.elem;
      setTimeout(function() { pickHint.textContent = '悬停预览，点击添加标注'; }, 2000);
      removeElem(hitAnn.elem);
      return;
    }

    const preview = overlay._getPreviewAnn && overlay._getPreviewAnn();
    if (!preview) return;

    const alreadyInTable = _pageElems.some(function(p) {
      return p.name === preview.elem &&
             p.rect.x === preview.rect.x && p.rect.y === preview.rect.y;
    });
    if (!alreadyInTable) {
      const sourceEl = preview._sourceEl || { name: preview.elem, styles: {}, rect: preview.rect };
      _pageElems = _pageElems.concat([sourceEl]);
      _annotations = _annotations.concat([preview]);
      overlay._clearPreview && overlay._clearPreview();
      drawAnnotations(_annotations, _dpr);
      rebuildTable();
      pickHint.textContent = '已添加: ' + preview.elem;
      setTimeout(function() { pickHint.textContent = '悬停预览，点击添加标注'; }, 2000);
    }
  });
}

chrome.storage.session.get('compareMeta', function(result) {
  if (!result || !result.compareMeta) {
    document.getElementById('app').innerHTML = '<div class="loading">未找到对比数据，请重新从扩展生成报告。</div>';
    return;
  }
  const meta = result.compareMeta;
  loadScreenshotFromIDB(function(screenshotDataUrl) {
    render(Object.assign({ screenshotDataUrl }, meta));
  });
});

function loadScreenshotFromIDB(cb) {
  const req = indexedDB.open('css-inspector', 1);
  req.onupgradeneeded = e => { e.target.result.createObjectStore('images'); };
  req.onsuccess = e => {
    const db    = e.target.result;
    const tx    = db.transaction('images', 'readonly');
    const store = tx.objectStore('images');
    const r1    = store.get('screenshot');
    r1.onsuccess = () => { db.close(); cb(r1.result); };
    tx.onerror = () => {
      db.close();
      document.getElementById('app').innerHTML = '<div class="loading">图片加载失败: ' + tx.error + '</div>';
    };
  };
  req.onerror = () => {
    document.getElementById('app').innerHTML = '<div class="loading">数据库读取失败: ' + req.error + '</div>';
  };
}

function initLightbox() {
  const lb       = document.getElementById('lightbox');
  const lbImg    = document.getElementById('lbImg');
  const lbCanvas = document.getElementById('lbCanvas');
  const lbClose  = document.getElementById('lbClose');
  const lbHint   = document.getElementById('lbHint');
  if (!lb || !lbImg || !lbCanvas) return;

  const lbCtx = lbCanvas.getContext('2d');
  let lbAnnotations = [];
  let lbPageElems   = [];
  let isScreenshot  = false;
  let lbHoveredIdx  = null;
  let lbPreviewAnn  = null;
  let lbPreviewTimer = null;

  function redrawLb() {
    drawAnnotationsOnCtx(lbCtx, lbAnnotations, lbCanvas.width, lbCanvas.height, _dpr, lbHoveredIdx, lbPreviewAnn);
  }

  function syncCanvas() {
    if (!lbImg.naturalWidth) return;
    lbCanvas.width  = lbImg.naturalWidth;
    lbCanvas.height = lbImg.naturalHeight;
    lbCanvas.style.width  = lbImg.offsetWidth  + 'px';
    lbCanvas.style.height = lbImg.offsetHeight + 'px';
    lbHoveredIdx = null;
    lbPreviewAnn = null;
    redrawLb();
  }

  function lbHitTest(ex, ey) {
    const ratioX = ex / lbCanvas.offsetWidth;
    const ratioY = ey / lbCanvas.offsetHeight;
    const px = ratioX * lbCanvas.width;
    const py = ratioY * lbCanvas.height;
    for (let i = lbAnnotations.length - 1; i >= 0; i--) {
      const r = lbAnnotations[i].rect;
      if (px >= r.x * _dpr && px <= (r.x + r.width) * _dpr &&
          py >= r.y * _dpr && py <= (r.y + r.height) * _dpr) return i;
    }
    return null;
  }

  function lbToPageCoords(ex, ey) {
    return {
      x: Math.round((ex / lbCanvas.offsetWidth)  * lbCanvas.width  / _dpr),
      y: Math.round((ey / lbCanvas.offsetHeight) * lbCanvas.height / _dpr),
    };
  }

  lbCanvas.addEventListener('mousemove', function(e) {
    if (!isScreenshot) return;
    const rect = lbCanvas.getBoundingClientRect();
    const ex = e.clientX - rect.left, ey = e.clientY - rect.top;
    const idx = lbHitTest(ex, ey);

    lbCanvas.style.cursor = idx != null ? 'pointer' : (_tabId ? 'crosshair' : 'default');

    if (idx !== lbHoveredIdx) lbHoveredIdx = idx;

    if (idx != null) {
      lbPreviewAnn = null;
      if (lbPreviewTimer) { clearTimeout(lbPreviewTimer); lbPreviewTimer = null; }
      redrawLb();
      return;
    }

    redrawLb();

    if (!_tabId) return;
    if (lbPreviewTimer) clearTimeout(lbPreviewTimer);
    lbPreviewTimer = setTimeout(function() {
      const { x, y } = lbToPageCoords(ex, ey);
      chrome.runtime.sendMessage({ action: 'inspectPoint', tabId: _tabId, x: x, y: y }, function(res) {
        if (!res || res.error || !res.element) return;
        const already = lbAnnotations.some(function(a) { return a.elem === res.element.name; });
        if (already) return;
        lbPreviewAnn = buildManualAnnotation(res.element, _figmaValueIndex);
        lbPreviewAnn._sourceEl = res.element;
        lbPreviewAnn.spacing   = res.element.spacing || null;
        redrawLb();
      });
    }, 80);
  });

  lbCanvas.addEventListener('mouseleave', function() {
    lbHoveredIdx = null;
    lbPreviewAnn = null;
    if (lbPreviewTimer) { clearTimeout(lbPreviewTimer); lbPreviewTimer = null; }
    redrawLb();
  });

  lbCanvas.addEventListener('click', function(e) {
    if (!isScreenshot) return;
    const rect   = lbCanvas.getBoundingClientRect();
    const ex = e.clientX - rect.left, ey = e.clientY - rect.top;

    const hitIdx = lbHitTest(ex, ey);
    if (hitIdx != null) {
      const hit = lbAnnotations[hitIdx];
      if (lbHint) { lbHint.textContent = '已删除: ' + hit.elem; setTimeout(function() { lbHint.textContent = '悬停预览，点击添加标注'; }, 2000); }
      removeElem(hit.elem);
      lbPageElems   = _pageElems.slice();
      lbAnnotations = _annotations.slice();
      lbHoveredIdx  = null;
      lbPreviewAnn  = null;
      redrawLb();
      return;
    }

    if (!lbPreviewAnn) return;
    const preview = lbPreviewAnn;
    const alreadyExists = lbPageElems.some(function(p) {
      return p.name === preview.elem && p.rect.x === preview.rect.x && p.rect.y === preview.rect.y;
    });
    if (!alreadyExists) {
      const stub = preview._sourceEl || { name: preview.elem, styles: {}, rect: preview.rect };
      lbPageElems   = lbPageElems.concat([stub]);
      lbAnnotations = lbAnnotations.concat([preview]);
      lbPreviewAnn  = null;

      _pageElems   = _pageElems.concat([stub]);
      _annotations = _annotations.concat([preview]);
      drawAnnotations(_annotations, _dpr);
      rebuildTable();
      if (lbHint) { lbHint.textContent = '已添加: ' + preview.elem; setTimeout(function() { lbHint.textContent = '悬停预览，点击添加标注'; }, 2000); }
    }
    redrawLb();
  });

  function openLightbox(src, asScreenshot) {
    isScreenshot  = !!asScreenshot;
    lbAnnotations = asScreenshot ? _annotations.slice() : [];
    lbPageElems   = asScreenshot ? _pageElems.slice()   : [];
    lbHoveredIdx  = null;
    lbPreviewAnn  = null;
    if (lbHint) {
      lbHint.style.display = (_tabId && asScreenshot) ? '' : 'none';
      lbHint.textContent   = '悬停预览，点击添加标注';
    }
    lbCanvas.style.pointerEvents = asScreenshot ? 'auto' : 'none';
    lbImg.src = src;
    lb.classList.add('open');
    if (lbImg.complete && lbImg.naturalWidth) syncCanvas();
    else lbImg.onload = syncCanvas;
  }

  function closeLightbox() {
    lb.classList.remove('open');
    lbImg.src = '';
    lbAnnotations = [];
    lbPageElems   = [];
    lbHoveredIdx  = null;
    lbPreviewAnn  = null;
    if (lbPreviewTimer) { clearTimeout(lbPreviewTimer); lbPreviewTimer = null; }
  }

  lb.addEventListener('click', function(e) { if (e.target === lb) closeLightbox(); });
  lbClose.addEventListener('click', closeLightbox);
  document.addEventListener('keydown', function(e) { if (e.key === 'Escape') closeLightbox(); });

  window.addEventListener('resize', function() {
    if (!lb.classList.contains('open')) return;
    lbCanvas.style.width  = lbImg.offsetWidth  + 'px';
    lbCanvas.style.height = lbImg.offsetHeight + 'px';
    redrawLb();
  });

  const ZOOM_SVG = '<svg viewBox="0 0 1024 1024" fill="currentColor" xmlns="http://www.w3.org/2000/svg">' +
    '<path d="M815.4 706.9L695.1 586.6c25.3-45.8 39.8-98.3 39.8-154.3 0-176.5-143.1-319.6-319.6-319.6-176.5 0-319.6 143.1-319.6 319.6s143.1 319.6 319.6 319.6c56 0 108.5-14.5 154.3-39.8l120.3 120.3c34.7 34.7 90.9 34.7 125.6 0 34.6-34.6 34.6-90.8-0.1-125.5z m-631-274.6c0-127.3 103.6-230.8 230.8-230.8S646.1 305 646.1 432.3 542.6 663.1 415.3 663.1 184.4 559.6 184.4 432.3z"/>' +
    '<path d="M504.1 396.8h-53.3v-53.3c0-19.6-15.9-35.5-35.5-35.5s-35.5 15.9-35.5 35.5v53.3h-53.3c-19.6 0-35.5 15.9-35.5 35.5s15.9 35.5 35.5 35.5h53.3v53.3c0 19.6 15.9 35.5 35.5 35.5s35.5-15.9 35.5-35.5v-53.3h53.3c19.6 0 35.5-15.9 35.5-35.5s-15.9-35.5-35.5-35.5z"/>' +
    '</svg>';

  document.querySelectorAll('.img-wrap').forEach(function(wrap) {
    const img = wrap.querySelector('img');
    if (!img) return;

    const btn = document.createElement('button');
    btn.className = 'img-zoom-btn';
    btn.title = '放大查看';
    btn.innerHTML = ZOOM_SVG;
    wrap.appendChild(btn);

    function doOpen(e) {
      e.stopPropagation();
      openLightbox(img.src, img.id === 'screenImg');
    }
    btn.addEventListener('click', doOpen);
  });
}
