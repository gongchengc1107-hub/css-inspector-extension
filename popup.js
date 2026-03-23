const toggle          = document.getElementById('toggle');
const tabManual       = document.getElementById('tabManual');
const tabAuto         = document.getElementById('tabAuto');
const bodyManual      = document.getElementById('bodyManual');
const bodyAuto        = document.getElementById('bodyAuto');
const tabLight        = document.getElementById('tabLight');
const tabDark         = document.getElementById('tabDark');
const figmaUrlInput   = document.getElementById('figmaUrl');
const figmaTokenInput = document.getElementById('figmaToken');
const tokenToggle     = document.getElementById('tokenToggle');
const compareBtn      = document.getElementById('compareBtn');
const compareStatus   = document.getElementById('compareStatus');

tabManual.addEventListener('click', () => {
  tabManual.classList.add('active');
  tabAuto.classList.remove('active');
  bodyManual.classList.remove('hidden');
  bodyAuto.classList.add('hidden');
});

tabAuto.addEventListener('click', () => {
  tabAuto.classList.add('active');
  tabManual.classList.remove('active');
  bodyAuto.classList.remove('hidden');
  bodyManual.classList.add('hidden');
});

function systemPrefersDark() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyTheme(theme) {
  const isLight = theme === 'light' || (theme === 'system' && !systemPrefersDark());
  document.documentElement.classList.toggle('light', isLight);
  tabLight.classList.toggle('active', theme === 'light');
  tabDark.classList.toggle('active',  theme === 'dark');
}

function sendToPageTab(msg) {
  chrome.runtime.sendMessage({ action: 'relayToTab', tabMsg: msg }, () => {
    if (chrome.runtime.lastError) {}
  });
}

chrome.storage.local.get(['inspectorOn', 'theme', 'figmaUrl', 'figmaToken'], ({ inspectorOn, theme, figmaUrl, figmaToken }) => {
  toggle.checked = !!inspectorOn;
  const validTheme = (theme === 'light' || theme === 'dark') ? theme : null;
  const resolved = validTheme || (systemPrefersDark() ? 'dark' : 'light');
  applyTheme(resolved);
  if (figmaUrl)   figmaUrlInput.value   = figmaUrl;
  if (figmaToken) figmaTokenInput.value = figmaToken;
});

tabLight.addEventListener('click', () => {
  applyTheme('light');
  chrome.storage.local.set({ theme: 'light' });
  sendToPageTab({ action: 'theme', theme: 'light' });
});

tabDark.addEventListener('click', () => {
  applyTheme('dark');
  chrome.storage.local.set({ theme: 'dark' });
  sendToPageTab({ action: 'theme', theme: 'dark' });
});

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  chrome.storage.local.get('theme', ({ theme }) => {
    if (!theme) applyTheme(systemPrefersDark() ? 'dark' : 'light');
  });
});

toggle.addEventListener('change', () => {
  const on = toggle.checked;
  chrome.storage.local.set({ inspectorOn: on });
  sendToPageTab({ action: on ? 'enable' : 'disable' });
});

figmaUrlInput.addEventListener('change', () => {
  chrome.storage.local.set({ figmaUrl: figmaUrlInput.value.trim() });
});

figmaTokenInput.addEventListener('change', () => {
  chrome.storage.local.set({ figmaToken: figmaTokenInput.value.trim() });
});

tokenToggle.addEventListener('click', () => {
  figmaTokenInput.type = figmaTokenInput.type === 'password' ? 'text' : 'password';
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
