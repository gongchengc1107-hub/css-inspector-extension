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
function figmaColorToHex({ r, g, b, a = 1 }) {
  const toHex = n => Math.round(n * 255).toString(16).padStart(2,'0');
  const hex = '#' + toHex(r) + toHex(g) + toHex(b);
  return a < 1 ? hex.toUpperCase() + ' / ' + Math.round(a * 100) + '%' : hex.toUpperCase();
}
function matchFigmaVal(prop, fs) {
  if (!fs) return '';
  const map = {
    'font-size':     fs.fontSize     ? fs.fontSize + 'px' : '',
    'font-weight':   fs.fontWeight   ? String(fs.fontWeight) : '',
    'font-family':   fs.fontFamily   || '',
    'color':         fs.fills && fs.fills[0] && fs.fills[0].type === 'SOLID' ? figmaColorToHex(fs.fills[0].color) : '',
    'border-radius': fs.cornerRadius ? fs.cornerRadius + 'px' : '',
    'gap':           fs.itemSpacing  ? fs.itemSpacing + 'px' : '',
    'width':         fs.width        ? Math.round(fs.width) + 'px' : '',
    'height':        fs.height       ? Math.round(fs.height) + 'px' : '',
    'padding': (function() {
      if (fs.paddingTop == null) return '';
      const pt = fs.paddingTop||0, pr = fs.paddingRight||0, pb = fs.paddingBottom||0, pl = fs.paddingLeft||0;
      return pt===pr&&pr===pb&&pb===pl ? pt + 'px' : pt + 'px ' + pr + 'px ' + pb + 'px ' + pl + 'px';
    })(),
  };
  return map[prop] || '';
}
function computeDiff(prop, designVal, implVal) {
  if (!designVal || !implVal) return '';
  if (designVal === implVal) return '✓ 一致';
  const dNum = parseFloat(designVal), iNum = parseFloat(implVal);
  if (!isNaN(dNum) && !isNaN(iNum)) {
    const delta = Math.round((iNum - dNum) * 10) / 10;
    return delta === 0 ? '✓ 一致' : (delta > 0 ? '+' + delta : String(delta));
  }
  return '≠ 不一致';
}
function buildFigmaRow(fs) {
  if (!fs) return [];
  const rows = [];
  const push = (prop, designVal) => {
    if (!designVal) return;
    rows.push({ prop, elem: fs.name || 'frame', designVal, implVal: '', diffVal: '' });
  };
  if (fs.fontSize)     push('font-size',     fs.fontSize + 'px');
  if (fs.fontWeight)   push('font-weight',   String(fs.fontWeight));
  if (fs.fontFamily)   push('font-family',   fs.fontFamily);
  if (fs.fills && fs.fills[0] && fs.fills[0].type === 'SOLID') push('color', figmaColorToHex(fs.fills[0].color));
  if (fs.cornerRadius) push('border-radius', fs.cornerRadius + 'px');
  if (fs.paddingTop != null) {
    const pt = fs.paddingTop||0, pr = fs.paddingRight||0, pb = fs.paddingBottom||0, pl = fs.paddingLeft||0;
    push('padding', pt===pr&&pr===pb&&pb===pl ? pt + 'px' : pt + 'px ' + pr + 'px ' + pb + 'px ' + pl + 'px');
  }
  if (fs.itemSpacing) push('gap',    fs.itemSpacing + 'px');
  if (fs.width)       push('width',  Math.round(fs.width) + 'px');
  if (fs.height)      push('height', Math.round(fs.height) + 'px');
  return rows;
}
function buildPageDiffRows(elems, figmaStyles) {
  if (!elems || !elems.length) return [];
  const PROP_MAP = {
    fontSize:        { label:'font-size',     fmt: v => v },
    fontWeight:      { label:'font-weight',   fmt: v => v },
    fontFamily:      { label:'font-family',   fmt: v => v.split(',')[0].trim().replace(/['"]/g,'') },
    color:           { label:'color',         fmt: v => cssColorToHex(v) },
    backgroundColor: { label:'background',    fmt: v => v === 'rgba(0, 0, 0, 0)' ? '' : cssColorToHex(v) },
    borderRadius:    { label:'border-radius', fmt: v => v === '0px' ? '' : v },
  };
  const rows = [];
  for (const el of elems) {
    for (const [key, { label, fmt }] of Object.entries(PROP_MAP)) {
      const raw = el.styles[key];
      if (!raw || raw === 'normal' || raw === 'none') continue;
      const implVal = fmt(raw);
      if (!implVal) continue;
      const designVal = matchFigmaVal(label, figmaStyles);
      const diff = computeDiff(label, designVal, implVal);
      rows.push({ prop: label, elem: el.name, designVal, implVal, diffVal: diff, rect: el.rect });
    }
    const { paddingTop: pt, paddingRight: pr, paddingBottom: pb, paddingLeft: pl } = el.styles;
    if (pt || pr || pb || pl) {
      const implVal = [pt,pr,pb,pl].every(v => v === pt) ? pt : pt + ' ' + pr + ' ' + pb + ' ' + pl;
      const designVal = matchFigmaVal('padding', figmaStyles);
      rows.push({ prop:'padding', elem:el.name, designVal, implVal, diffVal: computeDiff('padding', designVal, implVal), rect: el.rect });
    }
  }
  return rows;
}
function buildAnnotations(pageElems, diffRows) {
  const byRect = new Map();
  for (const el of (pageElems || [])) {
    if (!el.rect) continue;
    const key = el.name;
    if (!byRect.has(key)) {
      const lines = [];
      const s = el.styles;
      if (s.fontSize) lines.push('font-size: ' + s.fontSize);
      if (s.color && s.color !== 'rgba(0, 0, 0, 0)') lines.push('color: ' + cssColorToHex(s.color));
      if (s.fontWeight && s.fontWeight !== '400') lines.push('weight: ' + s.fontWeight);
      if (s.borderRadius && s.borderRadius !== '0px') lines.push('radius: ' + s.borderRadius);
      if (s.paddingTop && s.paddingTop !== '0px') lines.push('pad: ' + s.paddingTop + ' ' + s.paddingRight + ' ' + s.paddingBottom + ' ' + s.paddingLeft);
      byRect.set(key, { rect: el.rect, elem: el.name, lines, diffs: [] });
    }
  }
  for (const row of (diffRows || [])) {
    if (!row.rect || !row.diffVal || row.diffVal === '✓ 一致') continue;
    const entry = byRect.get(row.elem);
    if (entry) entry.diffs.push(row.prop + ': ' + row.implVal + (row.designVal ? ' (设计 ' + row.designVal + ')' : ''));
  }
  return [...byRect.values()];
}

function render(data) {
  const { screenshotDataUrl, figmaImageDataUrl, pageInfo, fileKey, nodeId, pageStyles, figmaStyles } = data;
  const title   = ((pageInfo && pageInfo.title) || 'Untitled').replace(/</g,'&lt;');
  const pageUrl = ((pageInfo && pageInfo.url)   || '');
  const dateStr = new Date().toLocaleString('zh-CN');
  const figmaId = nodeId ? fileKey + ' / ' + nodeId : fileKey;

  const pageElems = (pageStyles && pageStyles.rows) || (Array.isArray(pageStyles) ? pageStyles : []);
  const dpr       = (pageStyles && pageStyles.dpr)  || 1;

  const figmaRows    = buildFigmaRow(figmaStyles);
  const pageDiffRows = buildPageDiffRows(pageElems, figmaStyles);
  const allRows      = [...figmaRows, ...pageDiffRows];
  const annotations  = buildAnnotations(pageElems, allRows);

  const diffRowsHTML = allRows.length
    ? allRows.map((r, i) =>
        '<tr class="' + (i%2===0?'even':'') + '">' +
        '<td class="prop">' + esc(r.prop) + '</td>' +
        '<td>' + esc(r.elem) + '</td>' +
        '<td class="' + (r.designVal?'':'empty') + '">' + esc(r.designVal) + '</td>' +
        '<td class="' + (r.implVal?'':'empty') + '">' + esc(r.implVal) + '</td>' +
        '<td class="diff ' + (r.diffVal && r.diffVal !== '✓ 一致' ? 'has-diff' : '') + '">' + esc(r.diffVal) + '</td>' +
        '</tr>'
      ).join('')
    : '<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:24px">未检测到页面元素数据</td></tr>';

  document.title = 'CSS 走查报告 — ' + title;

  document.getElementById('app').innerHTML =
    '<div class="header">' +
    '<div class="logo"><svg viewBox="0 0 18 18" fill="none" stroke="white" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="14" height="14" rx="3"/><circle cx="9" cy="9" r="2.5"/><line x1="9" y1="2" x2="9" y2="4.5"/><line x1="9" y1="13.5" x2="9" y2="16"/><line x1="2" y1="9" x2="4.5" y2="9"/><line x1="13.5" y1="9" x2="16" y2="9"/></svg></div>' +
    '<div class="header-text"><h1>CSS 走查报告</h1><p>' + title + '</p></div>' +
    '</div>' +

    '<div class="meta-bar">' +
    '<span>📅 ' + dateStr + '</span>' +
    '<span>🔗 <a href="' + pageUrl + '" target="_blank">' + pageUrl.slice(0,80) + (pageUrl.length>80?'…':'') + '</a></span>' +
    '<span>🎨 <span class="badge">Figma</span> ' + esc(figmaId) + '</span>' +
    '</div>' +

    '<div class="section-label">并排对比</div>' +
    '<div class="compare-cols">' +

    '<div class="compare-col">' +
    '<div class="col-label"><div class="col-dot" style="background:#BF5AF2"></div>Figma 设计稿</div>' +
    '<div class="img-wrap"><img id="figmaImg" src="' + figmaImageDataUrl + '" alt="Figma 设计稿"/><span class="img-label">设计稿</span></div>' +
    '</div>' +

    '<div class="compare-col">' +
    '<div class="col-label"><div class="col-dot" style="background:#30B0C7"></div>当前页面实现<span style="margin-left:auto;font-size:11px;color:var(--text3)">框 = 已检测元素</span></div>' +
    '<div class="img-wrap" style="position:relative">' +
    '<img id="screenImg" src="' + screenshotDataUrl + '" style="display:block;width:100%"/>' +
    '<canvas id="annotateCanvas" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></canvas>' +
    '<span class="img-label">实现</span></div>' +
    '</div>' +

    '</div>' +

    '<div class="section-label">叠加对比</div>' +
    '<div class="overlay-controls">' +
    '<button class="ctrl-btn active" id="btnOverlay">叠加</button>' +
    '<button class="ctrl-btn" id="btnDiff">差异高亮</button>' +
    '<label style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--text2)">透明度<input type="range" id="opacitySlider" min="0" max="100" value="50"/><span id="opacityVal">50%</span></label>' +
    '</div>' +
    '<div class="overlay-wrap show" id="overlayWrap">' +
    '<img id="overlayBase" src="' + screenshotDataUrl + '" style="width:100%;display:block"/>' +
    '<canvas id="overlayCanvas"></canvas>' +
    '</div>' +

    '<div class="diff-section">' +
    '<div class="section-label">CSS 差异标注</div>' +
    '<p class="hint">红框 = 与设计稿有偏差 · 蓝框 = 已扫描元素 · <kbd>Tab</kbd> 切换单元格</p>' +
    '<table class="diff-table"><thead><tr>' +
    '<th style="width:140px">属性</th><th style="width:200px">元素</th><th>设计稿值</th><th>实现值</th><th style="width:140px">偏差</th>' +
    '</tr></thead><tbody id="diffBody">' + diffRowsHTML + '</tbody></table>' +
    '</div>' +

    '<div class="export-bar">' +
    '<button class="export-btn" id="btnExport">导出 PDF</button>' +
    '<button class="secondary-btn" id="btnCopy">复制表格数据</button>' +
    '</div>';

  document.getElementById('btnOverlay').addEventListener('click', () => setMode('overlay'));
  document.getElementById('btnDiff').addEventListener('click',    () => setMode('diff'));
  document.getElementById('opacitySlider').addEventListener('input', updateOverlay);
  document.getElementById('btnExport').addEventListener('click',  () => window.print());
  document.getElementById('btnCopy').addEventListener('click',    copyTable);

  initOverlay(figmaImageDataUrl, screenshotDataUrl);
  drawAnnotations(annotations, dpr);
}

let _overlayDraw = null;
let _overlayMode = 'overlay';

function setMode(mode) {
  _overlayMode = mode;
  document.querySelectorAll('.ctrl-btn').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById('btn' + mode[0].toUpperCase() + mode.slice(1));
  if (btn) btn.classList.add('active');
  if (_overlayDraw) _overlayDraw();
}

function updateOverlay() {
  const pct = document.getElementById('opacitySlider').value;
  document.getElementById('opacityVal').textContent = pct + '%';
  if (_overlayDraw) _overlayDraw();
}

function initOverlay(figmaSrc, screenSrc) {
  const canvas = document.getElementById('overlayCanvas');
  const ctx    = canvas.getContext('2d');
  let figmaImg, screenImg;

  function loadImg(src) {
    return new Promise(resolve => { const img = new Image(); img.onload = () => resolve(img); img.src = src; });
  }

  _overlayDraw = function() {
    if (!figmaImg || !screenImg) return;
    const alpha = parseFloat(document.getElementById('opacitySlider').value) / 100;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    if (_overlayMode === 'overlay') {
      const fScale = W / figmaImg.naturalWidth;
      const fH     = figmaImg.naturalHeight * fScale;
      ctx.globalAlpha = alpha;
      ctx.drawImage(figmaImg, 0, 0, W, fH);
      ctx.globalAlpha = 1;
    } else {
      const o1 = new OffscreenCanvas(W,H), o2 = new OffscreenCanvas(W,H);
      const c1 = o1.getContext('2d'), c2 = o2.getContext('2d');
      const fScale = W / figmaImg.naturalWidth;
      const fH     = figmaImg.naturalHeight * fScale;
      c1.drawImage(figmaImg,  0, 0, W, fH);
      c2.drawImage(screenImg, 0, 0, W, H);
      const d1 = c1.getImageData(0,0,W,H).data, d2 = c2.getImageData(0,0,W,H).data;
      const out = ctx.createImageData(W,H);
      for (let i = 0; i < d1.length; i += 4) {
        const diff = (Math.abs(d1[i]-d2[i]) + Math.abs(d1[i+1]-d2[i+1]) + Math.abs(d1[i+2]-d2[i+2])) / 3;
        if (diff > 16) { out.data[i]=255; out.data[i+1]=Math.round(107*(1-diff/255)); out.data[i+2]=Math.round(53*(1-diff/255)); out.data[i+3]=Math.min(255,diff*3); }
      }
      ctx.putImageData(out, 0, 0);
    }
  };

  Promise.all([loadImg(figmaSrc), loadImg(screenSrc)]).then(([fi, si]) => {
    figmaImg = fi; screenImg = si;
    const base = document.getElementById('overlayBase');
    canvas.width  = base.naturalWidth  || base.offsetWidth;
    canvas.height = base.naturalHeight || base.offsetHeight;
    _overlayDraw();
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
    const scaleX = natW / (screenEl.offsetWidth  * dpr);
    const scaleY = natH / (screenEl.offsetHeight * dpr);
    actx.clearRect(0, 0, natW, natH);

    annotations.forEach(function(ann, idx) {
      const { x, y, width, height } = ann.rect;
      const rx = x * dpr * scaleX, ry = y * dpr * scaleY;
      const rw = width * dpr * scaleX, rh = height * dpr * scaleY;
      const hasDiff = ann.diffs && ann.diffs.length > 0;
      const boxColor = hasDiff ? '#FF3B30' : '#30B0C7';

      actx.strokeStyle = boxColor; actx.lineWidth = 2;
      actx.strokeRect(rx, ry, rw, rh);
      actx.fillStyle = hasDiff ? 'rgba(255,59,48,0.10)' : 'rgba(48,176,199,0.08)';
      actx.fillRect(rx, ry, rw, rh);

      const displayLines = hasDiff ? ann.diffs.slice(0,4) : ann.lines.slice(0,4);
      if (!displayLines.length) return;

      const BADGE_PAD = 8, LINE_H = 18;
      const maxLen  = Math.max.apply(null, displayLines.map(function(l){ return l.length; }));
      const BADGE_W = Math.min(maxLen * 6.5 + BADGE_PAD * 2, 400);
      const BADGE_H = LINE_H * (displayLines.length + 1) + 8;
      let bx = rx, by = ry - BADGE_H - 4;
      if (by < 2)             by = ry + rh + 4;
      if (by + BADGE_H > natH) by = Math.max(2, natH - BADGE_H - 2);
      if (bx + BADGE_W > natW) bx = natW - BADGE_W - 4;
      if (bx < 2)             bx = 2;

      actx.fillStyle = 'rgba(14,15,16,0.94)';
      actx.beginPath(); actx.roundRect(bx, by, BADGE_W, BADGE_H, 5); actx.fill();
      actx.strokeStyle = hasDiff ? 'rgba(255,59,48,0.7)' : 'rgba(48,176,199,0.7)';
      actx.lineWidth = 1; actx.stroke();

      actx.font = 'bold 11px "SF Mono", Menlo, monospace';
      actx.fillStyle = hasDiff ? '#FF6B35' : '#30B0C7';
      actx.fillText((idx+1) + '. ' + ann.elem, bx + BADGE_PAD, by + 14);

      actx.font = '11px "SF Mono", Menlo, monospace';
      actx.fillStyle = hasDiff ? '#ff9a8b' : '#aad4e5';
      displayLines.forEach(function(line, li) {
        actx.fillText(line, bx + BADGE_PAD, by + 14 + LINE_H * (li+1));
      });

      actx.fillStyle = boxColor;
      const numW = actx.measureText(String(idx+1)).width + 8;
      actx.beginPath(); actx.roundRect(rx+3, ry+3, numW, 16, 3); actx.fill();
      actx.fillStyle = '#fff';
      actx.font = 'bold 12px -apple-system, sans-serif';
      actx.fillText(String(idx+1), rx+7, ry+15);
    });
  }

  if (screenEl.complete && screenEl.naturalWidth) { doDraw(); }
  else { screenEl.addEventListener('load', doDraw, { once: true }); }
}

function copyTable() {
  const rows = [...document.querySelectorAll('#diffBody tr')];
  const tsv = rows.map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent.trim() || '—').join('\t')).join('\n');
  navigator.clipboard.writeText('属性\t元素\t设计稿值\t实现值\t偏差\n' + tsv).then(() => alert('已复制到剪贴板'));
}

chrome.storage.session.get('compareMeta', function(result) {
  console.log('[report] compareMeta:', result);
  if (!result || !result.compareMeta) {
    document.getElementById('app').innerHTML = '<div class="loading">未找到对比数据（compareMeta 为空）</div>';
    return;
  }
  const meta = result.compareMeta;
  loadImagesFromIDB(function(screenshotDataUrl, figmaImageDataUrl) {
    console.log('[report] images loaded, screenshot len:', screenshotDataUrl && screenshotDataUrl.length, 'figma len:', figmaImageDataUrl && figmaImageDataUrl.length);
    render(Object.assign({ screenshotDataUrl, figmaImageDataUrl }, meta));
  });
});

function loadImagesFromIDB(cb) {
  const req = indexedDB.open('css-inspector', 1);
  req.onupgradeneeded = e => { e.target.result.createObjectStore('images'); };
  req.onsuccess = e => {
    const db = e.target.result;
    const tx = db.transaction('images', 'readonly');
    const store = tx.objectStore('images');
    const r1 = store.get('screenshot');
    const r2 = store.get('figma');
    let screenshot, figma;
    r1.onsuccess = () => {
      screenshot = r1.result;
      console.log('[report] IDB screenshot:', screenshot ? screenshot.length : 'null');
      if (figma !== undefined) { db.close(); cb(screenshot, figma); }
    };
    r2.onsuccess = () => {
      figma = r2.result;
      console.log('[report] IDB figma:', figma ? figma.length : 'null');
      if (screenshot !== undefined) { db.close(); cb(screenshot, figma); }
    };
    tx.onerror = () => {
      console.error('[report] IDB tx error:', tx.error);
      db.close();
      document.getElementById('app').innerHTML = '<div class="loading">图片加载失败: ' + tx.error + '</div>';
    };
  };
  req.onerror = () => {
    console.error('[report] IDB open error:', req.error);
    document.getElementById('app').innerHTML = '<div class="loading">数据库读取失败: ' + req.error + '</div>';
  };
}
