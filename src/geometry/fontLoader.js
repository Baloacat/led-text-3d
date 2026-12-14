import opentype from 'opentype.js';

export const BUNDLED_FONTS = [
  { id: 'dejavu-sans-bold', name: 'DejaVu Sans Bold (Moderna)', url: './fonts/DejaVuSans-Bold.ttf' },
  { id: 'liberation-sans-bold', name: 'Liberation Sans Bold (Clásica)', url: './fonts/LiberationSans-Bold.ttf' },
  { id: 'freesans-bold', name: 'FreeSans Bold (Geométrica)', url: './fonts/FreeSansBold.ttf' },
  { id: 'dejavu-mono-bold', name: 'DejaVu Mono Bold (Arcade/Tech)', url: './fonts/DejaVuSansMono-Bold.ttf' },
  { id: 'dejavu-serif-bold', name: 'DejaVu Serif Bold (Elegante)', url: './fonts/DejaVuSerif-Bold.ttf' },
  { id: 'loma-bold', name: 'Loma Bold (Redondeada)', url: './fonts/Loma-Bold.otf' },
];

const fontCache = new Map();

export async function loadBundledFont(fontId) {
  if (fontCache.has(fontId)) {
    return fontCache.get(fontId);
  }
  const entry = BUNDLED_FONTS.find((f) => f.id === fontId) || BUNDLED_FONTS[0];
  const response = await fetch(entry.url);
  if (!response.ok) {
    throw new Error(`No se pudo cargar la fuente: ${entry.name}`);
  }
  const buffer = await response.arrayBuffer();
  const font = opentype.parse(buffer);
  fontCache.set(fontId, font);
  return font;
}

export async function loadCustomFontFromFile(file) {
  const buffer = await file.arrayBuffer();
  const font = opentype.parse(buffer);
  const id = `custom-${file.name}-${Date.now()}`;
  fontCache.set(id, font);
  return { id, name: file.name.replace(/\.(ttf|otf|woff2?)$/i, ''), font };
}

/**
 * Sample a quadratic Bezier curve into points (excluding start point).
 */
function sampleQuadBezier(p0, p1, p2, segments = 14) {
  const pts = [];
  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const mt = 1 - t;
    pts.push({
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
    });
  }
  return pts;
}

/**
 * Sample a cubic Bezier curve into points (excluding start point).
 */
function sampleCubicBezier(p0, p1, p2, p3, segments = 16) {
  const pts = [];
  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    pts.push({
      x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
      y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
    });
  }
  return pts;
}

/**
 * Convert an opentype.Path into an array of closed 2D contours (each contour is [{x, y}, ...]).
 * Flips Y so +Y is up.
 */
export function pathToContours(path, curveSegments = 14) {
  const contours = [];
  let current = [];
  let pen = { x: 0, y: 0 };

  for (const cmd of path.commands) {
    if (cmd.type === 'M') {
      if (current.length >= 3) {
        contours.push(current);
      }
      pen = { x: cmd.x, y: -cmd.y };
      current = [pen];
    } else if (cmd.type === 'L') {
      const next = { x: cmd.x, y: -cmd.y };
      if (Math.hypot(next.x - pen.x, next.y - pen.y) > 1e-4) {
        current.push(next);
      }
      pen = next;
    } else if (cmd.type === 'Q') {
      const p1 = { x: cmd.x1, y: -cmd.y1 };
      const p2 = { x: cmd.x, y: -cmd.y };
      const pts = sampleQuadBezier(pen, p1, p2, curveSegments);
      current.push(...pts);
      pen = p2;
    } else if (cmd.type === 'C') {
      const p1 = { x: cmd.x1, y: -cmd.y1 };
      const p2 = { x: cmd.x2, y: -cmd.y2 };
      const p3 = { x: cmd.x, y: -cmd.y };
      const pts = sampleCubicBezier(pen, p1, p2, p3, curveSegments);
      current.push(...pts);
      pen = p3;
    } else if (cmd.type === 'Z') {
      if (current.length >= 3) {
        // Remove duplicate closing point if present
        const first = current[0];
        const last = current[current.length - 1];
        if (Math.hypot(last.x - first.x, last.y - first.y) < 1e-4) {
          current.pop();
        }
        if (current.length >= 3) {
          contours.push(current);
        }
      }
      current = [];
    }
  }

  if (current.length >= 3) {
    contours.push(current);
  }

  return contours;
}

/**
 * Extract per-character glyph contours laid out horizontally with kerning & letterSpacing.
 * Returns { glyphs: [{ char, index, contours, bounds }], totalBounds }
 */
export function extractTextGlyphs(font, text, targetCapHeightMm, letterSpacingMm = 1.0) {
  if (!text || text.trim().length === 0) {
    return { glyphs: [], totalBounds: { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 } };
  }

  // Determine scale factor so uppercase 'H' (or ascender) matches targetCapHeightMm
  const hGlyph = font.charToGlyph('H');
  const hBox = hGlyph.getBoundingBox();
  const rawCapHeight = (hBox.y2 - hBox.y1) || (font.ascender - font.descender) * 0.7;
  const fontSize = (targetCapHeightMm / rawCapHeight) * font.unitsPerEm;
  const scale = fontSize / font.unitsPerEm;

  const rawGlyphs = font.stringToGlyphs(text);
  const glyphs = [];
  let cursorX = 0;

  let globalMinX = Infinity;
  let globalMaxX = -Infinity;
  let globalMinY = Infinity;
  let globalMaxY = -Infinity;

  for (let i = 0; i < rawGlyphs.length; i++) {
    const glyph = rawGlyphs[i];
    const char = text[i] || '';

    if (i > 0) {
      const kerning = font.getKerningValue(rawGlyphs[i - 1], glyph) * scale;
      cursorX += kerning;
    }

    const advance = (glyph.advanceWidth || 0) * scale;

    if (char.trim().length > 0) {
      const path = glyph.getPath(cursorX, 0, fontSize);
      const contours = pathToContours(path, 14);

      if (contours.length > 0) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;

        for (const c of contours) {
          for (const p of c) {
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
          }
        }

        if (minX < globalMinX) globalMinX = minX;
        if (maxX > globalMaxX) globalMaxX = maxX;
        if (minY < globalMinY) globalMinY = minY;
        if (maxY > globalMaxY) globalMaxY = maxY;

        glyphs.push({
          char,
          index: i,
          contours,
          bounds: { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY },
        });
      }
    }

    cursorX += advance + (i < rawGlyphs.length - 1 ? letterSpacingMm : 0);
  }

  if (glyphs.length === 0) {
    return { glyphs: [], totalBounds: { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 } };
  }

  // Center horizontally around X = 0 and align bottommost Y to Y = 0
  const centerX = (globalMinX + globalMaxX) / 2;
  const offsetY = -globalMinY;

  for (const g of glyphs) {
    for (const c of g.contours) {
      for (const p of c) {
        p.x -= centerX;
        p.y += offsetY;
      }
    }
    g.bounds.minX -= centerX;
    g.bounds.maxX -= centerX;
    g.bounds.minY += offsetY;
    g.bounds.maxY += offsetY;
  }

  const totalBounds = {
    minX: globalMinX - centerX,
    maxX: globalMaxX - centerX,
    minY: 0,
    maxY: globalMaxY + offsetY,
    width: globalMaxX - globalMinX,
    height: globalMaxY - globalMinY,
  };

  return { glyphs, totalBounds };
}
