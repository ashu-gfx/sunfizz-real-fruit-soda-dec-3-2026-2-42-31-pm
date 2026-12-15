import * as THREE from 'three';
import { BH, BOTTLE_COUNT, BOTTLE_TILTS, FLAVOURS } from '../data/flavours';
import {
  buildStudioEnvironment,
  createBottleInstances,
  createHeroDisc,
  createRowGlow,
  createSharedBottleGeometries,
  type BottleInstance,
  type HeroDisc,
  type RowGlow,
} from './bottle';
import { createBackgroundMaterial, type BgUniforms } from './shaders';
import {
  createBackLabelTexture,
  createDropletNormalMap,
  createManifestoTextures,
  loadFrontLabelTextures,
} from './textures';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeInOutCubic = (t: number) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const easeOutCubic = (t: number) => {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
};
const easeOutBack = (t: number, s = 1.15) => {
  const x = clamp(t, 0, 1) - 1;
  return 1 + (s + 1) * x * x * x + s * x * x;
};

interface Palette {
  top: THREE.Color;
  bot: THREE.Color;
  glow: THREE.Color;
  pos: THREE.Vector2;
  amt: number;
  rad: number;
  clouds: number;
  floor: number;
}

const PALETTES: Record<'hero' | 'story' | 'manifesto' | 'lineup', Palette> = {
  hero: {
    top: new THREE.Color('#EE9F84'),
    bot: new THREE.Color('#F7BBA2'),
    glow: new THREE.Color('#FFD8C4'),
    pos: new THREE.Vector2(0.5, 0.2),
    amt: 0.42,
    rad: 2.4,
    clouds: 0,
    floor: 0,
  },
  story: {
    top: new THREE.Color('#F6B8A0'),
    bot: new THREE.Color('#F09C7F'),
    glow: new THREE.Color('#FFE6D8'),
    pos: new THREE.Vector2(0.36, 0.5),
    amt: 0.5,
    rad: 1.6,
    clouds: 0,
    floor: 0,
  },
  manifesto: {
    top: new THREE.Color('#F29A87'),
    bot: new THREE.Color('#E7806E'),
    glow: new THREE.Color('#FFD2C2'),
    pos: new THREE.Vector2(0.5, 0.42),
    amt: 0.45,
    rad: 1.8,
    clouds: 1,
    floor: 0,
  },
  lineup: {
    top: new THREE.Color('#3E150E'),
    bot: new THREE.Color('#250A06'),
    glow: new THREE.Color('#7A2E1A'),
    pos: new THREE.Vector2(0.3, 0.05),
    amt: 0,
    rad: 2.0,
    clouds: 0,
    floor: 1,
  },
};

export interface EngineCallbacks {
  onFlavourChange: (flavourIndex: number, direction: number) => void;
  onStoryStepChange: (stepIndex: number) => void;
  heroEl: HTMLElement | null;
  storyEl: HTMLElement | null;
}

const ROW_BASE_Y = [0.752, 0.5634, 0.3748];
const ROW_MID_Y = ROW_BASE_Y.map((y) => y - BH / 2);

const _tmpColor = new THREE.Color();
const _white = new THREE.Color(0xffffff);
const _stripColor = new THREE.Color(FLAVOURS[0].cap);
const _ringTarget = new THREE.Color();

export class SunfizzEngine {
  private canvas: HTMLCanvasElement;
  private cb: EngineCallbacks;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private bgScene!: THREE.Scene;
  private bgCam!: THREE.OrthographicCamera;
  private bgUniforms!: BgUniforms;

  private bottles: BottleInstance[] = [];
  private heroDisc!: HeroDisc;
  private rowGlow!: RowGlow;
  private glassMeshes: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private pointerNDC = new THREE.Vector2();

  private isSoftwareGl = false;
  private reducedMotion = false;
  private disposed = false;
  private frameId = 0;

  // Viewport
  private vw = 1440;
  private vh = 900;
  private aspect = 1.6;
  private VH = 20 * Math.tan(THREE.MathUtils.degToRad(15));
  private W = this.VH * 1.6;
  private k = 1;

  // Adaptive DPR
  private currentDpr = 1;
  private maxDpr = 1.5;
  private frameTimes: number[] = [];
  private lastDropTime = -100;
  private goodFrameAccum = 0;

  // Intro
  private introElapsed = 0;
  private introDone = false;
  private introUiShown = false;

  // Scroll spring (Y = scrollY / innerHeight)
  private scrollYPos = 0;
  private scrollYVel = 0;

  // Hero carousel spring
  private car = 0;
  private carVel = 0;
  private carTarget = 0;
  private lastSlot = 0;
  private heroCentreIdx = 0;

  // Drag & wheel state
  private dragging = false;
  private activePointerId = -1;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragLastX = 0;
  private dragLastT = 0;
  private dragVel = 0;
  private dragMoved = 0;
  private lockedAxis: 'x' | 'y' | null = null;
  private hoveredBottle = -1;
  private lastHoverRay = 0;
  private wheelSnapTimer = 0;

  // Story highlight state
  private currentStoryStep = 0;
  private activeRow = -1;
  private rowP = [0, 0, 0];
  private rowDim = 0;
  private streakTimer = 10;
  private streakRow = 0;
  private rowGlowY = ROW_BASE_Y[0];
  private rowGlowFade = 0;
  private attachedGlowBottle = -1;

  // Timing
  private lastRafTime = 0;
  private elapsed = 0;

  private cleanupFns: Array<() => void> = [];

  constructor(canvas: HTMLCanvasElement, cb: EngineCallbacks) {
    this.canvas = canvas;
    this.cb = cb;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.init();
  }

  private detectSoftwareGl(): boolean {
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param) || '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return false;
    }
  }

  private async init() {
    this.isSoftwareGl = this.detectSoftwareGl();
    this.maxDpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    this.currentDpr = this.maxDpr;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(this.currentDpr);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    this.camera.position.set(0, 0, 10);
    this.camera.lookAt(0, 0, 0);

    // Environment & lights
    const envTex = buildStudioEnvironment(this.renderer);
    this.scene.environment = envTex;

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.1);
    dirLight.position.set(-3, 5, 6);
    this.scene.add(dirLight);

    const ambLight = new THREE.AmbientLight(0xffe8dc, 0.35);
    this.scene.add(ambLight);

    // Wait for fonts (with timeout guard) & front label sheet
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const fontPromise = Promise.race([
      document.fonts.ready,
      new Promise<void>((res) => window.setTimeout(res, 2500)),
    ]);

    const [frontTextures] = await Promise.all([
      loadFrontLabelTextures(maxAniso),
      fontPromise,
    ]);
    if (this.disposed) return;

    // Back label textures & manifesto textures (after fonts are ready)
    const backTextures = FLAVOURS.map((f) => createBackLabelTexture(f, maxAniso));
    const manifesto = createManifestoTextures();
    const dropletNormal = createDropletNormalMap();

    // Background scene
    this.bgScene = new THREE.Scene();
    this.bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const { material: bgMat, uniforms: bgUniforms } = createBackgroundMaterial(
      manifesto.sharp,
      manifesto.soft
    );
    this.bgUniforms = bgUniforms;
    const bgMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
    bgMesh.frustumCulled = false;
    this.bgScene.add(bgMesh);

    // Bottles, disc, row glow
    const geos = createSharedBottleGeometries();
    this.bottles = createBottleInstances(geos, dropletNormal, frontTextures, backTextures);
    for (const b of this.bottles) {
      this.scene.add(b.root);
      this.glassMeshes.push(b.glassMesh);
    }

    this.heroDisc = createHeroDisc();
    this.scene.add(this.heroDisc.group);

    this.rowGlow = createRowGlow();
    this.bottles[0].body.add(this.rowGlow.mesh);
    this.attachedGlowBottle = 0;

    this.updateSize();
    this.bindEvents();

    // Sync initial scroll position if page was already scrolled
    this.scrollYPos = (window.scrollY || 0) / Math.max(window.innerHeight, 1);

    if (this.reducedMotion) {
      this.introElapsed = 1.9;
      this.introDone = true;
      this.introUiShown = true;
      document.body.classList.add('intro-ui');
    }

    // Precompile shaders
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.bgScene, this.bgCam);
      this.renderer.compile(this.scene, this.camera);
    }

    document.body.classList.add('ready');
    this.lastRafTime = performance.now();
    this.scheduleNextFrame();
  }

  private updateSize = () => {
    this.vw = window.innerWidth;
    this.vh = Math.max(window.innerHeight, 1);
    this.aspect = this.vw / this.vh;
    this.W = this.VH * this.aspect;
    this.k = smoothstep(0.72, 1.25, this.aspect);

    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.vw, this.vh, false);

    if (this.bgUniforms) {
      this.bgUniforms.uAspect.value = this.aspect;
      this.bgUniforms.uRes.value.set(this.vw * this.currentDpr, this.vh * this.currentDpr);
    }
  };

  private bindEvents() {
    window.addEventListener('resize', this.updateSize);
    this.cleanupFns.push(() => window.removeEventListener('resize', this.updateSize));

    const onContextLost = (e: Event) => {
      e.preventDefault();
      window.cancelAnimationFrame(this.frameId);
      window.clearTimeout(this.frameId);
    };
    const onContextRestored = () => {
      this.lastRafTime = performance.now();
      this.scheduleNextFrame();
    };
    this.canvas.addEventListener('webglcontextlost', onContextLost);
    this.canvas.addEventListener('webglcontextrestored', onContextRestored);
    this.cleanupFns.push(() => {
      this.canvas.removeEventListener('webglcontextlost', onContextLost);
      this.canvas.removeEventListener('webglcontextrestored', onContextRestored);
    });

    const onPointerDown = (e: PointerEvent) => {
      if (this.scrollYPos > 0.35) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.activePointerId = e.pointerId;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragLastX = e.clientX;
      this.dragLastT = performance.now();
      this.dragVel = 0;
      this.dragMoved = 0;
      this.lockedAxis = e.pointerType === 'mouse' ? 'x' : null;
      this.dragging = e.pointerType === 'mouse';
      if (this.dragging) {
        this.canvas.style.cursor = 'grabbing';
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (this.activePointerId === e.pointerId) {
        const dxTotal = e.clientX - this.dragStartX;
        const dyTotal = e.clientY - this.dragStartY;
        this.dragMoved = Math.max(this.dragMoved, Math.hypot(dxTotal, dyTotal));

        if (this.lockedAxis === null && this.dragMoved > 6) {
          if (Math.abs(dxTotal) >= Math.abs(dyTotal)) {
            this.lockedAxis = 'x';
            this.dragging = true;
          } else {
            this.lockedAxis = 'y';
            this.dragging = false;
          }
        }

        if (this.dragging && this.lockedAxis === 'x') {
          const now = performance.now();
          const dtMs = Math.max(now - this.dragLastT, 4);
          const dx = e.clientX - this.dragLastX;
          const s1 = lerp(0.36, 0.15, this.k);
          const stepPx = Math.max(s1 * this.vw, 40);
          const deltaSlot = -dx / stepPx;
          this.carTarget += deltaSlot;
          const instVel = clamp(deltaSlot / (dtMs / 1000), -14, 14);
          this.dragVel = lerp(this.dragVel, instVel, 0.35);
          this.dragLastX = e.clientX;
          this.dragLastT = now;
        }
        return;
      }

      // Hover raycast in hero
      if (this.scrollYPos < 0.35 && !this.dragging && e.pointerType === 'mouse') {
        const now = performance.now();
        if (now - this.lastHoverRay < 32) return;
        this.lastHoverRay = now;
        this.updateHover(e.clientX, e.clientY);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (this.activePointerId !== e.pointerId) return;
      const wasDragging = this.dragging && this.lockedAxis === 'x';
      const moved = this.dragMoved;
      this.activePointerId = -1;
      this.dragging = false;
      this.lockedAxis = null;

      if (wasDragging && moved >= 6) {
        const restMs = performance.now() - this.dragLastT;
        const v = restMs > 90 ? 0 : this.dragVel;
        this.carTarget = Math.round(this.car + v * 0.22);
      } else if (moved < 6 && this.scrollYPos < 0.35) {
        // Click raycast: clicking a side bottle centres it
        const hitIdx = this.raycastBottle(e.clientX, e.clientY);
        if (hitIdx !== -1) {
          const d = this.wrapDistance(hitIdx - this.car);
          if (Math.abs(d) > 0.35) {
            this.carTarget = Math.round(this.car + d);
          }
        }
      }

      if (this.scrollYPos < 0.35) {
        this.updateHover(e.clientX, e.clientY);
      } else {
        this.canvas.style.cursor = 'default';
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (this.scrollYPos > 0.35) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 2) {
        e.preventDefault();
        this.carTarget += e.deltaX / 220;
        window.clearTimeout(this.wheelSnapTimer);
        this.wheelSnapTimer = window.setTimeout(() => {
          this.carTarget = Math.round(this.carTarget);
        }, 130);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (this.scrollYPos > 0.35) return;
      if (e.key === 'ArrowRight') {
        this.nextBottle();
      } else if (e.key === 'ArrowLeft') {
        this.prevBottle();
      }
    };

    this.canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    this.canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);

    this.cleanupFns.push(() => {
      this.canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      this.canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(this.wheelSnapTimer);
    });
  }

  private raycastBottle(clientX: number, clientY: number): number {
    this.pointerNDC.x = (clientX / this.vw) * 2 - 1;
    this.pointerNDC.y = -(clientY / this.vh) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hits = this.raycaster.intersectObjects(this.glassMeshes, false);
    for (const h of hits) {
      const idx = h.object.userData.bottleIndex as number;
      if (this.bottles[idx]?.root.visible) {
        return idx;
      }
    }
    return -1;
  }

  private updateHover(clientX: number, clientY: number) {
    const hitIdx = this.raycastBottle(clientX, clientY);
    if (hitIdx !== -1) {
      const d = this.wrapDistance(hitIdx - this.car);
      if (Math.abs(d) > 0.35) {
        this.hoveredBottle = hitIdx;
        this.canvas.style.cursor = 'pointer';
        return;
      }
      this.hoveredBottle = -1;
      this.canvas.style.cursor = 'grab';
      return;
    }
    this.hoveredBottle = -1;
    this.canvas.style.cursor = 'grab';
  }

  public nextBottle() {
    this.carTarget = Math.round(this.carTarget) + 1;
  }

  public prevBottle() {
    this.carTarget = Math.round(this.carTarget) - 1;
  }

  public selectFlavour(flavourIdx: number) {
    const currSlot = Math.round(this.carTarget);
    const currF = ((currSlot % 8) + 8) % 8;
    let diff = flavourIdx - currF;
    if (diff > 4) diff -= 8;
    if (diff < -4) diff += 8;
    this.carTarget = currSlot + diff;
    window.scrollTo({ top: 0, behavior: this.reducedMotion ? 'auto' : 'smooth' });
  }

  public scrollToY(yNorm: number) {
    window.scrollTo({
      top: yNorm * window.innerHeight,
      behavior: this.reducedMotion ? 'auto' : 'smooth',
    });
  }

  private wrapDistance(d: number): number {
    let w = ((d % BOTTLE_COUNT) + BOTTLE_COUNT) % BOTTLE_COUNT;
    if (w >= BOTTLE_COUNT / 2) w -= BOTTLE_COUNT;
    return w;
  }

  private stepAdaptiveDpr(rawMs: number, nowSec: number) {
    if (this.isSoftwareGl) return;
    this.frameTimes.push(rawMs);
    if (this.frameTimes.length > 30) this.frameTimes.shift();
    if (this.frameTimes.length < 15) return;

    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    if (avg > 19.5 && this.currentDpr > 0.7) {
      this.currentDpr = Math.max(0.7, +(this.currentDpr - 0.15).toFixed(2));
      this.lastDropTime = nowSec;
      this.goodFrameAccum = 0;
      this.renderer.setPixelRatio(this.currentDpr);
      this.bgUniforms.uRes.value.set(this.vw * this.currentDpr, this.vh * this.currentDpr);
    } else if (avg < 17.3 && this.currentDpr < this.maxDpr && nowSec - this.lastDropTime > 8) {
      this.goodFrameAccum += rawMs / 1000;
      if (this.goodFrameAccum >= 1.2) {
        this.goodFrameAccum = 0;
        this.currentDpr = Math.min(this.maxDpr, +(this.currentDpr + 0.05).toFixed(2));
        this.renderer.setPixelRatio(this.currentDpr);
        this.bgUniforms.uRes.value.set(this.vw * this.currentDpr, this.vh * this.currentDpr);
      }
    } else {
      this.goodFrameAccum = 0;
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private scheduleNextFrame() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = window.requestAnimationFrame(this.tick);
    }
  }

  private tick = (nowInput?: number) => {
    if (this.disposed) return;
    const now = typeof nowInput === 'number' ? nowInput : performance.now();
    const rawDtMs = Math.max(now - this.lastRafTime, 1);
    this.lastRafTime = now;
    const dt = Math.min(rawDtMs / 1000, 0.05);
    this.elapsed += dt;

    this.stepAdaptiveDpr(rawDtMs, this.elapsed);

    // Intro progress
    if (!this.introDone) {
      this.introElapsed = Math.min(1.9, this.introElapsed + dt);
      if (this.introElapsed >= 1.9 * 0.7 && !this.introUiShown) {
        this.introUiShown = true;
        document.body.classList.add('intro-ui');
      }
      if (this.introElapsed >= 1.9) {
        this.introDone = true;
      }
    }
    const introNorm = this.introElapsed / 1.9;

    // 1. Critically damped spring for scroll Y (240Hz sub-stepped)
    const targetY = (window.scrollY || 0) / Math.max(window.innerHeight, 1);
    const omegaScroll = this.reducedMotion ? 40 : 5.6;
    const subStep = 1 / 240;
    let rem = dt;
    while (rem > 0) {
      const h = Math.min(rem, subStep);
      const acc = omegaScroll * omegaScroll * (targetY - this.scrollYPos) - 2 * omegaScroll * this.scrollYVel;
      this.scrollYVel += acc * h;
      this.scrollYPos += this.scrollYVel * h;
      rem -= h;
    }
    const Y = Math.max(0, this.scrollYPos);

    // 2. Critically damped spring for hero carousel (k = 46)
    const kCar = this.reducedMotion ? 400 : 46;
    const wCar = Math.sqrt(kCar);
    let remC = dt;
    while (remC > 0) {
      const h = Math.min(remC, subStep);
      const accC = kCar * (this.carTarget - this.car) - 2 * wCar * this.carVel;
      this.carVel += accC * h;
      this.car += this.carVel * h;
      remC -= h;
    }

    // Track flavour change on hero slot pass
    const currSlot = Math.round(this.car);
    if (currSlot !== this.lastSlot) {
      const dir = currSlot > this.lastSlot ? 1 : -1;
      this.lastSlot = currSlot;
      const fIdx = ((currSlot % 8) + 8) % 8;
      this.cb.onFlavourChange(fIdx, dir);
    }

    // Lock heroCentreIdx while near hero (a == 0)
    if (Y < 0.04) {
      this.heroCentreIdx = ((currSlot % BOTTLE_COUNT) + BOTTLE_COUNT) % BOTTLE_COUNT;
    }
    const centreIdx = this.heroCentreIdx;
    const activeFlavour = this.bottles[centreIdx].flavour;

    // Update strip & disc CSS variables
    const colorSmooth = 1 - Math.exp(-4 * dt);
    _tmpColor.set(activeFlavour.cap);
    _stripColor.lerp(_tmpColor, colorSmooth);
    const scHex = `#${_stripColor.getHexString()}`;
    const r8 = Math.round(_stripColor.r * 255);
    const g8 = Math.round(_stripColor.g * 255);
    const b8 = Math.round(_stripColor.b * 255);
    document.documentElement.style.setProperty('--sc', scHex);
    document.documentElement.style.setProperty('--sg', `rgba(${r8},${g8},${b8},0.58)`);

    // 3. Timeline values
    const a = easeInOutCubic(clamp(Y / 0.75, 0, 1));
    const s = clamp((Y - 0.75) / (3.3 - 0.75), 0, 1);
    const b = easeInOutCubic(clamp((Y - 3.3) / (3.95 - 3.3), 0, 1));
    const m = clamp((Y - 3.95) / (5.0 - 3.95), 0, 1);
    const c = easeInOutCubic(clamp((Y - 5.0) / (5.7 - 5.0), 0, 1));
    const l = clamp((Y - 5.7) / (7.05 - 5.7), 0, 1);

    // Overlay DOM opacities
    const heroGate = introNorm >= 0.75 ? smoothstep(0.75, 0.96, introNorm) : 0;
    const heroOp = (1 - smoothstep(0.02, 0.35, Y)) * heroGate;
    if (this.cb.heroEl) {
      this.cb.heroEl.style.opacity = heroOp.toFixed(4);
      this.cb.heroEl.style.visibility = heroOp < 0.01 ? 'hidden' : 'visible';
    }
    const storyOp = smoothstep(0.5, 0.8, Y) * (1 - smoothstep(3.3, 3.55, Y));
    if (this.cb.storyEl) {
      this.cb.storyEl.style.opacity = storyOp.toFixed(4);
      this.cb.storyEl.style.visibility = storyOp < 0.01 ? 'hidden' : 'visible';
    }

    if (Y >= 0.35 && this.canvas.style.cursor !== 'default') {
      this.canvas.style.cursor = 'default';
    }

    // 4. Story step & back-label highlight updates
    const storyStep = Math.min(2, Math.floor(3 * s));
    if (storyStep !== this.currentStoryStep) {
      this.currentStoryStep = storyStep;
      this.cb.onStoryStepChange(storyStep);
    }

    const nextActiveRow = Y > 0.75 && Y < 3.45 && s >= 0.11 ? storyStep : -1;
    if (nextActiveRow !== this.activeRow) {
      if (nextActiveRow >= 0) {
        this.streakTimer = 0;
        this.streakRow = nextActiveRow;
      }
      this.activeRow = nextActiveRow;
    }

    for (let r = 0; r < 3; r++) {
      if (r === this.activeRow) {
        this.rowP[r] = Math.min(1, this.rowP[r] + dt / 0.6);
      } else {
        this.rowP[r] = Math.max(0, this.rowP[r] - (dt / 0.6) * 1.4);
      }
    }
    const dimTarget = this.activeRow >= 0 ? 1 : 0;
    this.rowDim += (dimTarget - this.rowDim) * (1 - Math.exp(-7 * dt));

    if (this.streakTimer < 0.95) {
      this.streakTimer = Math.min(0.95, this.streakTimer + dt);
    }
    const streakT = this.streakTimer / 0.95;
    const streakPos = this.streakTimer < 0.95 ? lerp(-0.15, 1.15, easeOutCubic(streakT)) : -0.3;
    const streakInt = this.streakTimer < 0.95 ? Math.sin(Math.PI * streakT) * 0.6 : 0;

    // Attach row glow to current centre bottle
    if (this.attachedGlowBottle !== centreIdx) {
      this.bottles[centreIdx].body.add(this.rowGlow.mesh);
      this.attachedGlowBottle = centreIdx;
    }
    const targetRowY = this.activeRow >= 0 ? ROW_BASE_Y[this.activeRow] : ROW_BASE_Y[0];
    this.rowGlowY += (targetRowY - this.rowGlowY) * (1 - Math.exp(-8 * dt));
    this.rowGlow.mesh.position.y = this.rowGlowY;
    this.rowGlowFade += ((this.activeRow >= 0 ? 1 : 0) - this.rowGlowFade) * (1 - Math.exp(-7 * dt));
    this.rowGlow.mat.opacity =
      (0.2 + (this.reducedMotion ? 0 : 0.05 * Math.sin(2.2 * this.elapsed))) * this.rowGlowFade;

    const centreBackUniforms = this.bottles[centreIdx].backUniforms;
    centreBackUniforms.uRowP.value.set(
      easeInOutCubic(this.rowP[0]),
      easeInOutCubic(this.rowP[1]),
      easeInOutCubic(this.rowP[2])
    );
    centreBackUniforms.uDim.value = this.rowDim;
    centreBackUniforms.uStreakPos.value = streakPos;
    centreBackUniforms.uStreakInt.value = streakInt;
    centreBackUniforms.uStreakRowMask.value.set(
      this.streakRow === 0 ? 1 : 0,
      this.streakRow === 1 ? 1 : 0,
      this.streakRow === 2 ? 1 : 0
    );

    // 5. Update Background Shader Uniforms
    this.updateBackground(a, b, m, c);

    // 6. Compute Shared Layout Parameters
    const k = this.k;
    const W = this.W;
    const VH = this.VH;
    const t = this.reducedMotion ? 0 : this.elapsed;

    // Hero dimensions
    const heroH = Math.min(
      lerp(0.38, 0.5, k) * VH,
      (lerp(0.36, 0.2, k) * W * BH) / 1.04
    );
    const hc = heroH / BH;
    const heroBottomY = lerp(-0.3, -0.35, k) * VH;
    const heroCentreY = heroBottomY + (BH / 2) * hc;
    const s1 = lerp(0.36, 0.15, k);
    const s2 = lerp(0.25, 0.104, k);

    // Hero Disc
    _ringTarget.copy(_tmpColor).lerp(_white, 0.25).multiplyScalar(1.5);
    this.heroDisc.ringMat.color.lerp(_ringTarget, colorSmooth);
    this.heroDisc.glowMat.color.lerp(_tmpColor, colorSmooth);
    const discIntroY = (1 - easeOutCubic(clamp(introNorm / 0.62, 0, 1))) * -0.75 * VH;
    this.heroDisc.group.position.set(0, heroBottomY + discIntroY - 1.2 * VH * a, 0);
    this.heroDisc.group.scale.set(hc * 1.25, hc * 1.2, hc * 1.25);
    this.heroDisc.group.visible = a < 0.99;
    this.heroDisc.cylMat.opacity = 0.22 * (1 - a);
    this.heroDisc.glowMat.opacity = 0.55 * (1 - a);

    // Story poses
    const storyStartScale = (lerp(0.9, 1.08, k) * VH) / BH;
    const storyStartX = lerp(0, -0.17, k) * W;
    const storyStartY = lerp(0.15, 0.44, k) * VH - (BH / 2) * storyStartScale;
    const storyStartRotZ = lerp(0.12, 0.3, k);

    const closeupScale = Math.min(
      storyStartScale * lerp(1.25, 1.22, k),
      (lerp(0.78, 0.36, k) * W) / 1.04
    );
    const closeupX = lerp(0, -0.165, k) * W;
    const closeupRotZ = 0.025;

    const frac3 = 3 * s - storyStep;
    const fRow = Math.min(2, storyStep + smoothstep(0.6, 1.0, frac3));
    const f0 = Math.floor(fRow);
    const f1 = Math.min(2, f0 + 1);
    const fAlpha = fRow - f0;
    const activeRowMidY = lerp(ROW_MID_Y[f0], ROW_MID_Y[f1], fAlpha);
    const rowTargetY = lerp(-0.19, 0, k) * VH;
    const closeupY = rowTargetY - activeRowMidY * closeupScale;
    const closeupRotY = Math.PI + (fRow - 1) * 0.14 + (this.reducedMotion ? 0 : Math.sin(0.7 * t) * 0.025);

    const turn = easeInOutCubic(clamp(s / 0.12, 0, 1));
    const storyX = lerp(storyStartX, closeupX, turn);
    const storyY = lerp(storyStartY, closeupY, turn);
    const storyScale = lerp(storyStartScale, closeupScale, turn);
    const storyRotZ = lerp(storyStartRotZ, closeupRotZ, turn);
    const storyRotY = lerp(0, closeupRotY, turn);

    // Manifesto pose
    const manH = Math.min(lerp(0.5, 0.7, k) * VH, (0.36 * W * 2.43) / 1.05);
    const manScale = manH / BH;
    const manY = lerp(-0.16, -0.1, k) * VH;
    const manRotY = Math.PI * 2 + easeInOutCubic(m) * Math.PI * 2;

    // Lineup dimensions
    const lineupScale = (lerp(0.42, 0.6, k) * VH) / BH;
    const lineupFloorY = -0.43 * VH * 0.86;
    const lineupY = lineupFloorY + (BH / 2) * lineupScale;
    const lSweep = easeInOutCubic(l) * 2;

    // 7. Position all 16 bottles
    for (let i = 0; i < BOTTLE_COUNT; i++) {
      const bottle = this.bottles[i];
      const d = this.wrapDistance(i - this.car);
      const absD = Math.abs(d);

      // Intro per-bottle progress
      const bp = this.reducedMotion ? 1 : clamp((introNorm - 0.06 * absD) / 0.62, 0, 1);

      // Hover state (side bottles in hero)
      const isHovered = this.hoveredBottle === i && Y < 0.35 && a < 0.2;
      bottle.hoverLift += ((isHovered ? 0.09 : 0) - bottle.hoverLift) * (1 - Math.exp(-10 * dt));
      bottle.hoverBright += ((isHovered ? 1 : 0) - bottle.hoverBright) * (1 - Math.exp(-10 * dt));

      // Hero pose
      let hx = Math.sign(d) * (Math.min(absD, 1) * s1 + Math.max(0, absD - 1) * s2) * W;
      const hScaleBase = hc * (1 - 0.3 * Math.min(absD, 1) - 0.035 * Math.max(0, absD - 1));
      const hSideRaise = smoothstep(0, 1, absD) * 0.05 * VH;
      let hy = heroBottomY + hSideRaise + (BH / 2) * hScaleBase + bottle.hoverLift;
      const hz = -Math.min(absD, 6) * 0.32;
      let hRotZ = BOTTLE_TILTS[i] * smoothstep(0, 1, absD);
      let hRotY = -d * 0.2;

      // Intro offsets
      if (bp < 1) {
        if (i === centreIdx && absD < 0.5) {
          hy -= (1 - easeOutCubic(bp)) * 0.75 * VH;
        } else {
          const dir = d >= 0 ? 1 : -1;
          const bBack = easeOutBack(bp, 1.15);
          hx += dir * 0.85 * W * (1 - bBack);
          hRotZ += dir * 0.5 * (1 - bp);
        }
      }

      // Idle motion (hero)
      if (!this.reducedMotion && a < 1) {
        const idleFade = 1 - a;
        hy += Math.sin(1.1 * t + 1.7 * i) * 0.035 * idleFade;
        hRotZ += Math.sin(0.8 * t + 2.3 * i) * 0.025 * idleFade;
        hRotY += Math.sin(0.5 * t + i) * 0.06 * idleFade;
      }

      // Lighting factor L in hero (centre = 1, side dimmed up to 48% -> 0.52, hover brightens)
      let L = lerp(1, 0.52, smoothstep(0, 1, absD));
      L = Math.max(L, bottle.hoverBright);
      // Outside hero, full lit
      const Lfinal = lerp(L, 1, Math.max(a, c));
      bottle.liquidMat.color.copy(bottle.baseLiquidColor).multiplyScalar(0.42 + 0.58 * Lfinal);
      bottle.liquidMat.emissiveIntensity = 0.08 + 0.34 * Lfinal;
      const labelLum = 0.48 + 0.52 * Lfinal;
      bottle.frontMat.color.setRGB(labelLum, labelLum, labelLum);
      bottle.backMat.color.setRGB(labelLum, labelLum, labelLum);

      // Non-centre bottles: Hero -> slide out in `a`, hidden during Story/Manifesto, slide in during `c`
      if (i !== centreIdx) {
        if (c > 0.001) {
          const slot = ((i - centreIdx) % BOTTLE_COUNT + BOTTLE_COUNT) % BOTTLE_COUNT;
          const stagger = ((slot % 5) / 5) * 0.15;
          const cp = easeInOutCubic(clamp((c - stagger) / (1 - 0.15), 0, 1));
          if (cp <= 0.001) {
            bottle.root.visible = false;
            continue;
          }
          bottle.root.visible = true;
          const u = slot - lSweep;
          const lx =
            lerp(-0.3 * W * 0.86, 0.48 * W * 3.19, u / 15) + Math.min(0, u) * 0.35 * W;
          const lz = 1.4 - 1.55 * u;
          const lRotY = -0.38 + Math.sin(0.8 * u + 2.5 * l) * 0.12;
          const sideDir = slot % 2 === 1 ? -1 : 1;

          bottle.root.position.set(
            lx + sideDir * 1.25 * W * (1 - cp),
            lineupY + 0.05 * VH * (1 - cp),
            lz
          );
          bottle.root.scale.setScalar(lineupScale);
          bottle.root.rotation.set(0, lRotY + sideDir * 1.2 * (1 - cp), 0);
        } else {
          if (a >= 0.999) {
            bottle.root.visible = false;
            continue;
          }
          bottle.root.visible = bp > 0.001;
          const sideSign = d >= 0 ? 1 : -1;
          bottle.root.position.set(hx + sideSign * 0.9 * W * a, hy, hz);
          bottle.root.scale.setScalar(hScaleBase * (1 - 0.25 * a));
          bottle.root.rotation.set(0, hRotY, hRotZ);
        }
        continue;
      }

      // Centre bottle across entire timeline: Hero -> Story -> Manifesto -> Lineup (slot 0)
      bottle.root.visible = bp > 0.001;
      let px = hx;
      let py = hy;
      let pz = hz;
      let pScale = hScaleBase;
      let pRotY = hRotY;
      let pRotZ = hRotZ;

      if (a > 0) {
        px = lerp(px, storyX, a);
        py = lerp(py, storyY, a);
        pz = lerp(pz, 0, a);
        pScale = lerp(pScale, storyScale, a);
        pRotY = lerp(pRotY, storyRotY, a);
        pRotZ = lerp(pRotZ, storyRotZ, a);
      }

      if (b > 0) {
        px = lerp(px, 0, b);
        py = lerp(py, manY, b);
        pz = lerp(pz, 0, b);
        pScale = lerp(pScale, manScale, b);
        pRotY = lerp(pRotY, manRotY, b);
        pRotZ = lerp(pRotZ, 0, b);
      }

      if (c > 0) {
        const u0 = 0 - lSweep;
        const lx0 =
          lerp(-0.3 * W * 0.86, 0.48 * W * 3.19, u0 / 15) + Math.min(0, u0) * 0.35 * W;
        const lz0 = 1.4 - 1.55 * u0;
        const lRotY0 = Math.PI * 4 - 0.38 + Math.sin(0.8 * u0 + 2.5 * l) * 0.12;

        px = lerp(px, lx0, c);
        py = lerp(py, lineupY, c);
        pz = lerp(pz, lz0, c);
        pScale = lerp(pScale, lineupScale, c);
        pRotY = lerp(pRotY, lRotY0, c);
        pRotZ = lerp(pRotZ, 0, c);
      }

      bottle.root.position.set(px, py, pz);
      bottle.root.scale.setScalar(pScale);
      bottle.root.rotation.set(0, pRotY, pRotZ);
    }

    // 8. Render background pass then 3D scene pass
    this.renderer.clear();
    this.renderer.render(this.bgScene, this.bgCam);
    this.renderer.render(this.scene, this.camera);

    this.scheduleNextFrame();
  };

  private updateBackground(a: number, b: number, m: number, c: number) {
    const u = this.bgUniforms;
    const pH = PALETTES.hero;
    const pS = PALETTES.story;
    const pM = PALETTES.manifesto;
    const pL = PALETTES.lineup;

    u.uTop.value.copy(pH.top).lerp(pS.top, a).lerp(pM.top, b).lerp(pL.top, c);
    u.uBot.value.copy(pH.bot).lerp(pS.bot, a).lerp(pM.bot, b).lerp(pL.bot, c);
    u.uGlowCol.value.copy(pH.glow).lerp(pS.glow, a).lerp(pM.glow, b).lerp(pL.glow, c);
    u.uGlowPos.value.copy(pH.pos).lerp(pS.pos, a).lerp(pM.pos, b).lerp(pL.pos, c);

    const amt = lerp(lerp(lerp(pH.amt, pS.amt, a), pM.amt, b), pL.amt, c);
    const rad = lerp(lerp(lerp(pH.rad, pS.rad, a), pM.rad, b), pL.rad, c);
    const clouds = lerp(lerp(lerp(pH.clouds, pS.clouds, a), pM.clouds, b), pL.clouds, c);
    const floor = lerp(lerp(lerp(pH.floor, pS.floor, a), pM.floor, b), pL.floor, c);

    u.uGlowAmt.value = amt;
    u.uGlowRad.value = rad;
    u.uClouds.value = clouds;
    u.uFloor.value = floor;
    u.uTime.value = this.reducedMotion ? 0 : this.elapsed;

    // Manifesto type uniforms
    u.uTxtAmt.value = b * (1 - c);
    u.uTxtSharp.value = easeOutCubic(m) * 0.62;
    u.uTxtOffsetX.value = (m - 0.5) * 0.03;
    u.uTxtY.value = lerp(0.47, 0.5, this.k);
    u.uTxtW.value = lerp(1.02, 0.92, this.k);
  }

  public dispose() {
    this.disposed = true;
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    for (const fn of this.cleanupFns) fn();
    this.cleanupFns = [];

    this.scene?.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat) continue;
          if ('map' in mat && mat.map) (mat.map as THREE.Texture).dispose();
          if ('normalMap' in mat && mat.normalMap) (mat.normalMap as THREE.Texture).dispose();
          mat.dispose();
        }
      }
    });
    this.bgScene?.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        (obj.material as THREE.Material)?.dispose();
      }
    });
    this.renderer?.dispose();
  }
}
