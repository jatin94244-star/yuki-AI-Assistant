import * as THREE from 'three';
import { CAMERA_PRESETS, EXPRESSION_PRESETS } from './companionConfig.js';
import { createBuiltInAnimeAvatar, createVrmCompanionAdapter } from './animeAvatarRig.js';

/**
 * Manages the Three.js WebGL 3D sci-fi environment, lighting, particles,
 * camera transitions, performance scaling, and graceful WebGL fallback.
 */
export class CompanionScene {
  constructor({ container, voiceSync, lowPower = false, onModeChange, onRendererStatus }) {
    this.container = container;
    this.voiceSync = voiceSync;
    this.lowPower = Boolean(lowPower);
    this.onModeChange = onModeChange || (() => {});
    this.onRendererStatus = onRendererStatus || (() => {});

    this.mode = 'neutral';
    this.preset = EXPRESSION_PRESETS.neutral;
    this.cursorX = 0;
    this.cursorY = 0;
    this.rafId = null;
    this.lastTime = performance.now();
    this.lastDrawTime = 0;
    this.disposed = false;
    this.fallbackCtx = null;
    this.fallbackCanvas = null;

    this.camPos = new THREE.Vector3(...CAMERA_PRESETS.neutral.pos);
    this.camTarget = new THREE.Vector3(...CAMERA_PRESETS.neutral.target);
    this.camFov = CAMERA_PRESETS.neutral.fov;

    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onContextLost = this._handleContextLost.bind(this);
    this._resizeObserver = null;

    this._init();
  }

  _init() {
    if (!this.container) return;
    window.addEventListener('pointermove', this._onPointerMove, { passive: true });

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: !this.lowPower,
        powerPreference: this.lowPower ? 'low-power' : 'high-performance',
        alpha: true,
      });
      this.renderer.setClearColor(0x05030b, 1);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;
      this._applyPixelRatio();

      this.renderer.domElement.className = 'companion-canvas';
      this.renderer.domElement.addEventListener('webglcontextlost', this._onContextLost);
      this.container.appendChild(this.renderer.domElement);

      this.scene = new THREE.Scene();
      this.scene.fog = new THREE.FogExp2(0x090517, 0.14);

      const width = Math.max(300, this.container.clientWidth || 600);
      const height = Math.max(300, this.container.clientHeight || 520);
      this.camera = new THREE.PerspectiveCamera(this.camFov, width / height, 0.1, 30);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camTarget);

      this._setupLighting();
      this._setupEnvironment();
      this._mountBuiltInAvatar();

      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.container);
      this.resize();
      this.onRendererStatus({ webgl: true, lowPower: this.lowPower, avatarType: 'builtin-anime' });
      this._loop();
    } catch (err) {
      console.warn('[CompanionScene] WebGL unavailable, switching to holographic 2D fallback:', err.message);
      this._activateFallback(err.message);
    }
  }

  _applyPixelRatio() {
    if (!this.renderer) return;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(this.lowPower ? Math.min(1, dpr) : Math.min(1.65, dpr));
  }

  _setupLighting() {
    const ambient = new THREE.HemisphereLight(0xd8b4fe, 0x160a24, 0.95);
    this.scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfff1f2, 1.45);
    keyLight.position.set(1.4, 2.2, 2.6);
    this.scene.add(keyLight);

    this.crimsonRim = new THREE.PointLight(0xff2e43, 3.6, 8);
    this.crimsonRim.position.set(-1.6, 1.75, -0.9);
    this.scene.add(this.crimsonRim);

    this.violetRim = new THREE.PointLight(0x8b5cf6, 3.2, 8);
    this.violetRim.position.set(1.6, 1.65, -0.8);
    this.scene.add(this.violetRim);

    this.pedestalGlow = new THREE.PointLight(0xff2e43, 2.0, 4.5);
    this.pedestalGlow.position.set(0, 0.35, 0.4);
    this.scene.add(this.pedestalGlow);
  }

  _setupEnvironment() {
    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);

    // Volumetric Pedestal Rings
    this.pedestalMat1 = new THREE.MeshBasicMaterial({
      color: 0xff2e43,
      transparent: true,
      opacity: 0.68,
    });
    this.pedestalMat2 = new THREE.MeshBasicMaterial({
      color: 0x8b5cf6,
      transparent: true,
      opacity: 0.45,
    });

    const ring1 = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.485, 64), this.pedestalMat1);
    ring1.rotation.x = -Math.PI / 2;
    ring1.position.y = 0.45;
    this.envGroup.add(ring1);

    const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.64, 0.655, 64), this.pedestalMat2);
    ring2.rotation.x = -Math.PI / 2;
    ring2.position.y = 0.44;
    this.envGroup.add(ring2);

    // Tilted Orbital Energy Rings
    this.orbitRingA = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.004, 8, 72),
      this.pedestalMat2,
    );
    this.orbitRingA.position.set(0, 1.24, -0.15);
    this.orbitRingA.rotation.set(0.35, 0.2, 0);
    this.envGroup.add(this.orbitRingA);

    this.orbitRingB = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.0035, 8, 72),
      this.pedestalMat1,
    );
    this.orbitRingB.position.set(0, 1.24, -0.2);
    this.orbitRingB.rotation.set(-0.28, -0.35, 0.2);
    this.envGroup.add(this.orbitRingB);

    // Subtle Holographic Floating Glass Panels in Background Depth
    const panelGeom = new THREE.PlaneGeometry(0.34, 0.2);
    const panelMat = new THREE.MeshBasicMaterial({
      color: 0x8b5cf6,
      transparent: true,
      opacity: 0.1,
      side: THREE.DoubleSide,
    });
    const edgeGeom = new THREE.EdgesGeometry(panelGeom);
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0xff2e43,
      transparent: true,
      opacity: 0.42,
    });

    this.holoPanels = [];
    const placements = [
      [-1.08, 1.56, -0.75, 0.35],
      [1.06, 1.48, -0.78, -0.35],
      [-0.95, 0.92, -0.62, 0.28],
      [0.98, 0.96, -0.64, -0.28],
    ];
    placements.forEach(([x, y, z, ry], idx) => {
      const grp = new THREE.Group();
      grp.position.set(x, y, z);
      grp.rotation.y = ry;
      grp.add(new THREE.Mesh(panelGeom, panelMat));
      grp.add(new THREE.LineSegments(edgeGeom, edgeMat));
      grp.userData.baseY = y;
      grp.userData.phase = idx * 1.4;
      this.envGroup.add(grp);
      this.holoPanels.push(grp);
    });

    this._buildParticles();
  }

  _buildParticles() {
    if (this.particles) {
      this.scene.remove(this.particles);
      this.particles.geometry.dispose();
      this.particles.material.dispose();
    }
    const count = this.lowPower ? 70 : 260;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const c1 = new THREE.Color(0xff2e43);
    const c2 = new THREE.Color(0x8b5cf6);
    const c3 = new THREE.Color(0x38bdf8);

    for (let i = 0; i < count; i++) {
      const r = 0.65 + Math.random() * 2.2;
      const theta = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = 0.35 + Math.random() * 2.2;
      positions[i * 3 + 2] = Math.sin(theta) * r - 0.35;

      const pick = i % 3 === 0 ? c1 : i % 3 === 1 ? c2 : c3;
      colors[i * 3] = pick.r;
      colors[i * 3 + 1] = pick.g;
      colors[i * 3 + 2] = pick.b;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: this.lowPower ? 0.024 : 0.019,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.particles = new THREE.Points(geom, mat);
    this.scene.add(this.particles);
  }

  _mountBuiltInAvatar() {
    if (this.avatar) {
      this.scene.remove(this.avatar.root);
      this.avatar.dispose();
    }
    this.avatar = createBuiltInAnimeAvatar();
    this.scene.add(this.avatar.root);
  }

  /**
   * Lazy-loads GLTFLoader + @pixiv/three-vrm only if the user chooses a local .vrm file.
   */
  async loadVrmFile(file) {
    if (!this.scene || !file) return;
    const url = URL.createObjectURL(file);
    try {
      const [{ GLTFLoader }, { VRMLoaderPlugin }] = await Promise.all([
        import('three/addons/loaders/GLTFLoader.js'),
        import('@pixiv/three-vrm'),
      ]);
      const loader = new GLTFLoader();
      loader.register((parser) => new VRMLoaderPlugin(parser));
      const gltf = await loader.loadAsync(url);
      const vrm = gltf.userData?.vrm;
      if (!vrm) throw new Error('Selected file does not contain a valid VRM model.');

      if (this.avatar) {
        this.scene.remove(this.avatar.root);
        this.avatar.dispose();
      }
      vrm.scene.rotation.y = Math.PI;
      this.avatar = createVrmCompanionAdapter(vrm);
      this.scene.add(this.avatar.root);
      this.onRendererStatus({ webgl: true, lowPower: this.lowPower, avatarType: `vrm:${file.name}` });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  resetBuiltInAvatar() {
    if (!this.scene) return;
    this._mountBuiltInAvatar();
    this.onRendererStatus({ webgl: true, lowPower: this.lowPower, avatarType: 'builtin-anime' });
  }

  setPerformanceMode(lowPower) {
    this.lowPower = Boolean(lowPower);
    if (this.renderer) {
      this._applyPixelRatio();
      this.resize();
      this._buildParticles();
      this.onRendererStatus({ webgl: true, lowPower: this.lowPower, avatarType: 'builtin-anime' });
    }
  }

  setMode(mode) {
    const next = EXPRESSION_PRESETS[mode] ? mode : 'neutral';
    this.mode = next;
    this.preset = EXPRESSION_PRESETS[next];
    this.onModeChange(next, this.preset);
  }

  triggerGreeting() {
    this.setMode('happy');
    this.avatar?.triggerGreeting?.();
  }

  triggerCelebrate() {
    this.setMode('excited');
    this.avatar?.triggerCelebrate?.();
  }

  _handlePointerMove(e) {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    this.cursorX = ((e.clientX / w) - 0.5) * 2;
    this.cursorY = ((e.clientY / h) - 0.5) * 2;
  }

  _handleContextLost(e) {
    e.preventDefault();
    this._activateFallback('WebGL context lost');
  }

  _activateFallback(reason) {
    if (this.renderer?.domElement?.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
    this.renderer = null;
    this.fallbackCanvas = document.createElement('canvas');
    this.fallbackCanvas.className = 'companion-canvas';
    this.container.appendChild(this.fallbackCanvas);
    this.fallbackCtx = this.fallbackCanvas.getContext('2d');
    this.resize();
    this.onRendererStatus({ webgl: false, lowPower: true, reason });
    if (!this.rafId) this._loop();
  }

  resize() {
    if (!this.container) return;
    const width = Math.max(260, this.container.clientWidth);
    const height = Math.max(260, this.container.clientHeight);
    if (this.renderer && this.camera) {
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height, false);
    }
    if (this.fallbackCanvas) {
      this.fallbackCanvas.width = width;
      this.fallbackCanvas.height = height;
    }
  }

  _drawFallback2D(now, speechFrame) {
    const ctx = this.fallbackCtx;
    const w = this.fallbackCanvas.width;
    const h = this.fallbackCanvas.height;
    const cx = w / 2;
    const cy = h * 0.46;
    const t = now * 0.001;
    ctx.clearRect(0, 0, w, h);

    const amp = speechFrame?.isSpeaking ? 16 * speechFrame.mouthOpen : 5;
    const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, Math.min(w, h) * 0.36);
    grad.addColorStop(0, 'rgba(139, 92, 246, 0.42)');
    grad.addColorStop(0.55, 'rgba(255, 46, 67, 0.16)');
    grad.addColorStop(1, 'rgba(5, 3, 11, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(w, h) * 0.36, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `#${this.preset.accent.toString(16).padStart(6, '0')}`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = 74 + Math.sin(a * 6 + t * 4) * amp;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }

  _loop() {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(() => this._loop());

    const now = performance.now();
    // In Eco/Performance mode cap frame interval to ~30fps
    if (this.lowPower && now - this.lastDrawTime < 31) return;
    this.lastDrawTime = now;

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) * 0.001));
    this.lastTime = now;

    const speechFrame = this.voiceSync.sample(now);

    if (this.fallbackCtx) {
      this._drawFallback2D(now, speechFrame);
      return;
    }

    if (!this.renderer || !this.scene || !this.camera) return;

    // Smooth camera transition + subtle mouse parallax
    const camCfg = CAMERA_PRESETS[this.mode] || CAMERA_PRESETS.neutral;
    const parallaxX = this.lowPower ? 0 : this.cursorX * 0.065;
    const parallaxY = this.lowPower ? 0 : -this.cursorY * 0.035;
    const targetCamPos = new THREE.Vector3(camCfg.pos[0] + parallaxX, camCfg.pos[1] + parallaxY, camCfg.pos[2]);
    const targetLookAt = new THREE.Vector3(...camCfg.target);

    const alpha = 1 - Math.exp(-3.8 * dt);
    this.camPos.lerp(targetCamPos, alpha);
    this.camTarget.lerp(targetLookAt, alpha);
    this.camFov = THREE.MathUtils.lerp(this.camFov, camCfg.fov, alpha);

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    // Dynamic accent lights & sci-fi background motion
    const t = now * 0.001;
    this.crimsonRim.color.lerp(new THREE.Color(this.preset.accent), alpha);
    this.violetRim.color.lerp(new THREE.Color(this.preset.secondary), alpha);
    this.pedestalMat1.color.copy(this.crimsonRim.color);
    this.pedestalMat2.color.copy(this.violetRim.color);

    this.orbitRingA.rotation.z += dt * 0.22 * this.preset.coreSpeed;
    this.orbitRingB.rotation.z -= dt * 0.18 * this.preset.coreSpeed;
    this.holoPanels.forEach((p) => {
      p.position.y = p.userData.baseY + Math.sin(t * 1.4 + p.userData.phase) * 0.03;
    });
    if (this.particles) {
      this.particles.rotation.y += dt * (this.lowPower ? 0.04 : 0.085);
    }

    this.avatar?.update(dt, {
      preset: this.preset,
      speechFrame,
      cursorX: this.cursorX,
      cursorY: this.cursorY,
      mode: this.mode,
      lowPower: this.lowPower,
    });

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    window.removeEventListener('pointermove', this._onPointerMove);
    this._resizeObserver?.disconnect();
    this.avatar?.dispose?.();
    if (this.renderer) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this._onContextLost);
      this.renderer.dispose();
    }
  }
}
