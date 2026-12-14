import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export class SceneManager {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#11151b');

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
    this.renderer.toneMappingExposure = 1.1;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.target.set(0, 20, 0);
    this.controls.minDistance = 20;
    this.controls.maxDistance = 600;

    this.setupLights();
    this.setupPrintBed(220);

    // Materials
    this.materials = {
      channel: new THREE.MeshStandardMaterial({
        color: new THREE.Color('#272d38'),
        roughness: 0.62,
        metalness: 0.08,
      }),
      letter: new THREE.MeshStandardMaterial({
        color: new THREE.Color('#f4f7fb'),
        roughness: 0.32,
        metalness: 0.02,
        emissive: new THREE.Color('#00e5ff'),
        emissiveIntensity: 0.35,
      }),
      led: new THREE.MeshStandardMaterial({
        color: new THREE.Color('#ffffff'),
        emissive: new THREE.Color('#00e5ff'),
        emissiveIntensity: 2.2,
        roughness: 0.2,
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
    const ambient = new THREE.AmbientLight('#dbeafe', 0.65);
    this.scene.add(ambient);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.35);
    keyLight.position.set(90, 160, 110);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 20;
    keyLight.shadow.camera.far = 500;
    const d = 140;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#93c5fd', 0.45);
    fillLight.position.set(-100, 60, -80);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#ffffff', 0.35);
    rimLight.position.set(0, 40, -140);
    this.scene.add(rimLight);

    // Dynamic LED bounce light inside the channel
    this.ledPointLight = new THREE.PointLight('#00e5ff', 3.5, 160, 1.5);
    this.ledPointLight.position.set(0, 18, 0);
    this.scene.add(this.ledPointLight);
  }

  setupPrintBed(sizeMm = 220) {
    if (this.bedGroup) {
      this.scene.remove(this.bedGroup);
    }
    this.bedGroup = new THREE.Group();

    // Subtle dark PEI bed surface
    const bedGeom = new THREE.PlaneGeometry(sizeMm, sizeMm);
    bedGeom.rotateX(-Math.PI / 2);
    const bedMat = new THREE.MeshStandardMaterial({
      color: '#171c24',
      roughness: 0.85,
      metalness: 0.1,
    });
    const bedMesh = new THREE.Mesh(bedGeom, bedMat);
    bedMesh.position.y = -0.08;
    bedMesh.receiveShadow = true;
    this.bedGroup.add(bedMesh);

    // Millimeter grid (10mm major divisions)
    const divisions = Math.round(sizeMm / 10);
    const grid = new THREE.GridHelper(sizeMm, divisions, '#334155', '#222a36');
    grid.position.y = 0;
    this.bedGroup.add(grid);

    // Bed perimeter border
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
    this.materials.channel.opacity = enabled ? 0.36 : 1.0;
    this.materials.channel.depthWrite = !enabled;
    this.materials.channel.needsUpdate = true;
  }

  updateLedVisuals(ledOn, ledColorHex) {
    const color = new THREE.Color(ledColorHex || '#00e5ff');
    if (ledOn) {
      this.materials.led.emissive.copy(color);
      this.materials.led.emissiveIntensity = 2.4;
      this.materials.letter.emissive.copy(color);
      this.materials.letter.emissiveIntensity = 0.38;
      this.ledPointLight.color.copy(color);
      this.ledPointLight.intensity = 4.0;
    } else {
      this.materials.led.emissive.set('#1e293b');
      this.materials.led.emissiveIntensity = 0.1;
      this.materials.letter.emissive.set('#000000');
      this.materials.letter.emissiveIntensity = 0;
      this.ledPointLight.intensity = 0;
    }
  }

  setAssembly(assembly, params) {
    // Dispose old geometries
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

    this.updateLedVisuals(params.ledOn, params.ledColor);
    this.ledPointLight.position.set(0, assembly.dims.channelHeight + 6, 0);
  }

  setExplodedOffset(offsetMm) {
    if (this.currentAssembly?.lettersGroup) {
      this.currentAssembly.lettersGroup.position.y = offsetMm;
    }
  }

  setCameraPreset(preset) {
    const targetY = this.currentAssembly
      ? this.currentAssembly.dims.totalAssembledHeight * 0.45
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
