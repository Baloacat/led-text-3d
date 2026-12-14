import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';

export const SAMPLE_SVGS = {
  bolt: {
    name: 'Rayo (Ejemplo)',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 120">
      <polygon points="58,5 12,68 48,68 38,115 88,50 52,50" fill="#000"/>
    </svg>`,
  },
  star: {
    name: 'Estrella (Ejemplo)',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
      <polygon points="60,8 75,42 112,46 84,71 92,108 60,89 28,108 36,71 8,46 45,42" fill="#000"/>
    </svg>`,
  },
  heart: {
    name: 'Corazón (Ejemplo)',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 110">
      <path d="M60 100 C55 95 10 66 10 36 C10 18 24 6 40 6 C50 6 57 12 60 20 C63 12 70 6 80 6 C96 6 110 18 110 36 C110 66 65 95 60 100 Z" fill="#000"/>
    </svg>`,
  },
};

const svgLoader = new SVGLoader();

/**
 * Sample a THREE.Shape (outer + holes) into raw 2D contour arrays [{x, y}, ...].
 * Flips Y so +Y is upward.
 */
function shapeToContours(shape, divisions = 20) {
  const contours = [];
  const extracted = shape.extractPoints(divisions);

  if (extracted.shape && extracted.shape.length >= 3) {
    contours.push(extracted.shape.map((pt) => ({ x: pt.x, y: -pt.y })));
  }

  if (extracted.holes && extracted.holes.length > 0) {
    for (const hole of extracted.holes) {
      if (hole && hole.length >= 3) {
        contours.push(hole.map((pt) => ({ x: pt.x, y: -pt.y })));
      }
    }
  }

  return contours;
}

/**
 * Parse an SVG string into glyph-compatible 2D pieces scaled to targetHeightMm.
 * Returns { glyphs: [{ char, index, contours, bounds }], totalBounds }
 */
export function extractSvgGlyphs(svgText, targetHeightMm = 32) {
  if (!svgText || !svgText.trim()) {
    return { glyphs: [], totalBounds: { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 } };
  }

  const parsed = svgLoader.parse(svgText);
  const rawPieces = [];

  let globalMinX = Infinity;
  let globalMaxX = -Infinity;
  let globalMinY = Infinity;
  let globalMaxY = -Infinity;

  let pieceIndex = 0;

  for (const path of parsed.paths) {
    // Skip paths explicitly hidden or with fill="none" and no stroke
    const style = path.userData?.style || {};
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if (style.fill === 'none' && style.stroke === 'none') continue;

    const shapes = SVGLoader.createShapes(path);
    for (const shape of shapes) {
      const contours = shapeToContours(shape, 18);
      if (contours.length === 0) continue;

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

      if (maxX - minX < 1e-4 || maxY - minY < 1e-4) continue;

      if (minX < globalMinX) globalMinX = minX;
      if (maxX > globalMaxX) globalMaxX = maxX;
      if (minY < globalMinY) globalMinY = minY;
      if (maxY > globalMaxY) globalMaxY = maxY;

      rawPieces.push({
        char: `SVG_${pieceIndex + 1}`,
        index: pieceIndex,
        contours,
        bounds: { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY },
      });
      pieceIndex++;
    }
  }

  if (rawPieces.length === 0) {
    return { glyphs: [], totalBounds: { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 } };
  }

  const rawHeight = globalMaxY - globalMinY;
  const rawWidth = globalMaxX - globalMinX;
  const scale = rawHeight > 1e-4 ? targetHeightMm / rawHeight : 1;
  const centerX = (globalMinX + globalMaxX) / 2;

  const glyphs = rawPieces.map((piece) => {
    const scaledContours = piece.contours.map((c) =>
      c.map((p) => ({
        x: (p.x - centerX) * scale,
        y: (p.y - globalMinY) * scale,
      }))
    );

    const minX = (piece.bounds.minX - centerX) * scale;
    const maxX = (piece.bounds.maxX - centerX) * scale;
    const minY = (piece.bounds.minY - globalMinY) * scale;
    const maxY = (piece.bounds.maxY - globalMinY) * scale;

    return {
      char: piece.char,
      index: piece.index,
      contours: scaledContours,
      bounds: {
        minX,
        maxX,
        minY,
        maxY,
        width: maxX - minX,
        height: maxY - minY,
      },
    };
  });

  const totalBounds = {
    minX: (globalMinX - centerX) * scale,
    maxX: (globalMaxX - centerX) * scale,
    minY: 0,
    maxY: rawHeight * scale,
    width: rawWidth * scale,
    height: rawHeight * scale,
  };

  return { glyphs, totalBounds };
}
