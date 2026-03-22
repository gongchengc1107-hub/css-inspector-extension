chrome.commands.onCommand.addListener((command) => {
  if (command !== 'toggle-inspector') return;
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
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.action === 'startCompare') {
    handleCompare(msg).then(sendResponse).catch(err => sendResponse({ error: err.message }));
    return true;
  }
  if (msg.action === 'stepUpdate') {
    return false;
  }
});

async function handleCompare({ figmaToken, fileKey, nodeId }) {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs[0]) throw new Error('未找到当前标签页');

  await sendStepUpdate(tabs[0].id, 1);
  const screenshotDataUrl = await chrome.tabs.captureVisibleTab(tabs[0].windowId, { format: 'png' });

  const pageStyles = await collectPageStyles(tabs[0].id);

  await sendStepUpdate(tabs[0].id, 2);
  const figmaImageUrl = await fetchFigmaImage(figmaToken, fileKey, nodeId);
  const figmaImageDataUrl = await fetchImageAsDataUrl(figmaImageUrl);

  const figmaStyles = await fetchFigmaStyles(figmaToken, fileKey, nodeId);

  await sendStepUpdate(tabs[0].id, 3);
  const pageInfo = {
    url: tabs[0].url,
    title: tabs[0].title,
    width: tabs[0].width,
  };

  await notifyCompareReady({
    screenshotDataUrl,
    figmaImageDataUrl,
    pageInfo,
    fileKey,
    nodeId,
    pageStyles,
    figmaStyles,
  });

  return { ok: true };
}

async function collectPageStyles(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const PROPS = ['fontSize','fontWeight','fontFamily','color','backgroundColor',
                       'borderRadius','paddingTop','paddingRight','paddingBottom','paddingLeft',
                       'marginTop','marginRight','marginBottom','marginLeft','gap','width','height'];
        const SELECTORS = ['h1','h2','h3','p','button','a','input',
                           '[class*="card"]','[class*="btn"]','[class*="title"]','[class*="heading"]'];
        const seen = new Set();
        const rows = [];

        for (const sel of SELECTORS) {
          const el = document.querySelector(sel);
          if (!el || seen.has(el)) continue;
          seen.add(el);
          const cs   = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          if (!rect.width || !rect.height) continue;
          const tag  = el.tagName.toLowerCase();
          const cls  = [...el.classList].slice(0, 2).map(c => '.' + c).join('') || '';
          const styles = {};
          for (const p of PROPS) styles[p] = cs[p];
          rows.push({
            name: `${tag}${cls}`,
            styles,
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          });
          if (rows.length >= 12) break;
        }
        return { rows, dpr: window.devicePixelRatio || 1 };
      },
    });
    return results?.[0]?.result || { rows: [], dpr: 1 };
  } catch {
    return { rows: [], dpr: 1 };
  }
}

async function fetchFigmaStyles(token, fileKey, nodeId) {
  if (!nodeId) return null;
  try {
    const ids = nodeId.replace(/-/g, ':');
    const res = await fetch(
      `https://api.figma.com/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(ids)}&geometry=paths`,
      { headers: { 'X-Figma-Token': token } }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const nodes = data.nodes || {};
    const first = Object.values(nodes)[0];
    if (!first?.document) return null;
    const doc   = first.document;
    const style = doc.style || {};

    return {
      name: doc.name || '',
      fontSize:     style.fontSize,
      fontWeight:   style.fontWeight,
      fontFamily:   style.fontFamily,
      fills:        doc.fills,
      strokes:      doc.strokes,
      cornerRadius: doc.cornerRadius,
      paddingTop:    doc.paddingTop,
      paddingRight:  doc.paddingRight,
      paddingBottom: doc.paddingBottom,
      paddingLeft:   doc.paddingLeft,
      itemSpacing:  doc.itemSpacing,
      width:        doc.absoluteBoundingBox?.width,
      height:       doc.absoluteBoundingBox?.height,
    };
  } catch {
    return null;
  }
}

function sendStepUpdate(tabId, step) {
  chrome.storage.session.set({ compareStep: step }).catch(() => {});
  return Promise.resolve();
}

async function fetchFigmaImage(token, fileKey, nodeId) {
  let endpoint = `https://api.figma.com/v1/images/${fileKey}?format=png&scale=2`;
  if (nodeId) {
    endpoint += `&ids=${encodeURIComponent(nodeId)}`;
  }

  const res = await fetch(endpoint, {
    headers: { 'X-Figma-Token': token },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Figma API 错误 ${res.status}: ${body.slice(0, 120)}`);
  }

  const data = await res.json();

  if (data.err) throw new Error(`Figma API: ${data.err}`);

  const images = data.images || {};
  const urls   = Object.values(images);
  if (!urls.length) throw new Error('Figma API 未返回图片，请检查链接和 Token');

  return urls[0];
}

async function fetchImageAsDataUrl(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`图片下载失败: ${res.status}`);
  const arrayBuf = await res.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const b64 = btoa(binary);
  const mime = res.headers.get('content-type') || 'image/png';
  return `data:${mime};base64,${b64}`;
}

async function notifyCompareReady(payload) {
  const { screenshotDataUrl, figmaImageDataUrl, pageInfo, fileKey, nodeId, pageStyles, figmaStyles } = payload;

  const meta = { pageInfo, fileKey, nodeId, pageStyles, figmaStyles };

  try {
    await chrome.storage.session.set({ compareMeta: meta });
    console.log('[bg] session meta saved');
  } catch(e) {
    console.error('[bg] session.set failed:', e);
  }

  try {
    await storeImagesInIDB(screenshotDataUrl, figmaImageDataUrl);
    console.log('[bg] IDB images saved');
  } catch(e) {
    console.error('[bg] IDB save failed:', e);
  }

  const url = chrome.runtime.getURL('report.html');
  await chrome.tabs.create({ url, active: true });
}

function storeImagesInIDB(screenshotDataUrl, figmaImageDataUrl) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('css-inspector', 1);
    req.onupgradeneeded = e => {
      e.target.result.createObjectStore('images');
    };
    req.onsuccess = e => {
      const db = e.target.result;
      const tx = db.transaction('images', 'readwrite');
      const store = tx.objectStore('images');
      store.put(screenshotDataUrl, 'screenshot');
      store.put(figmaImageDataUrl, 'figma');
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
