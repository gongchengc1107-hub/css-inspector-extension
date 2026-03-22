const toggle    = document.getElementById('toggle');
const tabLight  = document.getElementById('tabLight');
const tabDark   = document.getElementById('tabDark');
const tabSystem = document.getElementById('tabSystem');
const compareBtn    = document.getElementById('compareBtn');
const compareStatus = document.getElementById('compareStatus');
const figmaUrlInput   = document.getElementById('figmaUrl');
const figmaTokenInput = document.getElementById('figmaToken');
const tokenToggle     = document.getElementById('tokenToggle');

function setUI(on) { toggle.checked = on; }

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

figmaUrlInput.addEventListener('change', () => {
  chrome.storage.local.set({ figmaUrl: figmaUrlInput.value.trim() });
});

figmaTokenInput.addEventListener('change', () => {
  chrome.storage.local.set({ figmaToken: figmaTokenInput.value.trim() });
});

tokenToggle.addEventListener('click', () => {
  const isPassword = figmaTokenInput.type === 'password';
  figmaTokenInput.type = isPassword ? 'text' : 'password';
});

compareBtn.addEventListener('click', async () => {
  const figmaUrl   = figmaUrlInput.value.trim();
  const figmaToken = figmaTokenInput.value.trim();
  compareBtn.disabled = true;
  compareStatus.textContent = '正在生成…';
  compareStatus.className = 'compare-status';
  try {
    const result = await chrome.runtime.sendMessage({ action: 'startCompare', figmaUrl, figmaToken });
    if (result && result.error) throw new Error(result.error);
    compareStatus.textContent = '报告已生成 ✓';
    compareStatus.className = 'compare-status success';
  } catch (err) {
    compareStatus.textContent = err.message || '生成失败，请重试';
    compareStatus.className = 'compare-status error';
  } finally {
    compareBtn.disabled = false;
  }
});
