import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import JSZip from 'jszip';

const exporter = new STLExporter();

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFilename(str) {
  return (str || 'modelo')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'modelo';
}

function getExportBaseName(params) {
  return params.sourceType === 'svg'
    ? sanitizeFilename(params.svgName || 'svg')
    : sanitizeFilename(params.text || 'texto');
}

/**
 * Orient a cloned piece for slicer Z-up coordinates.
 */
function orientForSlicer(clone, { layFlat = false, pieceOrientation = 'vertical' } = {}) {
  clone.position.set(0, 0, 0);
  clone.rotation.set(0, 0, 0);
  clone.scale.set(1, 1, 1);

  if (pieceOrientation === 'flat') {
    // In flat mode, front/top diffuser face is +Y and tenon is -Y
    if (layFlat) {
      // Face-down on bed (+Y -> -Z) so hollow pieces & tenons print upward with 0 supports
      clone.rotation.x = -Math.PI / 2;
    } else {
      // Same orientation as assembled (+Y -> +Z)
      clone.rotation.x = Math.PI / 2;
    }
  } else {
    // In vertical mode, front face is +Z and upright is +Y
    if (layFlat) {
      // Front face (+Z) down on bed (-Z)
      clone.rotation.y = Math.PI;
    } else {
      // Standing upright (+Y -> +Z)
      clone.rotation.x = Math.PI / 2;
    }
  }
}

/**
 * Convert a Three.js Object3D (Y-up) into a binary STL ArrayBuffer in slicer Z-up coordinates.
 */
function objectToZUpStlBuffer(object3d, options = {}) {
  const wrapper = new THREE.Group();
  const clone = object3d.clone(true);
  orientForSlicer(clone, options);

  wrapper.add(clone);
  wrapper.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(wrapper);
  if (isFinite(box.min.z)) {
    clone.position.z -= box.min.z;
  }
  wrapper.updateMatrixWorld(true);

  const result = exporter.parse(wrapper, { binary: true });
  return result.buffer;
}

export function exportChannelStl(channelGroup, params) {
  const buffer = objectToZUpStlBuffer(channelGroup, { layFlat: false, pieceOrientation: 'vertical' });
  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  triggerDownload(blob, `canal_led_${getExportBaseName(params)}.stl`);
}

export function exportAllLettersStl(lettersGroup, params) {
  const layFlat = params.exportLayout === 'flat';
  const pieceOrientation = params.orientation || 'vertical';
  const combined = new THREE.Group();

  let cursorX = 0;
  lettersGroup.children.forEach((letterGrp) => {
    const clone = letterGrp.clone(true);
    orientForSlicer(clone, { layFlat, pieceOrientation });

    const temp = new THREE.Group();
    temp.add(clone);
    temp.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(temp);

    const widthX = box.max.x - box.min.x;
    clone.position.x += cursorX - box.min.x;
    clone.position.y -= box.min.y;
    clone.position.z -= box.min.z;

    combined.add(clone);
    cursorX += widthX + params.bedSpacing;
  });

  combined.updateMatrixWorld(true);
  const totalBox = new THREE.Box3().setFromObject(combined);
  if (isFinite(totalBox.min.x)) {
    const cx = (totalBox.min.x + totalBox.max.x) / 2;
    const cy = (totalBox.min.y + totalBox.max.y) / 2;
    combined.position.set(-cx, -cy, -totalBox.min.z);
  }
  combined.updateMatrixWorld(true);

  const result = exporter.parse(combined, { binary: true });
  const blob = new Blob([result.buffer], { type: 'application/octet-stream' });
  triggerDownload(blob, `piezas_${getExportBaseName(params)}.stl`);
}

export async function exportIndividualLettersZip(lettersGroup, params) {
  const zip = new JSZip();
  const layFlat = params.exportLayout === 'flat';
  const pieceOrientation = params.orientation || 'vertical';

  lettersGroup.children.forEach((letterGrp, idx) => {
    const buffer = objectToZUpStlBuffer(letterGrp, { layFlat, pieceOrientation });
    const charLabel = (letterGrp.userData?.char || `${idx}`).replace(/[^a-zA-Z0-9]/g, 'pieza');
    zip.file(`pieza_${idx + 1}_${charLabel}.stl`, buffer);
  });

  const content = await zip.generateAsync({ type: 'blob' });
  triggerDownload(content, `piezas_individuales_${getExportBaseName(params)}.zip`);
}
