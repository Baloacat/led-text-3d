import './style.css';
import { BUNDLED_FONTS, loadBundledFont, loadCustomFontFromFile } from './geometry/fontLoader.js';
import { SAMPLE_SVGS } from './geometry/svgLoader.js';
import { DEFAULT_PARAMS, generateLedTextAssembly } from './geometry/ledTextEngine.js';
import { SceneManager } from './viewport/sceneManager.js';
import {
  exportChannelStl,
  exportAllLettersStl,
  exportIndividualLettersZip,
} from './export/stlExporter.js';

const state = {
  params: { ...DEFAULT_PARAMS },
  fonts: new Map(),
  activeFont: null,
  assembly: null,
};

const viewportEl = document.getElementById('viewport-canvas');
const sceneManager = new SceneManager(viewportEl);

const selectFont = document.getElementById('select-font');
const inputText = document.getElementById('input-text');
const inputFontFile = document.getElementById('input-font-file');
const inputSvgFile = document.getElementById('input-svg-file');
const svgFileNameEl = document.getElementById('svg-file-name');

// Populate font dropdown
BUNDLED_FONTS.forEach((f) => {
  const opt = document.createElement('option');
  opt.value = f.id;
  opt.textContent = f.name;
  selectFont.appendChild(opt);
});

async function rebuildGeometry() {
  if (state.params.sourceType === 'text' && !state.activeFont) return;

  const assembly = generateLedTextAssembly(state.activeFont, state.params, sceneManager.materials);
  state.assembly = assembly;
  sceneManager.setAssembly(assembly, state.params);

  // Update live specs HUD
  const { dims } = assembly;
  document.getElementById('spec-length').textContent = `${dims.totalChannelLength.toFixed(1)} mm`;
  document.getElementById('spec-width').textContent = `${dims.channelOuterWidth.toFixed(1)} mm`;
  document.getElementById('spec-inner').textContent = `${dims.innerLedWidth.toFixed(1)} mm`;
  document.getElementById('spec-fit').textContent = `${dims.tenonWidth.toFixed(1)} / ${dims.slotWidth.toFixed(1)} mm`;

  const bedBadge = document.getElementById('spec-bed');
  if (dims.totalChannelLength <= 220) {
    bedBadge.textContent = 'Apto (≤220mm)';
    bedBadge.className = 'spec-badge ok';
  } else if (dims.totalChannelLength <= 256) {
    bedBadge.textContent = 'Cama 256mm';
    bedBadge.className = 'spec-badge warn';
  } else {
    bedBadge.textContent = 'Diagonal / Dividir';
    bedBadge.className = 'spec-badge warn';
  }
}

function bindRange(id, valId, paramKey, unit = 'mm', decimals = 1, onChange = null) {
  const input = document.getElementById(id);
  const valEl = valId ? document.getElementById(valId) : null;

  const updateLabel = (v) => {
    if (valEl) valEl.textContent = `${Number(v).toFixed(decimals)} ${unit}`;
  };

  input.value = state.params[paramKey];
  updateLabel(state.params[paramKey]);

  input.addEventListener('input', () => {
    const num = parseFloat(input.value);
    state.params[paramKey] = num;
    updateLabel(num);
    if (onChange) {
      onChange(num);
    } else {
      rebuildGeometry();
    }
  });
}

function bindSegmented(containerId, paramKey, onChange) {
  const container = document.getElementById(containerId);
  const buttons = container.querySelectorAll('.seg-btn');

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      buttons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const raw = btn.dataset.value;
      const val = paramKey === 'numStrips' ? parseInt(raw, 10) : raw;
      state.params[paramKey] = val;
      if (onChange) onChange(val);
      rebuildGeometry();
    });
  });
}

function syncUiFromParams() {
  inputText.value = state.params.text;
  const mappings = [
    ['range-letter-height', 'val-letter-height', 'letterHeight', 'mm', 0],
    ['range-letter-depth', 'val-letter-depth', 'letterDepth', 'mm', 1],
    ['range-letter-spacing', 'val-letter-spacing', 'letterSpacing', 'mm', 1],
    ['range-letter-wall', 'val-letter-wall', 'letterWall', 'mm', 1],
    ['range-letter-front', 'val-letter-front', 'letterFront', 'mm', 1],
    ['range-strip-width', 'val-strip-width', 'stripWidth', 'mm', 1],
    ['range-strip-height', 'val-strip-height', 'stripHeight', 'mm', 1],
    ['range-strip-gap', 'val-strip-gap', 'stripGap', 'mm', 1],
    ['range-wall-thickness', 'val-wall-thickness', 'wallThickness', 'mm', 1],
    ['range-base-floor', 'val-base-floor', 'baseFloor', 'mm', 1],
    ['range-cable-hole', 'val-cable-hole', 'cableHoleDiameter', 'mm', 1],
    ['range-encastre-depth', 'val-encastre-depth', 'encastreDepth', 'mm', 1],
    ['range-tolerance', 'val-tolerance', 'tolerance', 'mm', 2],
  ];

  for (const [id, valId, key, unit, dec] of mappings) {
    const el = document.getElementById(id);
    const valEl = document.getElementById(valId);
    if (el && valEl) {
      el.value = state.params[key];
      valEl.textContent = `${Number(state.params[key]).toFixed(dec)} ${unit}`;
    }
  }

  document.getElementById('select-cable-exit').value = state.params.cableExit;

  document.querySelectorAll('#seg-num-strips .seg-btn').forEach((b) => {
    b.classList.toggle('active', parseInt(b.dataset.value, 10) === state.params.numStrips);
  });
  document.getElementById('strip-gap-field').classList.toggle('hidden', state.params.numStrips !== 2);

  document.querySelectorAll('#seg-letter-style .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.value === state.params.letterStyle);
  });
  document.getElementById('hollow-controls').classList.toggle('hidden', state.params.letterStyle !== 'hollow');

  document.querySelectorAll('#seg-orientation .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.value === state.params.orientation);
  });
}

// Source type toggle (Texto vs SVG)
bindSegmented('seg-source-type', 'sourceType', (val) => {
  const isSvg = val === 'svg';
  document.getElementById('text-source-controls').classList.toggle('hidden', isSvg);
  document.getElementById('svg-source-controls').classList.toggle('hidden', !isSvg);
});

// Orientation toggle (Parada vs Acostada)
bindSegmented('seg-orientation', 'orientation');

// Text & Font inputs
inputText.addEventListener('input', () => {
  state.params.text = inputText.value;
  rebuildGeometry();
});

selectFont.addEventListener('change', async () => {
  const fontId = selectFont.value;
  state.params.fontId = fontId;
  if (state.fonts.has(fontId)) {
    state.activeFont = state.fonts.get(fontId);
  } else {
    state.activeFont = await loadBundledFont(fontId);
    state.fonts.set(fontId, state.activeFont);
  }
  rebuildGeometry();
});

inputFontFile.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const { id, name, font } = await loadCustomFontFromFile(file);
    state.fonts.set(id, font);
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = `${name} (Personalizada)`;
    selectFont.appendChild(opt);
    selectFont.value = id;
    state.params.fontId = id;
    state.activeFont = font;
    rebuildGeometry();
  } catch (err) {
    alert(`Error al cargar la fuente: ${err.message}`);
  }
});

// SVG File Upload & Sample Buttons
inputSvgFile.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    state.params.svgContent = text;
    state.params.svgName = file.name.replace(/\.svg$/i, '');
    svgFileNameEl.textContent = `Archivo: ${file.name}`;
    document.querySelectorAll('[data-svg-sample]').forEach((b) => b.classList.remove('active'));
    rebuildGeometry();
  } catch (err) {
    alert(`Error al leer el archivo SVG: ${err.message}`);
  }
});

document.querySelectorAll('[data-svg-sample]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.svgSample;
    const sample = SAMPLE_SVGS[key];
    if (!sample) return;
    document.querySelectorAll('[data-svg-sample]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.params.svgContent = sample.svg;
    state.params.svgName = sample.name;
    svgFileNameEl.textContent = `Activo: ${sample.name}`;
    rebuildGeometry();
  });
});

// Sliders
bindRange('range-letter-height', 'val-letter-height', 'letterHeight', 'mm', 0);
bindRange('range-letter-depth', 'val-letter-depth', 'letterDepth', 'mm', 1);
bindRange('range-letter-spacing', 'val-letter-spacing', 'letterSpacing', 'mm', 1);
bindRange('range-letter-wall', 'val-letter-wall', 'letterWall', 'mm', 1);
bindRange('range-letter-front', 'val-letter-front', 'letterFront', 'mm', 1);
bindRange('range-strip-width', 'val-strip-width', 'stripWidth', 'mm', 1);
bindRange('range-strip-height', 'val-strip-height', 'stripHeight', 'mm', 1);
bindRange('range-strip-gap', 'val-strip-gap', 'stripGap', 'mm', 1);
bindRange('range-wall-thickness', 'val-wall-thickness', 'wallThickness', 'mm', 1);
bindRange('range-base-floor', 'val-base-floor', 'baseFloor', 'mm', 1);
bindRange('range-cable-hole', 'val-cable-hole', 'cableHoleDiameter', 'mm', 1);
bindRange('range-encastre-depth', 'val-encastre-depth', 'encastreDepth', 'mm', 1);
bindRange('range-tolerance', 'val-tolerance', 'tolerance', 'mm', 2);

bindRange('range-exploded', 'val-exploded', 'explodedView', 'mm', 0, (val) => {
  sceneManager.setExplodedOffset(val);
});

bindRange('range-led-brightness', null, 'ledBrightness', '', 1, (val) => {
  sceneManager.updateLedVisuals(state.params.ledOn, state.params.ledColor, val);
});

bindSegmented('seg-letter-style', 'letterStyle', (val) => {
  document.getElementById('hollow-controls').classList.toggle('hidden', val !== 'hollow');
});

bindSegmented('seg-num-strips', 'numStrips', (val) => {
  document.getElementById('strip-gap-field').classList.toggle('hidden', val !== 2);
});

bindSegmented('seg-export-layout', 'exportLayout');

document.getElementById('select-cable-exit').addEventListener('change', (e) => {
  state.params.cableExit = e.target.value;
  rebuildGeometry();
});

// Strip Presets
const PRESETS = {
  small1: {
    letterHeight: 24,
    letterDepth: 11,
    numStrips: 1,
    stripWidth: 8,
    wallThickness: 2.0,
    encastreDepth: 4.0,
  },
  std1: {
    letterHeight: 32,
    letterDepth: 14,
    numStrips: 1,
    stripWidth: 10,
    wallThickness: 2.4,
    encastreDepth: 4.5,
  },
  dual2: {
    letterHeight: 42,
    letterDepth: 22,
    numStrips: 2,
    stripWidth: 10,
    stripGap: 2.0,
    wallThickness: 2.6,
    encastreDepth: 5.0,
  },
};

document.querySelectorAll('.preset-bar .chip-btn[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.preset-bar .chip-btn[data-preset]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const p = PRESETS[btn.dataset.preset];
    if (p) {
      Object.assign(state.params, p);
      syncUiFromParams();
      rebuildGeometry();
    }
  });
});

// Viewport HUD Controls
document.querySelectorAll('[data-cam]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sceneManager.setCameraPreset(btn.dataset.cam);
  });
});

const btnXray = document.getElementById('btn-xray');
btnXray.addEventListener('click', () => {
  const next = !sceneManager.xrayMode;
  sceneManager.setXrayMode(next);
  btnXray.classList.toggle('active', next);
});

// LED Lighting Simulation Controls
const btnLedToggle = document.getElementById('btn-led-toggle');
const ledToggleText = document.getElementById('led-toggle-text');
const ledDot = document.getElementById('led-dot');
const inputLedColor = document.getElementById('input-led-color');
const brightnessWrap = document.getElementById('brightness-wrap');
const swatches = document.querySelectorAll('.swatch');

function updateLedHudUi() {
  btnLedToggle.classList.toggle('active', state.params.ledOn);
  ledToggleText.textContent = state.params.ledOn ? 'LED Encendido' : 'LED Apagado';
  brightnessWrap.classList.toggle('hidden', !state.params.ledOn);
  if (state.params.ledOn) {
    ledDot.style.background = state.params.ledColor;
    ledDot.style.boxShadow = `0 0 8px ${state.params.ledColor}`;
  } else {
    ledDot.style.background = '#475569';
    ledDot.style.boxShadow = 'none';
  }
}

btnLedToggle.addEventListener('click', () => {
  state.params.ledOn = !state.params.ledOn;
  updateLedHudUi();
  sceneManager.updateLedVisuals(state.params.ledOn, state.params.ledColor, state.params.ledBrightness);
});

function setLedColor(hex) {
  state.params.ledColor = hex;
  inputLedColor.value = hex;
  swatches.forEach((s) => s.classList.toggle('active', s.dataset.color.toLowerCase() === hex.toLowerCase()));
  if (!state.params.ledOn) {
    state.params.ledOn = true;
  }
  updateLedHudUi();
  sceneManager.updateLedVisuals(state.params.ledOn, state.params.ledColor, state.params.ledBrightness);
}

swatches.forEach((sw) => {
  sw.addEventListener('click', () => setLedColor(sw.dataset.color));
});

inputLedColor.addEventListener('input', () => {
  setLedColor(inputLedColor.value);
});

// STL Export Buttons
document.getElementById('btn-export-channel').addEventListener('click', () => {
  if (!state.assembly) return;
  exportChannelStl(state.assembly.channelGroup, state.params);
});

document.getElementById('btn-export-letters').addEventListener('click', () => {
  if (!state.assembly) return;
  exportAllLettersStl(state.assembly.lettersGroup, state.params);
});

document.getElementById('btn-export-zip').addEventListener('click', () => {
  if (!state.assembly) return;
  exportIndividualLettersZip(state.assembly.lettersGroup, state.params);
});

// Initialize
(async function init() {
  try {
    state.activeFont = await loadBundledFont(state.params.fontId);
    state.fonts.set(state.params.fontId, state.activeFont);
    syncUiFromParams();
    updateLedHudUi();
    rebuildGeometry();
    sceneManager.setCameraPreset('iso');
  } catch (err) {
    console.error('Error inicializando LEDText 3D:', err);
  }
})();
