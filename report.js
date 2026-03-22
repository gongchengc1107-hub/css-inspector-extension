let _dpr = 1;
let _tabId = null;
let _annotations = [];
let _pageElems = [];
let _figmaRows = [];
let _figmaValueIndex = {};
let _pageTokens = {};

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
      if (!matched) diffLines.push(label + ': ' + displayVal);
    }

    checkLine('font-size', s.fontSize,    'font-size');
    checkLine('color',     s.color,       'color');
    checkLine('weight',    s.fontWeight && s.fontWeight !== '400' ? s.fontWeight : '', 'font-weight');
    checkLine('radius',    s.borderRadius && s.borderRadius !== '0px' ? s.borderRadius : '', 'border-radius');
    if (s.paddingTop && s.paddingTop !== '0px') {
      const padVal = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' ');
      checkLine('pad', padVal, 'padding');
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
    return { rect: c.rect, elem: c.elem, lines: c.lines.slice(0, 3), hasDiff: true };
  });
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
    '<div class="col-label"><div class="col-dot" style="background:#30B0C7"></div>当前页面截图<span style="margin-left:auto;font-size:11px;color:var(--text3)">框 = 已检测元素</span></div>' +
    '<div class="img-wrap" style="position:relative">' +
    '<img id="screenImg" src="' + screenshotDataUrl + '" style="display:block;width:100%"/>' +
    '<canvas id="annotateCanvas" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></canvas>' +
    '</div></div></div>';

  const tableHead = hasFigma
    ? '<th style="width:36px">#</th><th style="width:130px">属性</th><th style="width:160px">元素</th><th>设计稿值</th><th>实现值</th><th style="width:32px"></th>'
    : '<th style="width:36px">#</th><th style="width:130px">属性</th><th style="width:200px">元素</th><th>实现值</th><th style="width:32px"></th>';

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
      ? '<span style="color:#FF6B35">橙色框</span> = 与设计稿存在差异，<span style="color:#30B0C7">蓝色框</span> = 已扫描（无差异）'
      : '蓝框 = 已扫描元素') + '</p>' +
    '<table class="diff-table"><thead><tr>' + tableHead + '</tr></thead><tbody id="diffBody">' + diffRowsHTML + '</tbody></table>' +
    '</div>' +
    '<div class="export-bar">' +
    '<button class="export-btn" id="btnExport">导出 PDF</button>' +
    '<button class="secondary-btn" id="btnCopy">复制表格数据</button>' +
    '</div>';

  document.getElementById('btnExport').addEventListener('click', () => window.print());
  document.getElementById('btnCopy').addEventListener('click', copyTable);
  bindDelBtns();
  drawAnnotations(_annotations, _dpr);
  if (_tabId) attachClickInspect();
  initLightbox();
}

function buildDiffTableHTML(pageRows, figmaVI, hasFigma, annotations, pageTokens) {
  const annMap = {};
  (annotations || []).forEach(function(ann, idx) {
    annMap[ann.elem] = { num: idx + 1 };
  });

  const DEL_SVG = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">' +
    '<line x1="2" y1="2" x2="8" y2="8"/><line x1="8" y1="2" x2="2" y2="8"/></svg>';

  function numCell(elem) {
    const a = annMap[elem];
    return '<td>' + (a ? '<span class="ann-num diff">' + a.num + '</span>' : '') + '</td>';
  }

  function delBtn(elem) {
    return '<button class="del-btn" data-elem="' + elem.replace(/"/g, '&quot;') + '" title="删除标记">' + DEL_SVG + '</button>';
  }

  const COLS_NO_FIGMA = 5;
  const COLS_FIGMA    = 6;

  if (!pageRows.length && !hasFigma) {
    return '<tr><td colspan="' + COLS_NO_FIGMA + '" style="text-align:center;color:var(--text3);padding:24px">未检测到页面元素数据</td></tr>';
  }

  if (!hasFigma) {
    return pageRows.map(function(r, i) {
      return '<tr class="' + (i%2===0?'even':'') + '">' +
        numCell(r.elem) +
        '<td class="prop">' + esc(r.prop) + '</td>' +
        '<td>' + esc(r.elem) + '</td>' +
        '<td class="' + (r.val?'':'empty') + '">' + esc(r.val) + '</td>' +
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
  });

  if (!diffRows.length) {
    return '<tr><td colspan="' + COLS_FIGMA + '" style="text-align:center;color:var(--text3);padding:24px">✓ 标注元素的属性与设计稿一致</td></tr>';
  }

  return diffRows.map(function(r, i) {
    const figmaVals = figmaVI[r.prop] || [];
    const designVal = figmaVals.length ? figmaVals[0] : null;
    return '<tr class="' + (i%2===0?'even':'') + '">' +
      numCell(r.elem) +
      '<td class="prop">' + esc(r.prop) + '</td>' +
      '<td>' + esc(r.elem) + '</td>' +
      '<td class="' + (designVal ? '' : 'empty') + '">' + esc(designVal || '—') + '</td>' +
      '<td class="has-diff">' + esc(r.val) + '</td>' +
      '<td class="del-cell">' + delBtn(r.elem) + '</td>' +
      '</tr>';
  }).join('');
}

function normalizeVal(v) {
  if (!v) return '';
  return v.toLowerCase().replace(/\s+/g,' ').trim();
}

function drawAnnotationsOnCtx(ctx, annotations, natW, natH, dpr) {
  ctx.clearRect(0, 0, natW, natH);

  annotations.forEach(function(ann, idx) {
    const { x, y, width, height } = ann.rect;
    const rx = x * dpr, ry = y * dpr;
    const rw = width * dpr, rh = height * dpr;

    const COL      = ann.hasDiff ? '#FF6B35' : '#30B0C7';
    const COL_FILL = ann.hasDiff ? 'rgba(255,107,53,0.08)' : 'rgba(48,176,199,0.08)';
    const COL_BDGE = ann.hasDiff ? 'rgba(255,107,53,0.7)'  : 'rgba(48,176,199,0.7)';
    const COL_TEXT = ann.hasDiff ? '#ffb899' : '#aad4e5';

    ctx.strokeStyle = COL; ctx.lineWidth = 2;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.fillStyle = COL_FILL;
    ctx.fillRect(rx, ry, rw, rh);

    const displayLines = ann.lines.slice(0, 4);
    if (!displayLines.length) return;

    const BADGE_PAD = 8, LINE_H = 18;
    const maxLen  = Math.max.apply(null, displayLines.map(function(l){ return l.length; }));
    const BADGE_W = Math.min(maxLen * 6.5 + BADGE_PAD * 2, 400);
    const BADGE_H = LINE_H * (displayLines.length + 1) + 8;
    let bx = rx, by = ry - BADGE_H - 4;
    if (by < 2)              by = ry + rh + 4;
    if (by + BADGE_H > natH) by = Math.max(2, natH - BADGE_H - 2);
    if (bx + BADGE_W > natW) bx = natW - BADGE_W - 4;
    if (bx < 2)              bx = 2;

    ctx.fillStyle = 'rgba(14,15,16,0.94)';
    ctx.beginPath(); ctx.roundRect(bx, by, BADGE_W, BADGE_H, 5); ctx.fill();
    ctx.strokeStyle = COL_BDGE;
    ctx.lineWidth = 1; ctx.stroke();

    ctx.font = 'bold 11px "SF Mono", Menlo, monospace';
    ctx.fillStyle = COL;
    ctx.fillText((idx+1) + '. ' + ann.elem, bx + BADGE_PAD, by + 14);

    ctx.font = '11px "SF Mono", Menlo, monospace';
    ctx.fillStyle = COL_TEXT;
    displayLines.forEach(function(line, li) {
      ctx.fillText(line, bx + BADGE_PAD, by + 14 + LINE_H * (li+1));
    });

    ctx.fillStyle = COL;
    const numW = ctx.measureText(String(idx+1)).width + 8;
    ctx.beginPath(); ctx.roundRect(rx+3, ry+3, numW, 16, 3); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px -apple-system, sans-serif';
    ctx.fillText(String(idx+1), rx+7, ry+15);
  });
}

function drawAnnotations(annotations, dpr) {
  const screenEl = document.getElementById('screenImg');
  const ac       = document.getElementById('annotateCanvas');
  if (!ac) return;
  const actx = ac.getContext('2d');

  function doDraw() {
    const natW = screenEl.naturalWidth;
    const natH = screenEl.naturalHeight;
    if (!natW || !natH) return;
    ac.width  = natW;
    ac.height = natH;
    drawAnnotationsOnCtx(actx, annotations, natW, natH, dpr);
  }

  if (screenEl.complete && screenEl.naturalWidth) { doDraw(); }
  else { screenEl.addEventListener('load', doDraw, { once: true }); }
}

function appendTableRows(elems, annotations) {
  rebuildTable();
  bindDelBtns();
}

function removeElem(elemName) {
  _pageElems   = _pageElems.filter(function(p) { return p.name !== elemName; });
  _annotations = buildAnnotations(_pageElems, _figmaValueIndex);
  drawAnnotations(_annotations, _dpr);
  rebuildTable();
}

function rebuildTable() {
  const tbody = document.getElementById('diffBody');
  if (!tbody) return;
  const hasFigma = !!_figmaRows.length;
  const figmaVI  = hasFigma ? _figmaValueIndex : {};
  const allRows  = buildPageRows(_pageElems);
  tbody.innerHTML = buildDiffTableHTML(allRows, figmaVI, hasFigma, _annotations, _pageTokens);
  bindDelBtns();
}

function bindDelBtns() {
  document.querySelectorAll('.del-btn[data-elem]').forEach(function(btn) {
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      removeElem(btn.dataset.elem);
    });
  });
}

function copyTable() {
  const rows = [...document.querySelectorAll('#diffBody tr')];
  const tsv = rows.map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent.trim() || '—').join('\t')).join('\n');
  navigator.clipboard.writeText('属性\t元素\t设计稿值\t实现值\t偏差\n' + tsv).then(() => alert('已复制到剪贴板'));
}

function attachClickInspect() {
  const screenImg = document.getElementById('screenImg');
  if (!screenImg) return;

  const wrap = screenImg.closest('.img-wrap');
  if (!wrap) return;

  screenImg.style.cursor = 'crosshair';

  let pickHint = document.getElementById('pickHint');
  if (!pickHint) {
    pickHint = document.createElement('div');
    pickHint.id = 'pickHint';
    pickHint.style.cssText =
      'position:absolute;top:8px;left:8px;font-size:11px;color:rgba(232,234,237,0.7);' +
      'background:rgba(14,15,16,0.75);padding:3px 9px;border-radius:6px;pointer-events:none;' +
      'backdrop-filter:blur(6px);';
    pickHint.textContent = '点击截图精确检测元素';
    wrap.appendChild(pickHint);
  }

  screenImg.addEventListener('click', async function onImgClick(e) {
    if (!screenImg.naturalWidth) return;

    const ratioX = e.offsetX / screenImg.offsetWidth;
    const ratioY = e.offsetY / screenImg.offsetHeight;
    const pageX  = Math.round(ratioX * screenImg.naturalWidth  / _dpr);
    const pageY  = Math.round(ratioY * screenImg.naturalHeight / _dpr);

    const hit = _annotations.find(function(ann) {
      const r = ann.rect;
      return pageX >= r.x && pageX <= r.x + r.width &&
             pageY >= r.y && pageY <= r.y + r.height;
    });
    if (hit) {
      pickHint.textContent = '已删除: ' + hit.elem;
      setTimeout(function() { pickHint.textContent = '点击截图精确检测元素'; }, 2000);
      removeElem(hit.elem);
      return;
    }

    pickHint.textContent = '检测中…';

    let res;
    try {
      res = await chrome.runtime.sendMessage({ action: 'inspectPoint', tabId: _tabId, x: pageX, y: pageY });
    } catch(err) {
      pickHint.textContent = '发送失败: ' + (err.message || err);
      setTimeout(() => { pickHint.textContent = '点击截图精确检测元素'; }, 2500);
      return;
    }

    if (!res || res.error) {
      pickHint.textContent = res ? res.error : '无响应';
      setTimeout(() => { pickHint.textContent = '点击截图精确检测元素'; }, 2500);
      return;
    }

    pickHint.textContent = '已检测: ' + res.element.name;
    setTimeout(() => { pickHint.textContent = '点击截图精确检测元素'; }, 3000);

    const el = res.element;
    const alreadyInTable = _pageElems.some(p => p.name === el.name &&
      p.rect.x === el.rect.x && p.rect.y === el.rect.y);
    if (!alreadyInTable) {
      _pageElems   = _pageElems.concat([el]);
      _annotations = buildAnnotations(_pageElems, _figmaValueIndex);
      drawAnnotations(_annotations, _dpr);
      appendTableRows([el], _annotations);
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

  function syncCanvas() {
    if (!lbImg.naturalWidth) return;
    lbCanvas.width  = lbImg.naturalWidth;
    lbCanvas.height = lbImg.naturalHeight;
    lbCanvas.style.width  = lbImg.offsetWidth  + 'px';
    lbCanvas.style.height = lbImg.offsetHeight + 'px';
    redrawLb();
  }

  function redrawLb() {
    drawAnnotationsOnCtx(lbCtx, lbAnnotations, lbCanvas.width, lbCanvas.height, _dpr);
  }

  function openLightbox(src, asScreenshot) {
    isScreenshot  = !!asScreenshot;
    lbAnnotations = asScreenshot ? _annotations.slice() : [];
    lbPageElems   = asScreenshot ? _pageElems.slice()   : [];
    lbHint.style.display = (_tabId && asScreenshot) ? '' : 'none';
    lbCanvas.style.pointerEvents = (_tabId && asScreenshot) ? 'auto' : 'none';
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
  }

  lb.addEventListener('click', function(e) { if (e.target === lb) closeLightbox(); });
  lbClose.addEventListener('click', closeLightbox);
  document.addEventListener('keydown', function(e) { if (e.key === 'Escape') closeLightbox(); });

  window.addEventListener('resize', function() {
    if (!lb.classList.contains('open')) return;
    lbCanvas.style.width  = lbImg.offsetWidth  + 'px';
    lbCanvas.style.height = lbImg.offsetHeight + 'px';
  });

  lbCanvas.addEventListener('click', async function(e) {
    if (!_tabId || !isScreenshot) return;
    const rect   = lbCanvas.getBoundingClientRect();
    const ratioX = (e.clientX - rect.left) / rect.width;
    const ratioY = (e.clientY - rect.top)  / rect.height;
    const pageX  = Math.round(ratioX * lbCanvas.width  / _dpr);
    const pageY  = Math.round(ratioY * lbCanvas.height / _dpr);

    const hit = lbAnnotations.find(function(ann) {
      const r = ann.rect;
      return pageX >= r.x && pageX <= r.x + r.width &&
             pageY >= r.y && pageY <= r.y + r.height;
    });
    if (hit) {
      lbHint.textContent = '已删除: ' + hit.elem;
      setTimeout(function() { lbHint.textContent = '点击标记元素'; }, 2000);
      removeElem(hit.elem);
      lbPageElems   = _pageElems.slice();
      lbAnnotations = _annotations.slice();
      redrawLb();
      return;
    }

    lbHint.textContent = '检测中…';

    let res;
    try {
      res = await chrome.runtime.sendMessage({ action: 'inspectPoint', tabId: _tabId, x: pageX, y: pageY });
    } catch(err) {
      lbHint.textContent = '发送失败';
      setTimeout(() => { lbHint.textContent = '点击标记元素'; }, 2000);
      return;
    }

    if (!res || res.error) {
      lbHint.textContent = res ? res.error : '无响应';
      setTimeout(() => { lbHint.textContent = '点击标记元素'; }, 2000);
      return;
    }

    lbHint.textContent = '已标记: ' + res.element.name;
    setTimeout(() => { lbHint.textContent = '点击标记元素'; }, 2500);

    const el = res.element;
    const alreadyExists = lbPageElems.some(function(p) {
      return p.name === el.name && p.rect.x === el.rect.x && p.rect.y === el.rect.y;
    });
    if (!alreadyExists) {
      lbPageElems   = lbPageElems.concat([el]);
      lbAnnotations = buildAnnotations(lbPageElems, _figmaValueIndex);

      _pageElems   = _pageElems.concat([el]);
      _annotations = buildAnnotations(_pageElems, _figmaValueIndex);
      drawAnnotations(_annotations, _dpr);
      appendTableRows([el], _annotations);
    }
    redrawLb();
  });

  const ZOOM_SVG = '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">' +
    '<circle cx="5.5" cy="5.5" r="4"/><line x1="8.5" y1="8.5" x2="13" y2="13"/>' +
    '<line x1="5.5" y1="3.5" x2="5.5" y2="7.5"/><line x1="3.5" y1="5.5" x2="7.5" y2="5.5"/></svg>';

  document.querySelectorAll('.img-wrap').forEach(function(wrap) {
    const img = wrap.querySelector('img');
    if (!img) return;

    const btn = document.createElement('button');
    btn.className = 'img-zoom-btn';
    btn.title = '放大查看';
    btn.innerHTML = ZOOM_SVG;
    wrap.appendChild(btn);

    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      openLightbox(img.src, img.id === 'screenImg');
    });
  });
}
