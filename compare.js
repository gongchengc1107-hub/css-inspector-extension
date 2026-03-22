#!/usr/bin/env node
/**
 * CSS Inspector — Design Compare Script
 *
 * Usage:
 *   node compare.js [compare-data.json]
 *
 * Reads compare data exported by the Chrome Extension and generates
 * a Pencil .pen file with a side-by-side comparison layout.
 *
 * Prerequisites:  Node.js 18+
 * Output:         ~/Downloads/css-inspector-compare/compare-result.pen
 */

const fs   = require('fs');
const path = require('path');
const os   = require('os');

const COMPARE_DIR = path.join(os.homedir(), 'Downloads', 'css-inspector-compare');
const PEN_OUTPUT  = path.join(COMPARE_DIR, 'compare-result.pen');

async function main() {
  const dataFile = resolveDataFile();
  log(`Reading: ${dataFile}`);

  const raw  = fs.readFileSync(dataFile, 'utf-8');
  const data = JSON.parse(raw);

  validateData(data);
  log(`Page:  ${data.pageTitle}`);
  log(`Figma: ${data.figmaFileKey} / node ${data.figmaNodeId || '(root)'}`);

  const screenshotPath = saveImage(data.screenshotDataUrl, 'screenshot.png');
  const figmaPath      = saveImage(data.figmaImageDataUrl,  'figma.png');
  log('Images saved');

  const penDoc = buildPenDocument({ data, screenshotPath, figmaPath });
  fs.writeFileSync(PEN_OUTPUT, JSON.stringify(penDoc, null, 2), 'utf-8');

  log(`Pen file written: ${PEN_OUTPUT}`);
  log('Open it with Pencil app to view the comparison.');
}

function resolveDataFile() {
  if (process.argv[2]) {
    const p = path.resolve(process.argv[2]);
    if (!fs.existsSync(p)) fatal(`File not found: ${p}`);
    return p;
  }

  if (!fs.existsSync(COMPARE_DIR)) {
    fatal(`Directory not found: ${COMPARE_DIR}\nRun the Chrome Extension first.`);
  }

  const files = fs.readdirSync(COMPARE_DIR)
    .filter(f => f.startsWith('compare-') && f.endsWith('.json'))
    .map(f => ({ name: f, mtime: fs.statSync(path.join(COMPARE_DIR, f)).mtime }))
    .sort((a, b) => b.mtime - a.mtime);

  if (!files.length) fatal(`No compare data found in ${COMPARE_DIR}`);
  return path.join(COMPARE_DIR, files[0].name);
}

function validateData(data) {
  for (const key of ['screenshotDataUrl', 'figmaImageDataUrl', 'pageTitle', 'pageUrl']) {
    if (!data[key]) fatal(`Missing field: ${key}`);
  }
}

function saveImage(dataUrl, filename) {
  const outPath = path.join(COMPARE_DIR, filename);
  const base64  = dataUrl.replace(/^data:image\/\w+;base64,/, '');
  fs.writeFileSync(outPath, Buffer.from(base64, 'base64'));
  return outPath;
}

function rel(absPath) {
  return './' + path.relative(COMPARE_DIR, absPath).replace(/\\/g, '/');
}

function buildPenDocument({ data, screenshotPath, figmaPath }) {
  const title   = (data.pageTitle || 'Untitled').slice(0, 60);
  const dateStr = new Date(data.timestamp || Date.now()).toLocaleString('zh-CN');
  const pageUrl = (data.pageUrl || '').slice(0, 100);
  const figmaRel      = rel(figmaPath);
  const screenshotRel = rel(screenshotPath);

  return {
    version: '2.9',
    children: [
      {
        type: 'frame',
        id: 'report',
        name: 'CSS Inspector 对比报告',
        x: 0,
        y: 0,
        width: 1240,
        layout: 'vertical',
        gap: 24,
        padding: 32,
        fill: '#111213',
        children: [
          {
            type: 'frame', id: 'title-row', layout: 'horizontal', gap: 12, alignItems: 'center',
            children: [
              {
                type: 'frame', id: 'title-icon', width: 40, height: 40, cornerRadius: 10,
                fill: { type: 'gradient', gradientType: 'linear', colors: [{ color: '#FF2D55', position: 0 }, { color: '#FF6B35', position: 1 }] },
                children: [],
              },
              {
                type: 'frame', id: 'title-texts', layout: 'vertical', gap: 4,
                children: [
                  { type: 'text', id: 'title-main', content: title, fontSize: 22, fontWeight: '600', fill: '#FFFFFF' },
                  { type: 'text', id: 'title-sub', content: `${dateStr}  ·  CSS Inspector 设计走查`, fontSize: 12, fill: 'rgba(255,255,255,0.4)' },
                ],
              },
            ],
          },

          {
            type: 'frame', id: 'meta-card', layout: 'horizontal', padding: [8, 12],
            fill: 'rgba(255,255,255,0.04)', cornerRadius: 10,
            children: [
              { type: 'text', id: 'meta-url', content: `🔗 ${pageUrl}`, fontSize: 11, fill: 'rgba(255,255,255,0.4)', textGrowth: 'fixed-width', width: 1144 },
            ],
          },

          {
            type: 'frame', id: 'col-labels', layout: 'horizontal', gap: 16,
            children: [
              { type: 'text', id: 'label-figma',   content: 'Figma 设计稿',  fontSize: 11, fontWeight: '600', fill: 'rgba(255,255,255,0.35)', textGrowth: 'fixed-width', width: 564 },
              { type: 'text', id: 'label-screen',  content: '当前页面实现',  fontSize: 11, fontWeight: '600', fill: 'rgba(255,255,255,0.35)', textGrowth: 'fixed-width', width: 564 },
            ],
          },

          {
            type: 'frame', id: 'compare-row', layout: 'horizontal', gap: 16,
            children: [
              { type: 'frame', id: 'figma-img',  width: 564, height: 600, cornerRadius: 12, fill: { type: 'image', url: figmaRel,      mode: 'fit' }, children: [] },
              { type: 'frame', id: 'screen-img', width: 564, height: 600, cornerRadius: 12, fill: { type: 'image', url: screenshotRel, mode: 'fit' }, children: [] },
            ],
          },

          { type: 'frame', id: 'divider', height: 1, width: 1176, fill: 'rgba(255,255,255,0.08)', children: [] },

          {
            type: 'frame', id: 'diff-section', layout: 'vertical', gap: 10,
            children: [
              { type: 'text', id: 'diff-label', content: 'CSS 差异标注', fontSize: 11, fontWeight: '600', fill: 'rgba(255,255,255,0.35)' },
              { type: 'text', id: 'diff-hint',  content: '使用 CSS Inspector 悬停检查元素后，将实际测量数值填入下表与设计稿对比。', fontSize: 12, fill: 'rgba(255,255,255,0.4)', textGrowth: 'fixed-width', width: 1176 },
              buildDiffTable(),
            ],
          },
        ],
      },
    ],
  };
}

function buildDiffTable() {
  const PROPS = ['font-size', 'font-weight', 'color', 'background', 'padding', 'margin', 'border-radius', 'gap', 'width', 'height'];
  const COL_W  = 240;
  const EMPTY  = '—';
  const DIMMED = 'rgba(255,255,255,0.35)';
  const MUTED  = 'rgba(255,255,255,0.5)';

  const headerRow = {
    type: 'frame', id: 'diff-header', layout: 'horizontal', padding: [8, 12],
    fill: 'rgba(255,255,255,0.07)',
    children: ['属性', '元素', '设计稿值', '实现值', '偏差'].map((text, i) => ({
      type: 'text', id: `dh${i}`, content: text,
      fontSize: 11, fontWeight: '600', fill: MUTED,
      textGrowth: 'fixed-width', width: i === 0 ? 180 : COL_W,
    })),
  };

  const dataRows = PROPS.map((prop, ri) => ({
    type: 'frame', id: `dr${ri}`, layout: 'horizontal', padding: [8, 12],
    fill: ri % 2 === 0 ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,0.03)',
    children: [prop, EMPTY, EMPTY, EMPTY, EMPTY].map((cell, ci) => ({
      type: 'text', id: `dc${ri}_${ci}`, content: cell,
      fontSize: 11, fill: ci === 0 ? 'rgba(255,255,255,0.7)' : DIMMED,
      textGrowth: 'fixed-width', width: ci === 0 ? 180 : COL_W,
    })),
  }));

  return {
    type: 'frame', id: 'diff-table', layout: 'vertical', gap: 1,
    fill: 'rgba(255,255,255,0.04)', cornerRadius: 10, clip: true,
    children: [headerRow, ...dataRows],
  };
}

function log(msg)   { console.log(`[compare] ${msg}`); }
function fatal(msg) { console.error(`[compare] ERROR: ${msg}`); process.exit(1); }

main().catch(err => { console.error(err); process.exit(1); });
