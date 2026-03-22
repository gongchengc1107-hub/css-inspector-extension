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
function buildAnnotations(pageElems) {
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
      byRect.set(key, { rect: el.rect, elem: el.name, lines });
    }
  }
  return [...byRect.values()];
}

function render(data) {
  const { screenshotDataUrl, figmaImageDataUrl, pageInfo, pageStyles } = data;
  const title   = ((pageInfo && pageInfo.title) || 'Untitled').replace(/</g,'&lt;');
  const pageUrl = ((pageInfo && pageInfo.url)   || '');
  const dateStr = new Date().toLocaleString('zh-CN');

  const pageElems = (pageStyles && pageStyles.rows) || (Array.isArray(pageStyles) ? pageStyles : []);
  const dpr       = (pageStyles && pageStyles.dpr)  || 1;

  const allRows     = buildPageRows(pageElems);
  const annotations = buildAnnotations(pageElems);

  const diffRowsHTML = allRows.length
    ? allRows.map((r, i) =>
        '<tr class="' + (i%2===0?'even':'') + '">' +
        '<td class="prop">' + esc(r.prop) + '</td>' +
        '<td>' + esc(r.elem) + '</td>' +
        '<td class="' + (r.val?'':'empty') + '">' + esc(r.val) + '</td>' +
        '</tr>'
      ).join('')
    : '<tr><td colspan="3" style="text-align:center;color:var(--text3);padding:24px">未检测到页面元素数据</td></tr>';

  const screenshotSection = figmaImageDataUrl
    ? '<div class="compare-grid">' +
      '<div class="compare-col">' +
      '<div class="col-label"><div class="col-dot" style="background:#BF5AF2"></div>Figma 设计稿</div>' +
      '<div class="img-wrap"><img src="' + figmaImageDataUrl + '" style="display:block;width:100%"/></div>' +
      '</div>' +
      '<div class="compare-col">' +
      '<div class="col-label"><div class="col-dot" style="background:#30B0C7"></div>当前页面实现<span style="margin-left:auto;font-size:11px;color:var(--text3)">框 = 已检测元素</span></div>' +
      '<div class="img-wrap" style="position:relative">' +
      '<img id="screenImg" src="' + screenshotDataUrl + '" style="display:block;width:100%"/>' +
      '<canvas id="annotateCanvas" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></canvas>' +
      '</div></div></div>'
    : '<div class="compare-cols">' +
      '<div class="compare-col">' +
      '<div class="col-label"><div class="col-dot" style="background:#30B0C7"></div>当前页面实现<span style="margin-left:auto;font-size:11px;color:var(--text3)">框 = 已检测元素</span></div>' +
      '<div class="img-wrap" style="position:relative">' +
      '<img id="screenImg" src="' + screenshotDataUrl + '" style="display:block;width:100%"/>' +
      '<canvas id="annotateCanvas" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></canvas>' +
      '</div></div></div>';

  document.title = 'CSS 走查报告 — ' + title;
  document.getElementById('app').innerHTML =
    '<div class="header">' +
    '<div class="logo"><svg viewBox="0 0 18 18" fill="none" stroke="white" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="14" height="14" rx="3"/><circle cx="9" cy="9" r="2.5"/><line x1="9" y1="2" x2="9" y2="4.5"/><line x1="9" y1="13.5" x2="9" y2="16"/><line x1="2" y1="9" x2="4.5" y2="9"/><line x1="13.5" y1="9" x2="16" y2="9"/></svg></div>' +
    '<div class="header-text"><h1>CSS 走查报告</h1><p>' + title + '</p></div>' +
    '</div>' +
    '<div class="meta-bar">' +
    '<span>📅 ' + dateStr + '</span>' +
    '<span>🔗 <a href="' + pageUrl + '" target="_blank">' + pageUrl.slice(0,80) + (pageUrl.length>80?'…':'') + '</a></span>' +
    '</div>' +
    '<div class="section-label">' + (figmaImageDataUrl ? '并排对比' : '页面截图') + '</div>' +
    screenshotSection +
    '<div class="diff-section">' +
    '<div class="section-label">CSS 元素属性</div>' +
    '<p class="hint">蓝框 = 已扫描元素，气泡显示实测 CSS 值</p>' +
    '<table class="diff-table"><thead><tr>' +
    '<th style="width:160px">属性</th><th style="width:220px">元素</th><th>实现值</th>' +
    '</tr></thead><tbody id="diffBody">' + diffRowsHTML + '</tbody></table>' +
    '</div>' +
    '<div class="export-bar">' +
    '<button class="export-btn" id="btnExport">导出 PDF</button>' +
    '<button class="secondary-btn" id="btnCopy">复制表格数据</button>' +
    '</div>';

  document.getElementById('btnExport').addEventListener('click', () => window.print());
  document.getElementById('btnCopy').addEventListener('click', copyTable);
  drawAnnotations(annotations, dpr);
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

      actx.strokeStyle = '#30B0C7'; actx.lineWidth = 2;
      actx.strokeRect(rx, ry, rw, rh);
      actx.fillStyle = 'rgba(48,176,199,0.08)';
      actx.fillRect(rx, ry, rw, rh);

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

      actx.fillStyle = 'rgba(14,15,16,0.94)';
      actx.beginPath(); actx.roundRect(bx, by, BADGE_W, BADGE_H, 5); actx.fill();
      actx.strokeStyle = 'rgba(48,176,199,0.7)';
      actx.lineWidth = 1; actx.stroke();

      actx.font = 'bold 11px "SF Mono", Menlo, monospace';
      actx.fillStyle = '#30B0C7';
      actx.fillText((idx+1) + '. ' + ann.elem, bx + BADGE_PAD, by + 14);

      actx.font = '11px "SF Mono", Menlo, monospace';
      actx.fillStyle = '#aad4e5';
      displayLines.forEach(function(line, li) {
        actx.fillText(line, bx + BADGE_PAD, by + 14 + LINE_H * (li+1));
      });

      actx.fillStyle = '#30B0C7';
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
  if (!result || !result.compareMeta) {
    document.getElementById('app').innerHTML = '<div class="loading">未找到对比数据，请重新从扩展生成报告。</div>';
    return;
  }
  const meta = result.compareMeta;
  loadImagesFromIDB(function(screenshotDataUrl, figmaImageDataUrl) {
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
    let screenshot, figma, count = 0;
    function done() { if (++count === 2) { db.close(); cb(screenshot, figma || null); } }
    r1.onsuccess = () => { screenshot = r1.result; done(); };
    r2.onsuccess = () => { figma = r2.result; done(); };
    tx.onerror = () => {
      db.close();
      document.getElementById('app').innerHTML = '<div class="loading">图片加载失败: ' + tx.error + '</div>';
    };
  };
  req.onerror = () => {
    document.getElementById('app').innerHTML = '<div class="loading">数据库读取失败: ' + req.error + '</div>';
  };
}
