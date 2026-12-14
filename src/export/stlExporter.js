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
  return (str || 'texto')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'texto';
}

/**
 * Convert a Three.js Object3D (Y-up) into a binary STL ArrayBuffer in slicer Z-up coordinates.
 */
function objectToZUpStlBuffer(object3d, { layFlat = false } = {}) {
  const wrapper = new THREE.Group();
  const clone = object3d.clone(true);
  clone.position.set(0, 0, 0);
  clone.rotation.set(0, 0, 0);
  clone.scale.set(1, 1, 1);

  if (layFlat) {
    // Lay flat on front face (+Z -> -Z down on print bed) so hollow letters print face-down with 0 supports
    // In Y-up before Z-up: rotateX(-Math.PI/2) puts +Z on -Y? Let's just compute box after rotation.
    // Standard: keep upright -> rotateX(Math.PI / 2) maps Y -> +Z.
    // Lay flat (back on bed): no rotateX needed (Z is already up in slicer if we keep Z as Z!).
    // Wait: if we keep Z as Z, then +Z is UP (front face up, back face on bed).
    // If we rotateY(Math.PI), then front face (+Z) is on bed (z=0) and hollow interior faces UP (+Z)!
    clone.rotation.y = Math.PI;
  } else {
    // Map Three.js Y-up to Slicer Z-up: (x, y, z) -> (x, -z, y)
    clone.rotation.x = Math.PI / 2;
  }

  wrapper.add(clone);
  wrapper.updateMatrixWorld(true);

  // Shift so minZ = 0 (sits flat on print bed)
  const box = new THREE.Box3().setFromObject(wrapper);
  if (isFinite(box.min.z)) {
    clone.position.z -= box.min.z;
  }
  wrapper.updateMatrixWorld(true);

  const result = exporter.parse(wrapper, { binary: true });
  return result.buffer;
}

export function exportChannelStl(channelGroup, text) {
  const buffer = objectToZUpStlBuffer(channelGroup, { layFlat: false });
  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  triggerDownload(blob, `canal_led_${sanitizeFilename(text)}.stl`);
}

export function exportAllLettersStl(lettersGroup, params) {
  const layFlat = params.exportLayout === 'flat';
  const combined = new THREE.Group();

  let cursorX = 0;
  lettersGroup.children.forEach((letterGrp) => {
    const clone = letterGrp.clone(true);
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);

    if (layFlat) {
      clone.rotation.y = Math.PI;
    } else {
      clone.rotation.x = Math.PI / 2;
    }

    const temp = new THREE.Group();
    temp.add(clone);
    temp.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(temp);

    // Position sequentially along X with bedSpacing
    const widthX = box.max.x - box.min.x;
    clone.position.x += cursorX - box.min.x;
    clone.position.y -= box.min.y;
    clone.position.z -= box.min.z;

    combined.add(clone);
    cursorX += widthX + params.bedSpacing;
  });

  // Center the whole bed layout around X=0, Y=0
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
  triggerDownload(blob, `letras_${sanitizeFilename(params.text)}.stl`);
}

export async function exportIndividualLettersZip(lettersGroup, params) {
  const zip = new JSZip();
  const layFlat = params.exportLayout === 'flat';

  lettersGroup.children.forEach((letterGrp, idx) => {
    const buffer = objectToZUpStlBuffer(letterGrp, { layFlat });
    const charLabel = (letterGrp.userData?.char || `${idx}`).replace(/[^a-zA-Z0-9]/g, 'char');
    zip.file(`letra_${idx + 1}_${charLabel}.stl`, buffer);
  });

  const content = await zip.generateAsync({ type: 'blob' });
  triggerDownload(content, `letras_individuales_${sanitizeFilename(params.text)}.zip`);
}
