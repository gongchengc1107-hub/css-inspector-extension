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

function drawIcon(size, isOn, isDark) {
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const r = size * 0.22;
  const cx = size / 2, cy = size / 2;

  // Background rounded rect
  ctx.beginPath();
  roundRect(ctx, 0, 0, size, size, r);
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#FF2D55');
  grad.addColorStop(1, '#FF6B35');
  ctx.fillStyle = grad;
  ctx.fill();

  // Top highlight gloss
  ctx.beginPath();
  roundRect(ctx, 0, 0, size, size * 0.5, r);
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fill();

  // Scan crosshair icon (white)
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = size * 0.07;
  ctx.lineCap = 'round';
  const m = size * 0.22, inner = size * 0.16;

  // Top-left corner bracket
  ctx.beginPath(); ctx.moveTo(m, m + inner); ctx.lineTo(m, m); ctx.lineTo(m + inner, m); ctx.stroke();
  // Top-right corner bracket
  ctx.beginPath(); ctx.moveTo(size - m - inner, m); ctx.lineTo(size - m, m); ctx.lineTo(size - m, m + inner); ctx.stroke();
  // Bottom-left corner bracket
  ctx.beginPath(); ctx.moveTo(m, size - m - inner); ctx.lineTo(m, size - m); ctx.lineTo(m + inner, size - m); ctx.stroke();
  // Bottom-right corner bracket
  ctx.beginPath(); ctx.moveTo(size - m - inner, size - m); ctx.lineTo(size - m, size - m); ctx.lineTo(size - m, size - m - inner); ctx.stroke();

  // Center dot
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.07, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.fill();

  // Active indicator ring (green when on)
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
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function setIcon(isOn) {
  chrome.storage.local.get('theme', ({ theme }) => {
    const isDark = theme !== 'light';
    try {
      chrome.action.setIcon({
        imageData: {
          16:  drawIcon(16,  isOn, isDark),
          48:  drawIcon(48,  isOn, isDark),
          128: drawIcon(128, isOn, isDark),
        }
      });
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
  chrome.storage.local.get(['inspectorOn', 'theme'], ({ inspectorOn }) => {
    setIcon(!!inspectorOn);
  });
});

chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.get(['inspectorOn', 'theme'], ({ inspectorOn }) => {
    setIcon(!!inspectorOn);
  });
});
