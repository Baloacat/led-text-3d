import * as THREE from 'three';
import { extractTextGlyphs } from './fontLoader.js';
import { extractSvgGlyphs, SAMPLE_SVGS } from './svgLoader.js';
import { contoursToThreeShapes, contoursToHollowShapes } from './polygonUtils.js';

export const DEFAULT_PARAMS = {
  sourceType: 'text',     // 'text' | 'svg'
  text: 'NEON 3D',
  svgContent: SAMPLE_SVGS.bolt.svg,
  svgName: SAMPLE_SVGS.bolt.name,
  fontId: 'dejavu-sans-bold',
  orientation: 'vertical', // 'vertical' (Parada) | 'flat' (Acostada)
  letterHeight: 32,       // mm (altura de la letra o SVG)
  letterDepth: 14,        // mm (grosor / profundidad de la letra)
  letterSpacing: 1.5,     // mm (espacio entre letras)
  letterStyle: 'solid',   // 'solid' | 'hollow'
  letterWall: 1.4,        // mm (espesor de pared si es hueca)
  letterFront: 1.2,       // mm (espesor cara frontal/superior si es hueca)

  // Canal base LED
  numStrips: 1,           // 1 | 2 tiras LED
  stripWidth: 10,         // mm (ancho típico: 8mm, 10mm, 12mm)
  stripHeight: 3.0,       // mm (altura de la tira + difusor/aire)
  stripGap: 2.0,          // mm (separación entre 2 tiras)
  wallThickness: 2.4,     // mm (espesor paredes del canal)
  baseFloor: 2.0,         // mm (espesor fondo del canal)
  endPadding: 4.0,        // mm (margen extra a los lados del texto)
  endCapThickness: 2.4,   // mm (grosor tapas laterales)
  cableExit: 'right',     // 'none' | 'left' | 'right' | 'both'
  cableHoleDiameter: 5.5, // mm

  // Encastre e impresión 3D
  encastreDepth: 4.5,     // mm (profundidad que entra la letra en el canal)
  tolerance: 0.20,        // mm (holgura por lado para encastre FDM)

  // Simulación y vista
  explodedView: 0,        // mm (0 = ensamblado, >0 = separado)
  ledOn: true,
  ledColor: '#00e5ff',
  ledBrightness: 1.2,     // 0.2 - 2.0
  exportLayout: 'flat',   // 'flat' (tumbadas en cama) | 'upright' (de pie)
  bedSpacing: 4.0,        // mm (espacio entre letras en cama)
};

/**
 * Compute derived mechanical dimensions in mm.
 */
export function computeDimensions(params, totalBounds) {
  const numStrips = params.numStrips === 2 ? 2 : 1;
  const innerLedWidth =
    numStrips * params.stripWidth +
    (numStrips === 2 ? params.stripGap : 0) +
    1.2; // 1.2mm total clearance for easy strip insertion

  const ledSpaceHeight = Math.max(params.stripHeight + 1.5, 4.0);

  // Top slot width:
  // - In 'vertical' mode, matches letterDepth + 2*tolerance (capped at innerLedWidth)
  // - In 'flat' mode, uses innerLedWidth so maximum light enters the lying-flat letters
  const desiredSlotWidth =
    params.orientation === 'flat'
      ? Math.min(innerLedWidth, Math.max(6.0, (totalBounds?.height || params.letterHeight) * 0.65))
      : params.letterDepth + params.tolerance * 2;

  const slotWidth = Math.min(innerLedWidth, Math.max(4.0, desiredSlotWidth));

  // 45-degree chamfered transition if innerLedWidth > slotWidth (0 supports needed!)
  const transitionHeight = Math.max(0, (innerLedWidth - slotWidth) / 2);

  const channelOuterWidth = Math.max(innerLedWidth, slotWidth) + 2 * params.wallThickness;
  const channelHeight =
    params.baseFloor + ledSpaceHeight + transitionHeight + params.encastreDepth;

  const textWidth = totalBounds ? totalBounds.width : 0;
  const innerChannelLength = Math.max(20, textWidth + params.endPadding * 2);
  const totalChannelLength = innerChannelLength + params.endCapThickness * 2;

  const tenonWidth = Math.max(2.0, slotWidth - params.tolerance * 2);
  const totalAssembledHeight =
    params.orientation === 'flat'
      ? channelHeight + params.letterDepth
      : channelHeight + (totalBounds ? totalBounds.height : params.letterHeight);

  return {
    innerLedWidth,
    ledSpaceHeight,
    slotWidth,
    transitionHeight,
    channelOuterWidth,
    channelHeight,
    innerChannelLength,
    totalChannelLength,
    tenonWidth,
    totalAssembledHeight,
    textWidth,
  };
}

/**
 * Build the 2D cross-section of the LED channel in the YZ plane
 * (drawn in Shape X=z, Y=y, then rotated so extrusion goes along +X).
 */
function buildChannelCrossSection(dims, params) {
  const halfOuter = dims.channelOuterWidth / 2;
  const halfInner = dims.innerLedWidth / 2;
  const halfSlot = dims.slotWidth / 2;

  const yFloor = params.baseFloor;
  const yLedTop = yFloor + dims.ledSpaceHeight;
  const ySlotBottom = yLedTop + dims.transitionHeight;
  const yTop = dims.channelHeight;
  const chamfer = Math.min(0.8, params.wallThickness * 0.35);

  const shape = new THREE.Shape();
  shape.moveTo(-halfOuter + chamfer, 0);
  shape.lineTo(halfOuter - chamfer, 0);
  shape.lineTo(halfOuter, chamfer);
  shape.lineTo(halfOuter, yTop);
  shape.lineTo(halfSlot, yTop);
  shape.lineTo(halfSlot, ySlotBottom);
  if (dims.transitionHeight > 0.01) {
    shape.lineTo(halfInner, yLedTop);
  }
  shape.lineTo(halfInner, yFloor);

  // Optional center divider ridge for 2 LED strips
  if (params.numStrips === 2 && params.stripGap >= 1.2) {
    const halfDiv = Math.min(params.stripGap * 0.45, 1.5);
    const divH = 1.4;
    shape.lineTo(halfDiv, yFloor);
    shape.lineTo(halfDiv, yFloor + divH);
    shape.lineTo(-halfDiv, yFloor + divH);
    shape.lineTo(-halfDiv, yFloor);
  }

  shape.lineTo(-halfInner, yFloor);
  if (dims.transitionHeight > 0.01) {
    shape.lineTo(-halfInner, yLedTop);
  }
  shape.lineTo(-halfSlot, ySlotBottom);
  shape.lineTo(-halfSlot, yTop);
  shape.lineTo(-halfOuter, yTop);
  shape.lineTo(-halfOuter, chamfer);
  shape.closePath();

  return shape;
}

/**
 * Build an end-cap shape in the YZ plane with optional circular cable exit hole.
 */
function buildEndCapShape(dims, params, hasHole) {
  const halfOuter = dims.channelOuterWidth / 2;
  const yTop = dims.channelHeight;
  const chamfer = Math.min(0.8, params.wallThickness * 0.35);

  const shape = new THREE.Shape();
  shape.moveTo(-halfOuter + chamfer, 0);
  shape.lineTo(halfOuter - chamfer, 0);
  shape.lineTo(halfOuter, chamfer);
  shape.lineTo(halfOuter, yTop);
  shape.lineTo(-halfOuter, yTop);
  shape.lineTo(-halfOuter, chamfer);
  shape.closePath();

  if (hasHole) {
    const r = Math.min(
      params.cableHoleDiameter / 2,
      dims.innerLedWidth / 2 - 0.6,
      dims.ledSpaceHeight / 2 + 0.5
    );
    if (r >= 1.0) {
      const cy = params.baseFloor + Math.max(r + 0.4, dims.ledSpaceHeight * 0.5);
      const hole = new THREE.Path();
      hole.absarc(0, cy, r, 0, Math.PI * 2, true);
      shape.holes.push(hole);
    }
  }

  return shape;
}

/**
 * Build the complete 3D LED Channel Base Group.
 */
export function buildChannelGroup(dims, params, material) {
  const group = new THREE.Group();
  group.name = 'Canal_Base_LED';

  const crossShape = buildChannelCrossSection(dims, params);
  const bodyGeom = new THREE.ExtrudeGeometry(crossShape, {
    depth: dims.innerChannelLength,
    bevelEnabled: false,
    curveSegments: 12,
  });
  bodyGeom.rotateY(Math.PI / 2);
  bodyGeom.translate(-dims.innerChannelLength / 2, 0, 0);

  const bodyMesh = new THREE.Mesh(bodyGeom, material);
  bodyMesh.name = 'Canal_Cuerpo';
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // Left End Cap
  const leftHole = params.cableExit === 'left' || params.cableExit === 'both';
  const leftCapShape = buildEndCapShape(dims, params, leftHole);
  const leftCapGeom = new THREE.ExtrudeGeometry(leftCapShape, {
    depth: params.endCapThickness,
    bevelEnabled: false,
    curveSegments: 24,
  });
  leftCapGeom.rotateY(Math.PI / 2);
  leftCapGeom.translate(-dims.innerChannelLength / 2 - params.endCapThickness, 0, 0);

  const leftCapMesh = new THREE.Mesh(leftCapGeom, material);
  leftCapMesh.name = 'Tapa_Izquierda';
  leftCapMesh.castShadow = true;
  leftCapMesh.receiveShadow = true;
  group.add(leftCapMesh);

  // Right End Cap
  const rightHole = params.cableExit === 'right' || params.cableExit === 'both';
  const rightCapShape = buildEndCapShape(dims, params, rightHole);
  const rightCapGeom = new THREE.ExtrudeGeometry(rightCapShape, {
    depth: params.endCapThickness,
    bevelEnabled: false,
    curveSegments: 24,
  });
  rightCapGeom.rotateY(Math.PI / 2);
  rightCapGeom.translate(dims.innerChannelLength / 2, 0, 0);

  const rightCapMesh = new THREE.Mesh(rightCapGeom, material);
  rightCapMesh.name = 'Tapa_Derecha';
  rightCapMesh.castShadow = true;
  rightCapMesh.receiveShadow = true;
  group.add(rightCapMesh);

  return group;
}

/**
 * Build the 1 or 2 LED strip meshes inside the channel for visual preview.
 */
export function buildLedStripsGroup(dims, params, ledMaterial) {
  const group = new THREE.Group();
  group.name = 'Tiras_LED_Preview';

  const stripLen = dims.innerChannelLength - 1.0;
  const stripH = Math.min(params.stripHeight, 2.5);
  const yPos = params.baseFloor + stripH / 2;

  const offsets =
    params.numStrips === 2
      ? [-(params.stripWidth + params.stripGap) / 2, (params.stripWidth + params.stripGap) / 2]
      : [0];

  offsets.forEach((zOff, idx) => {
    const geom = new THREE.BoxGeometry(stripLen, stripH, params.stripWidth);
    const mesh = new THREE.Mesh(geom, ledMaterial);
    mesh.name = `Tira_LED_${idx + 1}`;
    mesh.position.set(0, yPos, zOff);
    group.add(mesh);
  });

  return group;
}

/**
 * Build a hollow or solid encastre tenon mesh.
 */
function buildTenonMesh(minX, maxX, yBottom, yTop, tenonWidth, isHollow, wallThickness, material) {
  const widthX = maxX - minX;
  const heightY = yTop - yBottom;
  if (widthX < 1.2 || heightY < 0.5) return null;

  let geom;
  if (isHollow && widthX > wallThickness * 2.5 && tenonWidth > wallThickness * 2.5) {
    // Hollow rectangular rim extruded along Y so LED light passes straight up through the tenon
    const xzShape = new THREE.Shape();
    const halfZ = tenonWidth / 2;
    xzShape.moveTo(minX, -halfZ);
    xzShape.lineTo(maxX, -halfZ);
    xzShape.lineTo(maxX, halfZ);
    xzShape.lineTo(minX, halfZ);
    xzShape.closePath();

    const ix1 = minX + wallThickness;
    const ix2 = maxX - wallThickness;
    const iz = halfZ - wallThickness;
    const innerHole = new THREE.Path();
    innerHole.moveTo(ix1, -iz);
    innerHole.lineTo(ix1, iz);
    innerHole.lineTo(ix2, iz);
    innerHole.lineTo(ix2, -iz);
    innerHole.closePath();
    xzShape.holes.push(innerHole);

    geom = new THREE.ExtrudeGeometry(xzShape, {
      depth: heightY,
      bevelEnabled: false,
    });
    geom.rotateX(-Math.PI / 2);
    geom.translate(0, yBottom, 0);
  } else {
    const outerShape = new THREE.Shape();
    outerShape.moveTo(minX, yBottom);
    outerShape.lineTo(maxX, yBottom);
    outerShape.lineTo(maxX, yTop);
    outerShape.lineTo(minX, yTop);
    outerShape.closePath();

    geom = new THREE.ExtrudeGeometry(outerShape, {
      depth: tenonWidth,
      bevelEnabled: false,
    });
    geom.translate(0, 0, -tenonWidth / 2);
  }

  const mesh = new THREE.Mesh(geom, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Build all individual printable letter / SVG groups for either 'vertical' (Parada) or 'flat' (Acostada).
 */
export function buildLettersGroup(glyphs, totalBounds, dims, params, letterMaterial) {
  const group = new THREE.Group();
  group.name = 'Letras_Encastrables';

  const yBase = dims.channelHeight;
  const tenonBottomY = yBase - Math.max(1.5, params.encastreDepth - 0.35);
  const isFlat = params.orientation === 'flat';
  const midY = totalBounds ? (totalBounds.minY + totalBounds.maxY) / 2 : params.letterHeight / 2;

  for (const g of glyphs) {
    const letterGroup = new THREE.Group();
    letterGroup.name = `Pieza_${g.index}_${g.char}`;
    letterGroup.userData = {
      char: g.char,
      bounds: g.bounds,
      orientation: params.orientation,
    };

    if (isFlat) {
      // ACOSTADA (Horizontal): Letter lies flat in XZ plane, readable from above (+Y up)
      // Extrude along +Z first, then rotateX(-Math.PI / 2) so:
      //   Shape X -> +X, Shape Y -> -Z, Extrude +Z -> +Y!
      // Center Shape Y around midY so the flat text is centered over the channel at Z = 0.
      const seatY = yBase - 0.15;

      if (params.letterStyle === 'hollow') {
        const frontThick = Math.min(params.letterFront, params.letterDepth * 0.6);
        const sideDepth = Math.max(1.0, params.letterDepth - frontThick);

        // 1. Top solid diffuser face (+Y)
        const frontShapes = contoursToThreeShapes(g.contours, 0);
        if (frontShapes.length > 0) {
          const frontGeom = new THREE.ExtrudeGeometry(frontShapes, {
            depth: frontThick,
            bevelEnabled: false,
            curveSegments: 14,
          });
          frontGeom.translate(0, -midY, 0);
          frontGeom.rotateX(-Math.PI / 2);
          frontGeom.translate(0, seatY + sideDepth, 0);
          const frontMesh = new THREE.Mesh(frontGeom, letterMaterial);
          frontMesh.castShadow = true;
          frontMesh.receiveShadow = true;
          letterGroup.add(frontMesh);
        }

        // 2. Hollow side walls (open on bottom facing LEDs)
        const hollowShapes = contoursToHollowShapes(g.contours, params.letterWall);
        if (hollowShapes.length > 0) {
          const sideGeom = new THREE.ExtrudeGeometry(hollowShapes, {
            depth: sideDepth + 0.05,
            bevelEnabled: false,
            curveSegments: 14,
          });
          sideGeom.translate(0, -midY, 0);
          sideGeom.rotateX(-Math.PI / 2);
          sideGeom.translate(0, seatY, 0);
          const sideMesh = new THREE.Mesh(sideGeom, letterMaterial);
          sideMesh.castShadow = true;
          sideMesh.receiveShadow = true;
          letterGroup.add(sideMesh);
        }
      } else {
        // Solid flat translucent piece
        const shapes = contoursToThreeShapes(g.contours, 0);
        if (shapes.length > 0) {
          const geom = new THREE.ExtrudeGeometry(shapes, {
            depth: params.letterDepth,
            bevelEnabled: false,
            curveSegments: 14,
          });
          geom.translate(0, -midY, 0);
          geom.rotateX(-Math.PI / 2);
          geom.translate(0, seatY, 0);
          const mesh = new THREE.Mesh(geom, letterMaterial);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          letterGroup.add(mesh);
        }
      }

      // 3. Underside Encastre Tenon slotting straight into the channel beneath
      const insetX = Math.min(0.6, g.bounds.width * 0.12);
      const tMinX = g.bounds.minX + insetX;
      const tMaxX = g.bounds.maxX - insetX;
      const tenonTopY = seatY + 0.5;
      const tenonMesh = buildTenonMesh(
        tMinX,
        tMaxX,
        tenonBottomY,
        tenonTopY,
        dims.tenonWidth,
        params.letterStyle === 'hollow',
        Math.min(params.letterWall, 1.4),
        letterMaterial
      );
      if (tenonMesh) {
        tenonMesh.name = `Encastre_${g.index}_${g.char}`;
        letterGroup.add(tenonMesh);
      }
    } else {
      // PARADA (Vertical): Letter stands upright in XY plane (+Y up), seated flush on yBase
      // Fix floating text: snap small overshoot (<= 1.5mm) flush to yBase, and always connect tenon up to glyph bottom!
      const snapDown = g.bounds.minY <= 1.5 ? g.bounds.minY : 0;
      const effectiveMinY = g.bounds.minY - snapDown;
      const yOffset = yBase - snapDown - 0.15;
      const tenonTopY = yBase + effectiveMinY + 0.65;

      if (params.letterStyle === 'hollow') {
        const frontThick = Math.min(params.letterFront, params.letterDepth * 0.6);
        const sideDepth = Math.max(1.0, params.letterDepth - frontThick);

        // 1. Front solid face (+Z)
        const frontShapes = contoursToThreeShapes(g.contours, 0);
        if (frontShapes.length > 0) {
          const frontGeom = new THREE.ExtrudeGeometry(frontShapes, {
            depth: frontThick,
            bevelEnabled: false,
            curveSegments: 14,
          });
          frontGeom.translate(0, yOffset, params.letterDepth / 2 - frontThick);
          const frontMesh = new THREE.Mesh(frontGeom, letterMaterial);
          frontMesh.castShadow = true;
          frontMesh.receiveShadow = true;
          letterGroup.add(frontMesh);
        }

        // 2. Hollow side walls (-Z up to front face)
        const hollowShapes = contoursToHollowShapes(g.contours, params.letterWall);
        if (hollowShapes.length > 0) {
          const sideGeom = new THREE.ExtrudeGeometry(hollowShapes, {
            depth: sideDepth + 0.05,
            bevelEnabled: false,
            curveSegments: 14,
          });
          sideGeom.translate(0, yOffset, -params.letterDepth / 2);
          const sideMesh = new THREE.Mesh(sideGeom, letterMaterial);
          sideMesh.castShadow = true;
          sideMesh.receiveShadow = true;
          letterGroup.add(sideMesh);
        }
      } else {
        // Solid translucent letter
        const shapes = contoursToThreeShapes(g.contours, 0);
        if (shapes.length > 0) {
          const geom = new THREE.ExtrudeGeometry(shapes, {
            depth: params.letterDepth,
            bevelEnabled: false,
            curveSegments: 14,
          });
          geom.translate(0, yOffset, -params.letterDepth / 2);
          const mesh = new THREE.Mesh(geom, letterMaterial);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          letterGroup.add(mesh);
        }
      }

      // 3. Encastre Tenon at the bottom of the letter (reaches effectiveMinY so nothing ever floats!)
      const insetX = Math.min(0.6, g.bounds.width * 0.12);
      const tMinX = g.bounds.minX + insetX;
      const tMaxX = g.bounds.maxX - insetX;
      const tenonMesh = buildTenonMesh(
        tMinX,
        tMaxX,
        tenonBottomY,
        tenonTopY,
        dims.tenonWidth,
        params.letterStyle === 'hollow',
        Math.min(params.letterWall, 1.4),
        letterMaterial
      );
      if (tenonMesh) {
        tenonMesh.name = `Encastre_${g.index}_${g.char}`;
        letterGroup.add(tenonMesh);
      }
    }

    group.add(letterGroup);
  }

  return group;
}

/**
 * Full scene assembly generator (supports both Text and SVG sources, vertical & flat orientations).
 */
export function generateLedTextAssembly(font, params, materials) {
  let extracted;
  if (params.sourceType === 'svg') {
    extracted = extractSvgGlyphs(params.svgContent, params.letterHeight);
  } else {
    extracted = extractTextGlyphs(font, params.text, params.letterHeight, params.letterSpacing);
  }

  const { glyphs, totalBounds } = extracted;
  const dims = computeDimensions(params, totalBounds);
  const channelGroup = buildChannelGroup(dims, params, materials.channel);
  const ledStripsGroup = buildLedStripsGroup(dims, params, materials.led);
  const lettersGroup = buildLettersGroup(glyphs, totalBounds, dims, params, materials.letter);

  // Apply exploded view offset
  lettersGroup.position.y = params.explodedView;

  return {
    glyphs,
    totalBounds,
    dims,
    channelGroup,
    ledStripsGroup,
    lettersGroup,
  };
}
