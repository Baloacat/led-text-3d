import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export class SceneManager {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#090d14');

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 2000);
    this.camera.position.set(85, 72, 135);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.target.set(0, 20, 0);
    this.controls.minDistance = 20;
    this.controls.maxDistance = 600;

    this.setupLights();
    this.setupPrintBed(220);

    // Materials — clear graphite channel so it never blends invisibly into the bed
    this.materials = {
      channel: new THREE.MeshStandardMaterial({
        color: new THREE.Color('#424d61'),
        roughness: 0.54,
        metalness: 0.08,
      }),
      letter: new THREE.MeshStandardMaterial({
        color: new THREE.Color('#f4f7fb'),
        roughness: 0.30,
        metalness: 0.02,
        emissive: new THREE.Color('#00e5ff'),
        emissiveIntensity: 0.65,
      }),
      led: new THREE.MeshStandardMaterial({
        color: new THREE.Color('#e2e8f0'),
        emissive: new THREE.Color('#00e5ff'),
        emissiveIntensity: 3.0,
        roughness: 0.25,
      }),
    };

    this.assemblyRoot = new THREE.Group();
    this.scene.add(this.assemblyRoot);

    this.currentAssembly = null;
    this.xrayMode = false;

    this._onResize = this.handleResize.bind(this);
    window.addEventListener('resize', this._onResize);

    this._animId = null;
    this.animate();
  }

  setupLights() {
    this.ambientLight = new THREE.AmbientLight('#dbeafe', 0.32);
    this.scene.add(this.ambientLight);

    this.keyLight = new THREE.DirectionalLight('#ffffff', 0.65);
    this.keyLight.position.set(90, 160, 110);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 20;
    this.keyLight.shadow.camera.far = 500;
    const d = 150;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0004;
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight('#93c5fd', 0.28);
    this.fillLight.position.set(-100, 60, -80);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight('#e2e8f0', 0.30);
    this.rimLight.position.set(0, 45, -140);
    this.scene.add(this.rimLight);

    // Distributed LED point lights along the channel for realistic illumination simulation
    this.ledPointLights = [];
    for (let i = 0; i < 4; i++) {
      const pt = new THREE.PointLight('#00e5ff', 4.5, 130, 1.4);
      pt.position.set(0, 18, 0);
      this.scene.add(pt);
      this.ledPointLights.push(pt);
    }
  }

  setupPrintBed(sizeMm = 220) {
    if (this.bedGroup) {
      this.scene.remove(this.bedGroup);
    }
    this.bedGroup = new THREE.Group();

    const bedGeom = new THREE.PlaneGeometry(sizeMm, sizeMm);
    bedGeom.rotateX(-Math.PI / 2);
    const bedMat = new THREE.MeshStandardMaterial({
      color: '#141922',
      roughness: 0.78,
      metalness: 0.12,
    });
    const bedMesh = new THREE.Mesh(bedGeom, bedMat);
    bedMesh.position.y = -0.08;
    bedMesh.receiveShadow = true;
    this.bedGroup.add(bedMesh);

    const divisions = Math.round(sizeMm / 10);
    const grid = new THREE.GridHelper(sizeMm, divisions, '#334155', '#1f2733');
    grid.position.y = 0;
    this.bedGroup.add(grid);

    const borderGeom = new THREE.EdgesGeometry(new THREE.BoxGeometry(sizeMm, 0.2, sizeMm));
    const borderMat = new THREE.LineBasicMaterial({ color: '#3b82f6', opacity: 0.45, transparent: true });
    const border = new THREE.LineSegments(borderGeom, borderMat);
    border.position.y = 0;
    this.bedGroup.add(border);

    this.scene.add(this.bedGroup);
  }

  setXrayMode(enabled) {
    this.xrayMode = enabled;
    this.materials.channel.transparent = enabled;
    this.materials.channel.opacity = enabled ? 0.34 : 1.0;
    this.materials.channel.depthWrite = !enabled;
    this.materials.channel.needsUpdate = true;
  }

  updateLedVisuals(ledOn, ledColorHex, brightness = 1.2) {
    const color = new THREE.Color(ledColorHex || '#00e5ff');
    const b = Math.max(0.2, Math.min(2.0, brightness ?? 1.2));

    if (ledOn) {
      // Dark ambient room so the glowing LED sign pops realistically
      this.scene.background.set('#080b11');
      this.ambientLight.intensity = 0.28;
      this.keyLight.intensity = 0.58;
      this.fillLight.intensity = 0.22;
      this.rimLight.intensity = 0.26;

      this.materials.led.color.set('#ffffff');
      this.materials.led.emissive.copy(color);
      this.materials.led.emissiveIntensity = 3.0 * b;

      this.materials.letter.color.set('#f8fafc');
      this.materials.letter.emissive.copy(color);
      this.materials.letter.emissiveIntensity = 0.62 * b;

      this.ledPointLights.forEach((pt) => {
        pt.color.copy(color);
        pt.intensity = 5.0 * b;
      });
    } else {
      // Bright CAD studio workshop lighting for raw 3D-print inspection
      this.scene.background.set('#161c26');
      this.ambientLight.intensity = 0.82;
      this.keyLight.intensity = 1.48;
      this.fillLight.intensity = 0.55;
      this.rimLight.intensity = 0.45;

      this.materials.led.color.set('#cbd5e1');
      this.materials.led.emissive.set('#000000');
      this.materials.led.emissiveIntensity = 0;

      this.materials.letter.color.set('#eef2f6');
      this.materials.letter.emissive.set('#000000');
      this.materials.letter.emissiveIntensity = 0;

      this.ledPointLights.forEach((pt) => {
        pt.intensity = 0;
      });
    }

    this.materials.led.needsUpdate = true;
    this.materials.letter.needsUpdate = true;
  }

  setAssembly(assembly, params) {
    while (this.assemblyRoot.children.length > 0) {
      const child = this.assemblyRoot.children[0];
      this.assemblyRoot.remove(child);
      child.traverse((obj) => {
        if (obj.isMesh && obj.geometry) {
          obj.geometry.dispose();
        }
      });
    }

    this.currentAssembly = assembly;
    if (!assembly) return;

    this.assemblyRoot.add(assembly.channelGroup);
    this.assemblyRoot.add(assembly.ledStripsGroup);
    this.assemblyRoot.add(assembly.lettersGroup);

    // Distribute LED point lights evenly along the channel length
    const span = Math.max(20, assembly.dims.innerChannelLength * 0.78);
    const lightY = assembly.dims.channelHeight + (params.orientation === 'flat' ? 6 : 12);
    const count = this.ledPointLights.length;
    this.ledPointLights.forEach((pt, idx) => {
      const t = count > 1 ? idx / (count - 1) - 0.5 : 0;
      pt.position.set(t * span, lightY, 4);
    });

    this.updateLedVisuals(params.ledOn, params.ledColor, params.ledBrightness);
  }

  setExplodedOffset(offsetMm) {
    if (this.currentAssembly?.lettersGroup) {
      this.currentAssembly.lettersGroup.position.y = offsetMm;
    }
  }

  setCameraPreset(preset) {
    const targetY = this.currentAssembly
      ? this.currentAssembly.dims.totalAssembledHeight * 0.42
      : 20;
    const dist = this.currentAssembly
      ? Math.max(95, this.currentAssembly.dims.totalChannelLength * 0.95)
      : 135;

    this.controls.target.set(0, targetY, 0);

    if (preset === 'iso') {
      this.camera.position.set(dist * 0.55, targetY + dist * 0.45, dist * 0.85);
    } else if (preset === 'front') {
      this.camera.position.set(0, targetY, dist);
    } else if (preset === 'side') {
      this.camera.position.set(dist * 0.85, targetY + 10, 0);
    } else if (preset === 'top') {
      this.camera.position.set(0, dist * 1.1, 0.01);
    }
    this.controls.update();
  }

  handleResize() {
    if (!this.container) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  animate() {
    this._animId = requestAnimationFrame(() => this.animate());
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this._animId);
    window.removeEventListener('resize', this._onResize);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
