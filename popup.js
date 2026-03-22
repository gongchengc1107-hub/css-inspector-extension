const toggle     = document.getElementById('toggle');
const tabLight   = document.getElementById('tabLight');
const tabDark    = document.getElementById('tabDark');
const tabSystem  = document.getElementById('tabSystem');

const navInspector   = document.getElementById('navInspector');
const navCompare     = document.getElementById('navCompare');
const panelInspector = document.getElementById('panelInspector');
const panelCompare   = document.getElementById('panelCompare');

const figmaUrlInput  = document.getElementById('figmaUrl');
const figmaTokenInput = document.getElementById('figmaToken');
const tokenToggle    = document.getElementById('tokenToggle');
const compareBtn     = document.getElementById('compareBtn');
const compareSteps   = document.getElementById('compareSteps');
const compareStatus  = document.getElementById('compareStatus');
const step1El        = document.getElementById('step1');
const step2El        = document.getElementById('step2');
const step3El        = document.getElementById('step3');

function setUI(on) {
  toggle.checked = on;
}

function applyTheme(theme) {
  const html = document.documentElement;
  html.classList.remove('light', 'system');
  if (theme === 'light')  html.classList.add('light');
  if (theme === 'system') html.classList.add('system');
  tabLight.classList.toggle('active',  theme === 'light');
  tabDark.classList.toggle('active',   theme === 'dark');
  tabSystem.classList.toggle('active', theme === 'system');
}

chrome.storage.local.get(['inspectorOn', 'theme', 'figmaUrl', 'figmaToken'], ({ inspectorOn, theme, figmaUrl, figmaToken }) => {
  setUI(!!inspectorOn);
  applyTheme(theme || 'system');
  if (figmaUrl)   figmaUrlInput.value   = figmaUrl;
  if (figmaToken) figmaTokenInput.value = figmaToken;
});

toggle.addEventListener('change', () => {
  const newState = toggle.checked;
  chrome.storage.local.set({ inspectorOn: newState });
  setUI(newState);
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    if (!tabs[0]) return;
    chrome.tabs.sendMessage(tabs[0].id, { action: newState ? 'enable' : 'disable' }, () => {
      if (chrome.runtime.lastError) {}
    });
  });
});

function switchTheme(theme) {
  applyTheme(theme);
  chrome.storage.local.set({ theme });
  const resolved = theme === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : theme;
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    if (!tabs[0]) return;
    chrome.tabs.sendMessage(tabs[0].id, { action: 'theme', theme: resolved }, () => {
      if (chrome.runtime.lastError) {}
    });
  });
}

tabLight.addEventListener('click',  () => switchTheme('light'));
tabDark.addEventListener('click',   () => switchTheme('dark'));
tabSystem.addEventListener('click', () => switchTheme('system'));

navInspector.addEventListener('click', () => {
  navInspector.classList.add('active');
  navCompare.classList.remove('active');
  panelInspector.style.display = '';
  panelCompare.style.display   = 'none';
});

navCompare.addEventListener('click', () => {
  navCompare.classList.add('active');
  navInspector.classList.remove('active');
  panelCompare.style.display   = '';
  panelInspector.style.display = 'none';
});

tokenToggle.addEventListener('click', () => {
  const isPassword = figmaTokenInput.type === 'password';
  figmaTokenInput.type = isPassword ? 'text' : 'password';
});

figmaUrlInput.addEventListener('change', () => {
  chrome.storage.local.set({ figmaUrl: figmaUrlInput.value.trim() });
});

figmaTokenInput.addEventListener('change', () => {
  chrome.storage.local.set({ figmaToken: figmaTokenInput.value.trim() });
});

function parseFigmaUrl(url) {
  const m = url.match(/figma\.com\/(?:file|design)\/([a-zA-Z0-9]+)/);
  if (!m) return null;
  const fileKey = m[1];
  const nodeMatch = url.match(/node-id=([^&]+)/);
  const nodeId = nodeMatch ? decodeURIComponent(nodeMatch[1]) : null;
  return { fileKey, nodeId };
}

function setStep(stepEl, state) {
  stepEl.className = 'step ' + state;
}

function setStatus(msg, type = '') {
  compareStatus.className = 'compare-status' + (type ? ' ' + type : '');
  compareStatus.textContent = msg;
}

compareBtn.addEventListener('click', async () => {
  const url   = figmaUrlInput.value.trim();
  const token = figmaTokenInput.value.trim();

  if (!url || !token) {
    setStatus('请填写 Figma 链接和 Token', 'error');
    return;
  }

  const parsed = parseFigmaUrl(url);
  if (!parsed) {
    setStatus('无效的 Figma 链接格式', 'error');
    return;
  }

  compareBtn.disabled = true;
  compareSteps.style.display = 'flex';
  compareStatus.textContent  = '';

  setStep(step1El, '');
  setStep(step2El, '');
  setStep(step3El, '');

  const stepEls = [null, step1El, step2El, step3El];
  let lastStep = 0;

  function onStorageChange(changes, area) {
    if (area !== 'session') return;
    const step = changes.compareStep?.newValue;
    if (!step) return;
    for (let i = 1; i < step; i++) setStep(stepEls[i], 'done');
    setStep(stepEls[step], 'active');
    lastStep = step;
  }

  chrome.storage.onChanged.addListener(onStorageChange);

  try {
    const result = await chrome.runtime.sendMessage({
      action: 'startCompare',
      figmaUrl: url,
      figmaToken: token,
      fileKey: parsed.fileKey,
      nodeId: parsed.nodeId,
    });

    if (result?.error) throw new Error(result.error);

    for (let i = 1; i <= 3; i++) setStep(stepEls[i], 'done');
    setStatus('对比报告已生成，正在打开…', 'success');
  } catch (err) {
    setStatus(err.message || '对比失败，请重试', 'error');
  } finally {
    chrome.storage.onChanged.removeListener(onStorageChange);
    compareBtn.disabled = false;
  }
});
