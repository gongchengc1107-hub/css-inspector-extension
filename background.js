chrome.commands.onCommand.addListener((command) => {
  if (command === 'toggle-inspector') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs[0]) return;
      chrome.storage.local.get('inspectorOn', ({ inspectorOn }) => {
        const newState = !inspectorOn;
        chrome.storage.local.set({ inspectorOn: newState });
        chrome.tabs.sendMessage(tabs[0].id, { action: newState ? 'enable' : 'disable' }, () => {
          if (chrome.runtime.lastError) {}
        });
        setIcon(newState);
      });
    });
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.action === 'startCompare') {
    handleCompare(msg).then(sendResponse).catch(err => sendResponse({ error: err.message }));
    return true;
  }
  if (msg.action === 'inspectPoint') {
    handleInspectPoint(msg).then(sendResponse).catch(err => sendResponse({ error: err.message }));
    return true;
  }
  if (msg.action === 'relayToTab') {
    chrome.windows.getLastFocused({ populate: true }, win => {
      if (!win) return;
      const tab = win.tabs && win.tabs.find(t =>
        t.active && t.url &&
        !t.url.startsWith('chrome-extension') &&
        !t.url.startsWith('chrome:')
      );
      if (!tab) return;
      chrome.tabs.sendMessage(tab.id, msg.tabMsg, () => { if (chrome.runtime.lastError) {} });
    });
    return false;
  }
  if (msg.action === 'stepUpdate') {
    return false;
  }
});

async function handleCompare({ figmaUrl, figmaToken }) {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs[0]) throw new Error('未找到当前标签页');

  await sendStepUpdate(tabs[0].id, 1);
  const screenshotDataUrl = await chrome.tabs.captureVisibleTab(tabs[0].windowId, { format: 'png' });
  const pageStyles = await collectPageStyles(tabs[0].id);
  const pageInfo   = { url: tabs[0].url, title: tabs[0].title, tabId: tabs[0].id, figmaUrl: (figmaUrl || '').trim() };

  let figmaStyles = null;
  if (figmaUrl && figmaUrl.trim() && figmaToken && figmaToken.trim()) {
    await sendStepUpdate(tabs[0].id, 2);
    figmaStyles = await fetchFigmaStyles(figmaUrl.trim(), figmaToken.trim());
  }

  await sendStepUpdate(tabs[0].id, 3);
  await notifyCompareReady({ screenshotDataUrl, pageInfo, pageStyles, figmaStyles });
  return { ok: true };
}


async function fetchFigmaStyles(figmaUrl, token) {
  const fileKey  = parseFigmaFileKey(figmaUrl);
  const nodeId   = parseFigmaNodeId(figmaUrl);
  if (!fileKey) throw new Error('无法解析 Figma 文件 ID');

  const headers = { 'X-Figma-Token': token };

  const nodesParam = nodeId ? '?ids=' + encodeURIComponent(nodeId) : '';
  const endpoint   = nodeId
    ? 'https://api.figma.com/v1/files/' + fileKey + '/nodes' + nodesParam
    : 'https://api.figma.com/v1/files/' + fileKey;

  const resp = await fetch(endpoint, { headers });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    throw new Error('Figma API 错误 ' + resp.status + (txt ? ': ' + txt.slice(0, 120) : ''));
  }
  const data = await resp.json();

  const root = nodeId
    ? data.nodes && data.nodes[Object.keys(data.nodes)[0]]?.document
    : data.document;

  if (!root) throw new Error('未找到 Figma 节点数据');

  const styleValues = {
    fontSize:        new Set(),
    fontWeight:      new Set(),
    fontFamily:      new Set(),
    lineHeight:      new Set(),
    letterSpacing:   new Set(),
    color:           new Set(),
    backgroundColor: new Set(),
    borderRadius:    new Set(),
    borderWidth:     new Set(),
    borderColor:     new Set(),
    paddingTop:      new Set(),
    paddingRight:    new Set(),
    paddingBottom:   new Set(),
    paddingLeft:     new Set(),
    gap:             new Set(),
  };

  collectFigmaValues(root, styleValues, 0);

  const rows = [];
  for (const [key, set] of Object.entries(styleValues)) {
    for (const val of set) {
      rows.push({ prop: key, val });
    }
  }
  return { rows, valueIndex: buildValueIndex(styleValues) };
}

function collectFigmaValues(node, out, depth) {
  if (!node || depth > 10) return;

  const st = node.style || {};
  if (st.fontSize)      out.fontSize.add(Math.round(st.fontSize) + 'px');
  if (st.fontWeight)    out.fontWeight.add(String(st.fontWeight));
  if (st.fontFamily)    out.fontFamily.add(st.fontFamily.split(',')[0].trim().replace(/['"]/g,''));
  if (st.lineHeightPx)  out.lineHeight.add(Math.round(st.lineHeightPx) + 'px');
  if (st.letterSpacing) out.letterSpacing.add(st.letterSpacing + 'px');

  const fills = node.fills || [];
  const solidFill = fills.find(f => f.type === 'SOLID' && f.visible !== false);
  if (solidFill) {
    const hex = figmaColorToHex(solidFill.color, solidFill.opacity);
    out.color.add(hex);
    out.backgroundColor.add(hex);
  }

  const strokes = node.strokes || [];
  const solidStroke = strokes.find(s => s.type === 'SOLID' && s.visible !== false);
  if (solidStroke) out.borderColor.add(figmaColorToHex(solidStroke.color, solidStroke.opacity));
  if (node.strokeWeight) out.borderWidth.add(node.strokeWeight + 'px');

  if (node.cornerRadius) out.borderRadius.add(Math.round(node.cornerRadius) + 'px');
  if (node.paddingTop    != null) out.paddingTop.add(node.paddingTop    + 'px');
  if (node.paddingRight  != null) out.paddingRight.add(node.paddingRight  + 'px');
  if (node.paddingBottom != null) out.paddingBottom.add(node.paddingBottom + 'px');
  if (node.paddingLeft   != null) out.paddingLeft.add(node.paddingLeft   + 'px');
  if (node.itemSpacing   != null) out.gap.add(Math.round(node.itemSpacing) + 'px');

  if (node.children) {
    for (const child of node.children) collectFigmaValues(child, out, depth + 1);
  }
}

function buildValueIndex(styleValues) {
  const PROP_CSS = {
    fontSize:        'font-size',
    fontWeight:      'font-weight',
    fontFamily:      'font-family',
    lineHeight:      'line-height',
    letterSpacing:   'letter-spacing',
    color:           'color',
    backgroundColor: 'background',
    borderRadius:    'border-radius',
    borderWidth:     'border-width',
    borderColor:     'border-color',
    gap:             'gap',
  };
  const index = {};
  for (const [key, cssProp] of Object.entries(PROP_CSS)) {
    index[cssProp] = styleValues[key] ? [...styleValues[key]] : [];
  }
  const padKeys = ['paddingTop','paddingRight','paddingBottom','paddingLeft'];
  const padSets = padKeys.map(k => styleValues[k] ? [...styleValues[k]] : []);
  index['padding'] = [...new Set(padSets.flat())];
  return index;
}

function parseFigmaFileKey(url) {
  const m = url.match(/figma\.com\/(?:file|design)\/([A-Za-z0-9]+)/);
  return m ? m[1] : null;
}

function parseFigmaNodeId(url) {
  const m = url.match(/node-id=([^&]+)/);
  if (!m) return null;
  return decodeURIComponent(m[1]).replace(/-/g, ':');
}

function figmaColorToHex(c, opacity) {
  if (!c) return '';
  const r = Math.round((c.r || 0) * 255);
  const g = Math.round((c.g || 0) * 255);
  const b = Math.round((c.b || 0) * 255);
  const a = opacity !== undefined ? opacity : (c.a !== undefined ? c.a : 1);
  const hex = '#' + [r,g,b].map(v => v.toString(16).padStart(2,'0')).join('').toUpperCase();
  return a < 0.99 ? 'rgba(' + r + ',' + g + ',' + b + ',' + +a.toFixed(2) + ')' : hex;
}

async function collectPageStyles(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const PROPS = ['fontSize','fontWeight','fontFamily','color','backgroundColor',
                       'borderRadius','paddingTop','paddingRight','paddingBottom','paddingLeft',
                       'gap','lineHeight','letterSpacing','borderWidth','borderColor','opacity',
                       'marginTop','marginRight','marginBottom','marginLeft'];
        const dpr  = window.devicePixelRatio || 1;
        const vw   = window.innerWidth;
        const vh   = window.innerHeight;

        const seen     = new Set();
        const seenName = new Set();
        const rows     = [];
        const tokenSets = {};
        for (const p of PROPS) tokenSets[p] = new Set();

        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
        let node;
        while ((node = walker.nextNode())) {
          if (seen.has(node)) continue;
          seen.add(node);

          const rect = node.getBoundingClientRect();
          if (rect.width < 1 || rect.height < 1) continue;
          if (rect.right < 0 || rect.bottom < 0 || rect.left > vw || rect.top > vh) continue;

          const cs = window.getComputedStyle(node);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;

          const tag  = node.tagName.toLowerCase();
          const cls  = [...node.classList].slice(0, 3).map(c => '.' + c).join('') || '';
          const name = tag + cls;

          if (seenName.has(name)) {
            for (const p of PROPS) { const v = cs[p]; if (v) tokenSets[p].add(v); }
            continue;
          }
          seenName.add(name);

          const styles = {};
          for (const p of PROPS) {
            const v = cs[p];
            styles[p] = v;
            if (v) tokenSets[p].add(v);
          }
          rows.push({
            name,
            styles,
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          });
        }

        const pageTokens = {};
        for (const [p, s] of Object.entries(tokenSets)) pageTokens[p] = [...s];

        return { rows, dpr, pageTokens };
      },
    });
    return results?.[0]?.result || { rows: [], dpr: 1, pageTokens: {} };
  } catch {
    return { rows: [], dpr: 1, pageTokens: {} };
  }
}

async function handleInspectPoint({ tabId, x, y }) {
  if (!tabId) throw new Error('缺少 tabId');
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: function(px, py) {
      const PROPS = ['fontSize','fontWeight','fontFamily','lineHeight','letterSpacing',
                     'color','backgroundColor','borderRadius',
                     'paddingTop','paddingRight','paddingBottom','paddingLeft',
                     'marginTop','marginRight','marginBottom','marginLeft',
                     'gap','width','height','display','flexDirection','alignItems',
                     'justifyContent','borderWidth','borderColor','opacity'];
      const el = document.elementFromPoint(px, py);
      if (!el || el === document.documentElement || el === document.body) return null;
      const cs   = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const tag = el.tagName.toLowerCase();
      const cls = [...el.classList].slice(0, 2).map(c => '.' + c).join('') || '';
      const styles = {};
      for (const p of PROPS) styles[p] = cs[p];

      const dpr = window.devicePixelRatio || 1;
      const vw  = window.innerWidth;
      const vh  = window.innerHeight;

      const candidates = Array.from(document.querySelectorAll('*')).filter(n => {
        if (n === el || n === document.body || n === document.documentElement) return false;
        if (el.contains(n) || n.contains(el)) return false;
        const r = n.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return false;
        if (r.right < 0 || r.bottom < 0 || r.left > vw || r.top > vh) return false;
        const ncs = window.getComputedStyle(n);
        if (ncs.display === 'none' || ncs.visibility === 'hidden' || ncs.opacity === '0') return false;
        return true;
      }).map(n => n.getBoundingClientRect());

      function nearestGap(dir) {
        const elL = rect.left, elR = rect.right, elT = rect.top, elB = rect.bottom;
        let best = null;
        for (const r of candidates) {
          let gap = null;
          if (dir === 'top'    && r.bottom <= elT) {
            const overlapX = Math.min(elR, r.right) - Math.max(elL, r.left);
            if (overlapX > 0) gap = elT - r.bottom;
          } else if (dir === 'bottom' && r.top >= elB) {
            const overlapX = Math.min(elR, r.right) - Math.max(elL, r.left);
            if (overlapX > 0) gap = r.top - elB;
          } else if (dir === 'left'   && r.right <= elL) {
            const overlapY = Math.min(elB, r.bottom) - Math.max(elT, r.top);
            if (overlapY > 0) gap = elL - r.right;
          } else if (dir === 'right'  && r.left >= elR) {
            const overlapY = Math.min(elB, r.bottom) - Math.max(elT, r.top);
            if (overlapY > 0) gap = r.left - elR;
          }
          if (gap !== null && (best === null || gap < best)) best = gap;
        }
        if (best === null) {
          if (dir === 'top')    best = elT;
          if (dir === 'bottom') best = vh - elB;
          if (dir === 'left')   best = elL;
          if (dir === 'right')  best = vw - elR;
        }
        return Math.round(best);
      }

      const spacing = {
        top:    nearestGap('top'),
        bottom: nearestGap('bottom'),
        left:   nearestGap('left'),
        right:  nearestGap('right'),
      };

      return {
        name: `${tag}${cls}`,
        styles,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        dpr,
        spacing,
      };
    },
    args: [x, y],
  });
  const result = results?.[0]?.result;
  if (!result) throw new Error('未找到可检测的元素');
  return { ok: true, element: result };
}

function sendStepUpdate(tabId, step) {
  chrome.storage.session.set({ compareStep: step }).catch(() => {});
  return Promise.resolve();
}

async function notifyCompareReady(payload) {
  const { screenshotDataUrl, pageInfo, pageStyles, figmaStyles } = payload;
  const meta = { pageInfo, pageStyles, figmaStyles: figmaStyles || null };

  try { await chrome.storage.session.set({ compareMeta: meta }); }
  catch(e) { console.error('[bg] session.set failed:', e); }

  try { await storeScreenshotInIDB(screenshotDataUrl); }
  catch(e) { console.error('[bg] IDB save failed:', e); }

  const url = chrome.runtime.getURL('report.html');
  await chrome.tabs.create({ url, active: true });
}

function storeScreenshotInIDB(screenshotDataUrl) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('css-inspector', 1);
    req.onupgradeneeded = e => { e.target.result.createObjectStore('images'); };
    req.onsuccess = e => {
      const db = e.target.result;
      const tx = db.transaction('images', 'readwrite');
      const store = tx.objectStore('images');
      store.put(screenshotDataUrl, 'screenshot');
      store.delete('figma');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror    = () => { db.close(); reject(tx.error); };
    };
    req.onerror = () => reject(req.error);
  });
}


function drawIcon(size, isOn, isDark) {
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const r = size * 0.22;
  const cx = size / 2, cy = size / 2;
  ctx.beginPath();
  roundRect(ctx, 0, 0, size, size, r);
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#FF2D55');
  grad.addColorStop(1, '#FF6B35');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.beginPath();
  roundRect(ctx, 0, 0, size, size * 0.5, r);
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = size * 0.07;
  ctx.lineCap = 'round';
  const m = size * 0.22, inner = size * 0.16;
  ctx.beginPath(); ctx.moveTo(m, m+inner); ctx.lineTo(m, m); ctx.lineTo(m+inner, m); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(size-m-inner, m); ctx.lineTo(size-m, m); ctx.lineTo(size-m, m+inner); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(m, size-m-inner); ctx.lineTo(m, size-m); ctx.lineTo(m+inner, size-m); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(size-m-inner, size-m); ctx.lineTo(size-m, size-m); ctx.lineTo(size-m, size-m-inner); ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.07, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.fill();
  if (isOn) {
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.13, 0, Math.PI * 2);
    ctx.strokeStyle = '#34C759';
    ctx.lineWidth = size * 0.055;
    ctx.stroke();
  }
  return ctx.getImageData(0, 0, size, size);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.moveTo(x+r, y); ctx.lineTo(x+w-r, y);
  ctx.quadraticCurveTo(x+w, y, x+w, y+r); ctx.lineTo(x+w, y+h-r);
  ctx.quadraticCurveTo(x+w, y+h, x+w-r, y+h); ctx.lineTo(x+r, y+h);
  ctx.quadraticCurveTo(x, y+h, x, y+h-r); ctx.lineTo(x, y+r);
  ctx.quadraticCurveTo(x, y, x+r, y); ctx.closePath();
}

function setIcon(isOn) {
  chrome.storage.local.get('theme', ({ theme }) => {
    const isDark = theme !== 'light';
    try {
      chrome.action.setIcon({ imageData: {
        16: drawIcon(16, isOn, isDark),
        48: drawIcon(48, isOn, isDark),
        128: drawIcon(128, isOn, isDark),
      }});
    } catch(e) {}
  });
}

chrome.storage.onChanged.addListener((changes) => {
  const keys = Object.keys(changes);
  if (keys.includes('inspectorOn') || keys.includes('theme')) {
    chrome.storage.local.get(['inspectorOn', 'theme'], ({ inspectorOn }) => {
      setIcon(!!inspectorOn);
    });
  }
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['inspectorOn', 'theme'], ({ inspectorOn }) => { setIcon(!!inspectorOn); });
});

chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.get(['inspectorOn', 'theme'], ({ inspectorOn }) => { setIcon(!!inspectorOn); });
});
