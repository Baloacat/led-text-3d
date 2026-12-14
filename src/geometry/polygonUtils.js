import ClipperLib from 'clipper-lib';
import * as THREE from 'three';

const CLIPPER_SCALE = 1000; // 0.001 mm precision

export function toClipperPaths(contours) {
  return contours.map((c) =>
    c.map((p) => ({
      X: Math.round(p.x * CLIPPER_SCALE),
      Y: Math.round(p.y * CLIPPER_SCALE),
    }))
  );
}

export function fromClipperPath(path) {
  return path.map((p) => ({
    x: p.X / CLIPPER_SCALE,
    y: p.Y / CLIPPER_SCALE,
  }));
}

/**
 * Clean & union contours into a Clipper PolyTree (separating outers and holes).
 */
export function buildPolyTree(contours) {
  const paths = toClipperPaths(contours);
  const cleaned = ClipperLib.Clipper.SimplifyPolygons(paths, ClipperLib.PolyFillType.pftNonZero);
  const clipper = new ClipperLib.Clipper();
  clipper.AddPaths(cleaned, ClipperLib.PolyType.ptSubject, true);
  const polyTree = new ClipperLib.PolyTree();
  clipper.Execute(
    ClipperLib.ClipType.ctUnion,
    polyTree,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero
  );
  return polyTree;
}

/**
 * Offset contours by deltaMm (negative = inset, positive = outset).
 * Returns Clipper paths.
 */
export function offsetClipperPaths(paths, deltaMm) {
  const co = new ClipperLib.ClipperOffset(2.0, 0.25 * CLIPPER_SCALE);
  co.AddPaths(paths, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const solution = new ClipperLib.Paths();
  co.Execute(solution, deltaMm * CLIPPER_SCALE);
  return solution;
}

/**
 * Subtract innerPaths from outerPaths and return a PolyTree.
 */
export function differencePolyTree(outerPaths, innerPaths) {
  const clipper = new ClipperLib.Clipper();
  clipper.AddPaths(outerPaths, ClipperLib.PolyType.ptSubject, true);
  clipper.AddPaths(innerPaths, ClipperLib.PolyType.ptClip, true);
  const polyTree = new ClipperLib.PolyTree();
  clipper.Execute(
    ClipperLib.ClipType.ctDifference,
    polyTree,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero
  );
  return polyTree;
}

/**
 * Convert a Clipper PolyTree into an array of THREE.Shape (handling islands inside holes).
 */
export function polyTreeToThreeShapes(polyTree) {
  const shapes = [];

  function processOuterNode(node) {
    const contour = node.Contour();
    if (contour.length < 3) return;

    const pts = fromClipperPath(contour);
    const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, p.y)));

    const children = node.Childs();
    for (const child of children) {
      if (child.IsHole()) {
        const holeContour = child.Contour();
        if (holeContour.length >= 3) {
          const holePts = fromClipperPath(holeContour);
          const holePath = new THREE.Path(holePts.map((p) => new THREE.Vector2(p.x, p.y)));
          shape.holes.push(holePath);
        }
        // Any islands inside this hole become new outer shapes
        for (const grandChild of child.Childs()) {
          if (!grandChild.IsHole()) {
            processOuterNode(grandChild);
          }
        }
      }
    }

    shapes.push(shape);
  }

  for (const child of polyTree.Childs()) {
    if (!child.IsHole()) {
      processOuterNode(child);
    }
  }

  return shapes;
}

/**
 * Convert raw contours directly to THREE.Shape[].
 */
export function contoursToThreeShapes(contours, offsetMm = 0) {
  let paths = toClipperPaths(contours);
  paths = ClipperLib.Clipper.SimplifyPolygons(paths, ClipperLib.PolyFillType.pftNonZero);
  if (Math.abs(offsetMm) > 1e-4) {
    paths = offsetClipperPaths(paths, offsetMm);
  }
  const clipper = new ClipperLib.Clipper();
  clipper.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
  const polyTree = new ClipperLib.PolyTree();
  clipper.Execute(
    ClipperLib.ClipType.ctUnion,
    polyTree,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero
  );
  return polyTreeToThreeShapes(polyTree);
}

/**
 * Create hollow shell THREE.Shape[] (outer - inset) for a glyph.
 * Falls back to solid shape if the letter is too thin for the requested wall thickness.
 */
export function contoursToHollowShapes(contours, wallThicknessMm) {
  let outerPaths = toClipperPaths(contours);
  outerPaths = ClipperLib.Clipper.SimplifyPolygons(outerPaths, ClipperLib.PolyFillType.pftNonZero);

  const innerPaths = offsetClipperPaths(outerPaths, -wallThicknessMm);
  if (!innerPaths || innerPaths.length === 0) {
    // Letter stroke is narrower than 2 * wallThickness; return solid
    return contoursToThreeShapes(contours, 0);
  }

  const polyTree = differencePolyTree(outerPaths, innerPaths);
  const shapes = polyTreeToThreeShapes(polyTree);
  return shapes.length > 0 ? shapes : contoursToThreeShapes(contours, 0);
}
