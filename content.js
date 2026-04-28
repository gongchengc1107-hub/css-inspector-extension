/* ============================================================
   CSS Inspector — Chrome Extension Content Script
   Injected into every page. Activated via popup toggle or
   keyboard shortcut Alt+I.
   ============================================================ */

(function () {
  // Prevent double-injection
  if (window.__cssInspectorLoaded) return;
  window.__cssInspectorLoaded = true;

  /* ─── Create DOM elements ─── */
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = '__insp-svg';
  Object.assign(svg.style, {
    position: 'fixed', inset: '0', width: '100vw', height: '100vh',
    pointerEvents: 'none', zIndex: '2147483640', display: 'none', overflow: 'visible'
  });
  document.documentElement.appendChild(svg);

  const hlBox = document.createElement('div');
  hlBox.id = '__insp-hl';
  Object.assign(hlBox.style, {
    position: 'fixed', pointerEvents: 'none',
    zIndex: '2147483641', boxSizing: 'border-box', display: 'none'
  });
  document.documentElement.appendChild(hlBox);

  const tip = document.createElement('div');
  tip.id = '__insp-tip';
  document.documentElement.appendChild(tip);

  /* ─── Styles ─── */
  const styleEl = document.createElement('style');
  styleEl.id = '__insp-styles';
  styleEl.textContent = `
    /* Highlight box */
    #__insp-hl {
      border: 2px solid #ff4d4d;
      background: rgba(255,77,77,.07);
      border-radius: 3px;
    }
    #__insp-hl::after {
      content: attr(data-label);
      position: absolute; top: -22px; left: 0;
      background: #ff4d4d; color: #fff;
      font: 600 10px/1 'IBM Plex Mono', monospace;
      padding: 3px 7px; border-radius: 4px 4px 4px 0;
      white-space: nowrap; pointer-events: none;
    }

    /* Tooltip */
    #__insp-tip {
      all: initial;
      position: fixed; z-index: 2147483646; pointer-events: none;
      opacity: 0; transition: opacity .15s;
      font-family: 'IBM Plex Mono','Fira Code',monospace;
      font-size: 11px; line-height: 1.65;
      max-width: 300px; min-width: 220px;
    }
    #__insp-tip.__insp-show { opacity: 1; }
    #__insp-tip .ti {
      background: #0a1020; border: 1px solid #1e3050;
      border-radius: 10px; padding: 12px 14px;
      box-shadow: 0 12px 40px rgba(0,0,0,.75), 0 0 0 1px rgba(255,255,255,.04);
      backdrop-filter: blur(24px);
      color: #e2e8f0;
    }
    .ti-head { display: flex; align-items: center; gap: 6px; padding-bottom: 8px; margin-bottom: 8px; border-bottom: 1px solid #1a2d45; }
    .ti-tag  { color: #ff6b6b; font-weight: 700; font-size: 11px; }
    .ti-cls  { color: #7ec8e3; font-size: 10px; opacity: .8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 160px; }
    .ti-size { margin-left: auto; color: #a0aec0; font-size: 10px; white-space: nowrap; }
    .ti-sec  { margin-bottom: 5px; }
    .ti-lbl  { color: #3d5575; font-size: 9px; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 2px; }
    .ti-row  { display: flex; gap: 6px; align-items: baseline; padding: 1px 0; }
    .ti-k    { color: #5a7090; min-width: 88px; flex-shrink: 0; font-family: 'IBM Plex Mono', monospace; }
    .ti-v    { color: #e2e8f0; font-weight: 500; }
    .ti-num  { color: #79c0ff; }
    .ti-str  { color: #a5d6ff; }
    .ti-col  { color: #ffa657; display: flex; align-items: center; gap: 5px; }
    .ti-sw   { width: 10px; height: 10px; border-radius: 2px; border: 1px solid rgba(255,255,255,.15); flex-shrink: 0; display: inline-block; }
    .ti-hr   { height: 1px; background: #1a2d45; margin: 6px 0; }

    /* Ruler labels */
    .__insp-ruler {
      position: fixed; pointer-events: none; z-index: 2147483645;
      background: #ff4d4d; color: #fff;
      font: 700 10px/1 'IBM Plex Mono', monospace;
      padding: 2px 5px; border-radius: 3px;
      transform: translate(-50%, -50%);
      white-space: nowrap;
    }

    /* Crosshair cursor on page when active */
    html.__insp-active * { cursor: crosshair !important; }

    /* Light theme */
    html.__insp-light #__insp-tip .ti {
      background: #ffffff; border-color: #d0d8e8;
      box-shadow: 0 8px 32px rgba(0,0,0,.12), 0 0 0 1px rgba(0,0,0,.06);
      color: #1a2332;
    }
    html.__insp-light .ti-head { border-bottom-color: #e0e8f0; }
    html.__insp-light .ti-tag  { color: #e03030; }
    html.__insp-light .ti-cls  { color: #0077aa; }
    html.__insp-light .ti-size { color: #556677; }

    html.__insp-light .ti-lbl  { color: #8a9ab0; }
    html.__insp-light .ti-k    { color: #6677aa; }
    html.__insp-light .ti-v    { color: #1a2332; }
    html.__insp-light .ti-num  { color: #0055cc; }
    html.__insp-light .ti-str  { color: #0077aa; }
    html.__insp-light .ti-col  { color: #cc6600; }
    html.__insp-light .ti-sw   { border-color: rgba(0,0,0,.2); }
    html.__insp-light .ti-hr   { background: #e0e8f0; }
    html.__insp-light #__insp-hl {
      border-color: #0066cc;
      background: rgba(0,102,204,.07);
    }
    html.__insp-light #__insp-hl::after {
      background: #0066cc;
    }
    html.__insp-light .__insp-ruler {
      background: #0066cc;
    }
  `;
  document.documentElement.appendChild(styleEl);

  /* ─── Helpers ─── */
  const SKIP_IDS = new Set(['__insp-svg', '__insp-hl', '__insp-tip', '__insp-styles']);

  function rnd(n) { return Math.round(parseFloat(n)) || 0; }

  function toHex(str) {
    const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (!m) return str;
    const hex = '#' + [m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, '0')).join('').toUpperCase();
    const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
    return a < 1 ? `rgba(${m[1]},${m[2]},${m[3]},${+a.toFixed(2)})` : hex;
  }

  function row(k, v, cls = 'ti-str') {
    if (!v || v === 'none' || v === 'normal') return '';
    return `<div class="ti-row"><span class="ti-k">${k}</span><span class="ti-v ${cls}">${v}</span></div>`;
  }
  function numRow(k, n, unit = 'px') {
    const v = Math.round(n);
    if (isNaN(v)) return '';
    return `<div class="ti-row"><span class="ti-k">${k}</span><span class="ti-v ti-num">${v}${unit}</span></div>`;
  }
  function colorRow(k, val) {
    if (!val || val === 'rgba(0, 0, 0, 0)') return '';
    return `<div class="ti-row"><span class="ti-k">${k}</span><span class="ti-v ti-col"><span class="ti-sw" style="background:${val}"></span>${toHex(val)}</span></div>`;
  }

  /* ─── Tooltip builder ─── */
  function buildTip(el) {
    const cs = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    const cls = [...el.classList].filter(c => !c.startsWith('__insp')).map(c => '.' + c).join('').slice(0, 32) || '';
    const W = rnd(rect.width), H = rnd(rect.height);

    const ff = cs.fontFamily.split(',')[0].replace(/['"]/g, '').trim();
    const fs = rnd(cs.fontSize);
    const fw = cs.fontWeight;
    const lh = cs.lineHeight === 'normal' ? null : rnd(cs.lineHeight) + 'px';
    const ls = cs.letterSpacing !== '0px' ? cs.letterSpacing : null;
    const col = cs.color;
    const ta = cs.textAlign;

    const pt = rnd(cs.paddingTop), pr2 = rnd(cs.paddingRight), pb = rnd(cs.paddingBottom), pl = rnd(cs.paddingLeft);
    const mt = rnd(cs.marginTop), mr2 = rnd(cs.marginRight), mb = rnd(cs.marginBottom), ml = rnd(cs.marginLeft);
    const bg = cs.backgroundColor;
    const br = cs.borderRadius !== '0px' ? cs.borderRadius : null;
    const bw = parseFloat(cs.borderWidth);
    const bc = cs.borderColor;

    const cssLines = [];

    let h = `<div class="ti">`;
    h += `<div class="ti-head"><span class="ti-tag">&lt;${tag}&gt;</span><span class="ti-cls">${cls}</span><span class="ti-size">${W} × ${H}</span></div>`;

    // Typography
    const isText = !el.children.length || ['span','p','a','button','label','h1','h2','h3','h4','h5','h6'].includes(tag);
    if (isText && fs > 0) {
      h += `<div class="ti-sec"><div class="ti-lbl">Typography</div>`;
      h += numRow('font-size', fs);
      h += row('font-family', ff);
      if (fw && fw !== '400') h += row('font-weight', fw);
      if (lh) h += row('line-height', lh);
      if (ls) h += row('letter-spacing', ls);
      h += colorRow('color', col);
      if (ta && ta !== 'start' && ta !== 'left') h += row('text-align', ta);
      h += `</div><div class="ti-hr"></div>`;
      if (fs) cssLines.push(`font-size: ${fs}px;`);
      if (ff) cssLines.push(`font-family: ${ff};`);
      if (fw && fw !== '400') cssLines.push(`font-weight: ${fw};`);
      if (lh) cssLines.push(`line-height: ${lh};`);
      if (ls) cssLines.push(`letter-spacing: ${ls};`);
      if (col && col !== 'rgba(0, 0, 0, 0)') cssLines.push(`color: ${toHex(col)};`);
      if (ta && ta !== 'start' && ta !== 'left') cssLines.push(`text-align: ${ta};`);
    }

    // Appearance
    const hasBg = bg && bg !== 'rgba(0, 0, 0, 0)';
    const hasBorder = bw > 0 && bc && bc !== 'rgba(0, 0, 0, 0)';
    if (hasBg || hasBorder || br) {
      h += `<div class="ti-sec"><div class="ti-lbl">Appearance</div>`;
      h += colorRow('background', bg);
      if (hasBorder) { h += colorRow('border-color', bc); h += row('border-width', cs.borderWidth); }
      if (br) h += row('border-radius', br);
      h += `</div><div class="ti-hr"></div>`;
      if (hasBg) cssLines.push(`background: ${toHex(bg)};`);
      if (hasBorder) { cssLines.push(`border-color: ${toHex(bc)};`); cssLines.push(`border-width: ${cs.borderWidth};`); }
      if (br) cssLines.push(`border-radius: ${br};`);
    }

    // Spacing
    const hasPad = pt||pr2||pb||pl, hasMar = mt||mr2||mb||ml;
    if (hasPad || hasMar) {
      h += `<div class="ti-sec"><div class="ti-lbl">Spacing</div>`;
      if (hasPad) {
        const v = pt===pr2&&pr2===pb&&pb===pl ? `${pt}px` : `${pt}px ${pr2}px ${pb}px ${pl}px`;
        h += `<div class="ti-row"><span class="ti-k">padding</span><span class="ti-v ti-num">${v}</span></div>`;
        cssLines.push(`padding: ${v};`);
      }
      if (hasMar) {
        const v = mt===mr2&&mr2===mb&&mb===ml ? `${mt}px` : `${mt}px ${mr2}px ${mb}px ${ml}px`;
        h += `<div class="ti-row"><span class="ti-k">margin</span><span class="ti-v ti-num">${v}</span></div>`;
        cssLines.push(`margin: ${v};`);
      }
      h += `</div>`;
    }

    // Distance to nearest neighbour — axis-overlap filtered for masonry/any layout
    function nearestDist(dir) {
      const p = el.parentElement;
      if (!p) return null;
      const sibs = Array.from(p.children).filter(c => c !== el && !SKIP_IDS.has(c.id) && !c.id.startsWith('__insp'));
      let best = null, bestDist = Infinity;
      for (const s of sibs) {
        const sr = s.getBoundingClientRect();
        if (!sr.width && !sr.height) continue;
        let dist;
        if (dir === 'top' || dir === 'bottom') {
          // require horizontal overlap to be a meaningful vertical neighbour
          const overlapH = Math.min(rect.right, sr.right) - Math.max(rect.left, sr.left);
          if (overlapH <= 0) continue;
          dist = dir === 'top' ? rect.top - sr.bottom : sr.top - rect.bottom;
        } else {
          // require vertical overlap to be a meaningful horizontal neighbour
          const overlapV = Math.min(rect.bottom, sr.bottom) - Math.max(rect.top, sr.top);
          if (overlapV <= 0) continue;
          dist = dir === 'left' ? rect.left - sr.right : sr.left - rect.right;
        }
        if (dist > 0 && dist < bestDist) { bestDist = dist; best = Math.round(dist); }
      }
      if (best !== null) return best;
      const pR = p.getBoundingClientRect();
      if (!pR) return null;
      if (dir === 'top')    return Math.round(rect.top - pR.top);
      if (dir === 'bottom') return Math.round(pR.bottom - rect.bottom);
      if (dir === 'left')   return Math.round(rect.left - pR.left);
      return Math.round(pR.right - rect.right);
    }

    const dT = nearestDist('top'), dB = nearestDist('bottom'), dL = nearestDist('left'), dR = nearestDist('right');
    if (dT||dB||dL||dR) {
      if (hasPad||hasMar) h += `<div class="ti-hr"></div>`;
      h += `<div class="ti-sec"><div class="ti-lbl">间距</div>`;
      h += `<div style="display:grid;grid-template-columns:1fr 1fr;gap:1px 10px">`;
      if (dT != null) h += `<div class="ti-row"><span class="ti-k">↑ top</span><span class="ti-v ti-num">${dT}px</span></div>`;
      if (dR != null) h += `<div class="ti-row"><span class="ti-k">→ right</span><span class="ti-v ti-num">${dR}px</span></div>`;
      if (dB != null) h += `<div class="ti-row"><span class="ti-k">↓ bottom</span><span class="ti-v ti-num">${dB}px</span></div>`;
      if (dL != null) h += `<div class="ti-row"><span class="ti-k">← left</span><span class="ti-v ti-num">${dL}px</span></div>`;
      h += `</div></div>`;
    }

    // Layout
    const disp = cs.display;
    if (disp && !['block','inline','inline-block'].includes(disp)) {
      h += `<div class="ti-hr"></div><div class="ti-sec"><div class="ti-lbl">Layout</div>`;
      h += row('display', disp);
      cssLines.push(`display: ${disp};`);
      if (disp === 'flex') {
        if (cs.flexDirection !== 'row') { h += row('flex-direction', cs.flexDirection); cssLines.push(`flex-direction: ${cs.flexDirection};`); }
        if (cs.gap !== 'normal' && cs.gap !== '0px') { h += row('gap', cs.gap); cssLines.push(`gap: ${cs.gap};`); }
        if (cs.alignItems && cs.alignItems !== 'normal') { h += row('align-items', cs.alignItems); cssLines.push(`align-items: ${cs.alignItems};`); }
        if (cs.justifyContent && cs.justifyContent !== 'normal') { h += row('justify-content', cs.justifyContent); cssLines.push(`justify-content: ${cs.justifyContent};`); }
        if (cs.flexWrap && cs.flexWrap !== 'nowrap') { h += row('flex-wrap', cs.flexWrap); cssLines.push(`flex-wrap: ${cs.flexWrap};`); }
      }
      if (disp === 'grid' || disp === 'inline-grid') {
        if (cs.gap !== 'normal' && cs.gap !== '0px') { h += row('gap', cs.gap); cssLines.push(`gap: ${cs.gap};`); }
        if (cs.columnGap && cs.columnGap !== 'normal' && cs.columnGap !== '0px') { h += row('column-gap', cs.columnGap); cssLines.push(`column-gap: ${cs.columnGap};`); }
        if (cs.rowGap && cs.rowGap !== 'normal' && cs.rowGap !== '0px') { h += row('row-gap', cs.rowGap); cssLines.push(`row-gap: ${cs.rowGap};`); }
        if (cs.alignItems && cs.alignItems !== 'normal') { h += row('align-items', cs.alignItems); cssLines.push(`align-items: ${cs.alignItems};`); }
        if (cs.justifyContent && cs.justifyContent !== 'normal') { h += row('justify-content', cs.justifyContent); cssLines.push(`justify-content: ${cs.justifyContent};`); }
        if (cs.justifyItems && cs.justifyItems !== 'normal' && cs.justifyItems !== 'legacy') { h += row('justify-items', cs.justifyItems); cssLines.push(`justify-items: ${cs.justifyItems};`); }
      }
      if (cs.gridColumn && cs.gridColumn !== 'auto') { h += row('grid-column', cs.gridColumn); cssLines.push(`grid-column: ${cs.gridColumn};`); }
      if (cs.gridRow && cs.gridRow !== 'auto') { h += row('grid-row', cs.gridRow); cssLines.push(`grid-row: ${cs.gridRow};`); }
      if (cs.gridArea && cs.gridArea !== 'auto / auto / auto / auto') { h += row('grid-area', cs.gridArea); cssLines.push(`grid-area: ${cs.gridArea};`); }
      h += `</div>`;
    }

    // Gap to nearest siblings (from parent flex/grid)
    const parentEl2 = el.parentElement;
    if (parentEl2) {
      const pcs2 = window.getComputedStyle(parentEl2);
      const pDisp2 = pcs2.display;
      if (pDisp2 === 'flex' || pDisp2 === 'inline-flex' || pDisp2 === 'grid' || pDisp2 === 'inline-grid') {
        const siblings2 = Array.from(parentEl2.children)
          .filter(c => c !== el && !c.id.startsWith('__insp') && !c.classList.contains('__insp-ruler'));
        let gapH = null, gapV = null;
        for (const s of siblings2) {
          const sr = s.getBoundingClientRect();
          if (!sr.width && !sr.height) continue;
          const dRight  = Math.round(sr.left  - rect.right);
          const dLeft   = Math.round(rect.left - sr.right);
          const dBottom = Math.round(sr.top    - rect.bottom);
          const dTop    = Math.round(rect.top  - sr.bottom);
          if (dRight  > 0 && (gapH === null || dRight  < gapH)) gapH = dRight;
          if (dLeft   > 0 && (gapH === null || dLeft   < gapH)) gapH = dLeft;
          if (dBottom > 0 && (gapV === null || dBottom < gapV)) gapV = dBottom;
          if (dTop    > 0 && (gapV === null || dTop    < gapV)) gapV = dTop;
        }
        if (gapH !== null || gapV !== null) {
          h += `<div class="ti-hr"></div><div class="ti-sec"><div class="ti-lbl">Gap</div>`;
          if (gapH !== null) h += `<div class="ti-row"><span class="ti-k">column-gap</span><span class="ti-v ti-num">${gapH}px</span></div>`;
          if (gapV !== null) h += `<div class="ti-row"><span class="ti-k">row-gap</span><span class="ti-v ti-num">${gapV}px</span></div>`;
          h += `</div>`;
        }
      }
    }

    h += `</div>`;
    return h;
  }

  /* ─── Guide lines ─── */
  let rulerEls = [];

  function clearGuides() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    rulerEls.forEach(e => e.remove());
    rulerEls = [];
  }

  function line(x1, y1, x2, y2, color, dash) {
    const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    l.setAttribute('x1', x1); l.setAttribute('y1', y1);
    l.setAttribute('x2', x2); l.setAttribute('y2', y2);
    l.setAttribute('stroke', color); l.setAttribute('stroke-width', '1');
    if (dash) l.setAttribute('stroke-dasharray', '4 3');
    svg.appendChild(l);
  }

  function label(text, x, y, bg = '#ff4d4d') {
    const d = document.createElement('div');
    d.className = '__insp-ruler';
    d.textContent = text;
    d.style.cssText = `left:${x}px;top:${y}px;background:${bg}`;
    document.documentElement.appendChild(d);
    rulerEls.push(d);
  }

  function drawGuides(el) {
    clearGuides();
    const cs = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const { left: ex1, right: ex2, top: ey1, bottom: ey2 } = rect;
    const midX = (ex1 + ex2) / 2, midY = (ey1 + ey2) / 2;

    const BLUE = 'rgba(0,180,255,.9)', BLUE_D = '#0074cc';
    const parent = el.parentElement;
    const pRect = parent ? parent.getBoundingClientRect() : null;

    function getSiblings() {
      const p = el.parentElement;
      if (!p) return [];
      return Array.from(p.children).filter(c => c !== el && !c.id.startsWith('__insp') && !c.classList.contains('__insp-ruler'));
    }

    function closestSib(dir) {
      let best = null, bestDist = Infinity;
      for (const s of getSiblings()) {
        const sr = s.getBoundingClientRect();
        if (!sr.width && !sr.height) continue;
        let edge, dist;
        if (dir === 'top' || dir === 'bottom') {
          const overlapH = Math.min(ex2, sr.right) - Math.max(ex1, sr.left);
          if (overlapH <= 0) continue;
          if (dir === 'top') { edge = sr.bottom; dist = ey1 - edge; }
          else               { edge = sr.top;    dist = edge - ey2; }
        } else {
          const overlapV = Math.min(ey2, sr.bottom) - Math.max(ey1, sr.top);
          if (overlapV <= 0) continue;
          if (dir === 'left') { edge = sr.right; dist = ex1 - edge; }
          else                { edge = sr.left;  dist = edge - ex2; }
        }
        if (dist > 0 && dist < bestDist) { bestDist = dist; best = { rect: sr, edge, dist: Math.round(dist) }; }
      }
      return best;
    }

    const nTop = closestSib('top'), nBottom = closestSib('bottom');
    const nLeft = closestSib('left'), nRight = closestSib('right');

    // Gap overlay (purple) — drawn first so it sits below all lines/rulers
    const PURP     = 'rgba(160,100,255,.28)';
    const PURP_STR = 'rgba(160,100,255,.8)';
    const PURP_D   = '#8855ee';

    function gapRect(x1, y1, x2, y2, sizeLabel) {
      const w = x2 - x1, h = y2 - y1;
      if (w < 1 || h < 1) return;
      const gr = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      gr.setAttribute('x', x1); gr.setAttribute('y', y1);
      gr.setAttribute('width', w); gr.setAttribute('height', h);
      gr.setAttribute('fill', PURP);
      gr.setAttribute('stroke', PURP_STR);
      gr.setAttribute('stroke-width', '1');
      svg.appendChild(gr);
      label(sizeLabel, (x1 + x2) / 2, (y1 + y2) / 2, PURP_D);
    }

    if (nTop) {
      const sr = nTop.rect;
      const overlapL = Math.max(ex1, sr.left), overlapR = Math.min(ex2, sr.right);
      gapRect(overlapL, sr.bottom, overlapR, ey1, Math.round(ey1 - sr.bottom) + 'px');
    }
    if (nBottom) {
      const sr = nBottom.rect;
      const overlapL = Math.max(ex1, sr.left), overlapR = Math.min(ex2, sr.right);
      gapRect(overlapL, ey2, overlapR, sr.top, Math.round(sr.top - ey2) + 'px');
    }
    if (nLeft) {
      const sr = nLeft.rect;
      const overlapT = Math.max(ey1, sr.top), overlapB = Math.min(ey2, sr.bottom);
      gapRect(sr.right, overlapT, ex1, overlapB, Math.round(ex1 - sr.right) + 'px');
    }
    if (nRight) {
      const sr = nRight.rect;
      const overlapT = Math.max(ey1, sr.top), overlapB = Math.min(ey2, sr.bottom);
      gapRect(ex2, overlapT, sr.left, overlapB, Math.round(sr.left - ex2) + 'px');
    }

    // Crosshair
    line(ex1, 0, ex1, vh, 'rgba(255,77,77,.3)', true);
    line(ex2, 0, ex2, vh, 'rgba(255,77,77,.3)', true);
    line(0, ey1, vw, ey1, 'rgba(255,77,77,.3)', true);
    line(0, ey2, vw, ey2, 'rgba(255,77,77,.3)', true);

    // W / H rulers
    if (rect.width > 20) {
      line(ex1, midY, ex2, midY, '#ff4d4d');
      line(ex1, midY-5, ex1, midY+5, '#ff4d4d');
      line(ex2, midY-5, ex2, midY+5, '#ff4d4d');
      label(Math.round(rect.width) + 'px', midX, midY);
    }
    if (rect.height > 20) {
      line(midX, ey1, midX, ey2, '#ff4d4d');
      line(midX-5, ey1, midX+5, ey1, '#ff4d4d');
      line(midX-5, ey2, midX+5, ey2, '#ff4d4d');
      label(Math.round(rect.height) + 'px', midX + 6, midY);
    }

    // Padding guides (orange)
    const [pt, pr2, pb, pl] = ['paddingTop','paddingRight','paddingBottom','paddingLeft'].map(p => parseFloat(cs[p]));
    const OG = 'rgba(255,160,0,.7)', OGD = '#d07000';
    if (pt > 0) { line(ex1, ey1+pt, ex2, ey1+pt, OG, true); label(Math.round(pt)+'px', midX, ey1+pt/2, OGD); }
    if (pb > 0) { line(ex1, ey2-pb, ex2, ey2-pb, OG, true); label(Math.round(pb)+'px', midX, ey2-pb/2, OGD); }
    if (pl > 0) { line(ex1+pl, ey1, ex1+pl, ey2, OG, true); label(Math.round(pl)+'px', ex1+pl/2, midY, OGD); }
    if (pr2 > 0) { line(ex2-pr2, ey1, ex2-pr2, ey2, OG, true); label(Math.round(pr2)+'px', ex2-pr2/2, midY, OGD); }

    // Nearest-neighbour spacing (blue)
    if (pRect) {
      const pOutline = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      pOutline.setAttribute('x', pRect.left); pOutline.setAttribute('y', pRect.top);
      pOutline.setAttribute('width', pRect.width); pOutline.setAttribute('height', pRect.height);
      pOutline.setAttribute('fill', 'none');
      pOutline.setAttribute('stroke', 'rgba(0,180,255,.18)');
      pOutline.setAttribute('stroke-width', '1');
      pOutline.setAttribute('stroke-dasharray', '5 4');
      svg.appendChild(pOutline);
    }

    function drawRuler(dir, a, b, sibRect) {
      const d = Math.round(Math.abs(b - a));
      if (d <= 0) return;
      if (dir === 'top' || dir === 'bottom') {
        const y1 = Math.min(a, b), y2 = Math.max(a, b);
        let rulerX;
        if (sibRect) {
          const overlapL = Math.max(ex1, sibRect.left);
          const overlapR = Math.min(ex2, sibRect.right);
          rulerX = overlapR > overlapL ? (overlapL + overlapR) / 2 : midX;
        } else {
          rulerX = midX;
        }
        line(rulerX, y1, rulerX, y2, BLUE);
        line(rulerX - 6, y1, rulerX + 6, y1, BLUE);
        line(rulerX - 6, y2, rulerX + 6, y2, BLUE);
        label(d + 'px', rulerX, (y1 + y2) / 2, BLUE_D);
      } else {
        const x1 = Math.min(a, b), x2 = Math.max(a, b);
        let rulerY;
        if (sibRect) {
          const overlapT = Math.max(ey1, sibRect.top);
          const overlapB = Math.min(ey2, sibRect.bottom);
          rulerY = overlapB > overlapT ? (overlapT + overlapB) / 2 : midY;
        } else {
          rulerY = midY;
        }
        line(x1, rulerY, x2, rulerY, BLUE);
        line(x1, rulerY - 6, x1, rulerY + 6, BLUE);
        line(x2, rulerY - 6, x2, rulerY + 6, BLUE);
        label(d + 'px', (x1 + x2) / 2, rulerY - 14, BLUE_D);
      }
    }

    function sibHL(sr) {
      const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      r.setAttribute('x', sr.left); r.setAttribute('y', sr.top);
      r.setAttribute('width', sr.width); r.setAttribute('height', sr.height);
      r.setAttribute('fill', 'rgba(0,180,255,.06)');
      r.setAttribute('stroke', 'rgba(0,180,255,.5)');
      r.setAttribute('stroke-width', '1'); r.setAttribute('stroke-dasharray', '3 3');
      svg.appendChild(r);
    }

    if (nTop)    { sibHL(nTop.rect);    drawRuler('top',    nTop.rect.bottom, ey1, nTop.rect); }
    else if (pRect) drawRuler('top',    pRect.top, ey1, null);

    if (nBottom) { sibHL(nBottom.rect); drawRuler('bottom', ey2, nBottom.rect.top, nBottom.rect); }
    else if (pRect) drawRuler('bottom', ey2, pRect.bottom, null);

    if (nLeft)   { drawRuler('left',  nLeft.rect.right, ex1, nLeft.rect); }
    else if (pRect) drawRuler('left',  pRect.left, ex1, null);

    if (nRight)  { drawRuler('right', ex2, nRight.rect.left, nRight.rect); }
    else if (pRect) drawRuler('right', ex2, pRect.right, null);
  }

  /* ─── Tooltip position ─── */
  function posTip(e) {
    const vw = window.innerWidth, vh = window.innerHeight;
    const tw = tip.offsetWidth || 260, th = tip.offsetHeight || 200, pad = 16;
    let x = e.clientX + 20, y = e.clientY + 20;
    if (x + tw > vw - pad) x = e.clientX - tw - 14;
    if (y + th > vh - pad) y = e.clientY - th - 14;
    tip.style.left = Math.max(pad, x) + 'px';
    tip.style.top  = Math.max(pad, y) + 'px';
  }

  /* ─── State ─── */
  let on = false, cur = null, hideT = null;

  function enable() {
    on = true;
    document.documentElement.classList.add('__insp-active');
    svg.style.display = 'block';
    chrome.storage.local.set({ inspectorOn: true });
  }

  function disable() {
    on = false;
    document.documentElement.classList.remove('__insp-active');
    svg.style.display = 'none';
    hlBox.style.display = 'none';
    tip.classList.remove('__insp-show');
    clearGuides();
    cur = null;
    chrome.storage.local.set({ inspectorOn: false });
  }

  chrome.storage.local.get(['inspectorOn', 'theme'], ({ inspectorOn, theme }) => {
    if (inspectorOn) enable();
    const resolved = theme === 'system'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : (theme || 'dark');
    document.documentElement.classList.toggle('__insp-light', resolved === 'light');
  });

  chrome.runtime.onMessage.addListener(msg => {
    if (msg.action === 'enable')  enable();
    if (msg.action === 'disable') disable();
    if (msg.action === 'toggle')  on ? disable() : enable();
    if (msg.action === 'theme') {
      document.documentElement.classList.toggle('__insp-light', msg.theme === 'light');
    }
  });

  /* ─── Mousemove ─── */
  document.addEventListener('mousemove', e => {
    if (!on) return;
    const el = e.target;
    if (!el || el.id.startsWith('__insp') ||
        el.classList.contains('__insp-ruler')) return;

    clearTimeout(hideT);
    const rect = el.getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    const cls = [...el.classList].filter(c => !c.startsWith('__insp')).slice(0, 2).map(c => '.' + c).join('') || '';

    Object.assign(hlBox.style, {
      display: 'block',
      left: rect.left + 'px', top: rect.top + 'px',
      width: rect.width + 'px', height: rect.height + 'px',
    });
    hlBox.setAttribute('data-label', `${tag}${cls}  ${Math.round(rect.width)}×${Math.round(rect.height)}`);

    if (el !== cur) {
      cur = el;
      tip.innerHTML = buildTip(el);
      drawGuides(el);
    }

    posTip(e);
    tip.classList.add('__insp-show');
  });

  document.addEventListener('mouseleave', () => {
    if (!on) return;
    hideT = setTimeout(() => {
      tip.classList.remove('__insp-show');
      hlBox.style.display = 'none';
      clearGuides();
    }, 300);
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && on) disable();
  });

})();
