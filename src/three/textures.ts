import * as THREE from 'three';
import { FLAVOURS, LABEL_SHEET_URL, type Flavour } from '../data/flavours';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawBrushRibbonPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tilt = -0.05,
  seed = 13
) {
  const rand = mulberry32(seed);
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(tilt);
  ctx.translate(-w / 2, -h / 2);

  ctx.beginPath();
  const stepsX = 28;
  const stepsY = 14;
  // Top edge
  for (let i = 0; i <= stepsX; i++) {
    const t = i / stepsX;
    const px = t * w;
    const edgeWave = Math.sin(t * Math.PI * 5 + 1.2) * 5 + (rand() - 0.5) * 7;
    const py = edgeWave + Math.sin(t * Math.PI) * -6;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  // Right ragged brush edge
  for (let i = 1; i <= stepsY; i++) {
    const t = i / stepsY;
    const py = t * h;
    const px = w + (rand() - 0.5) * 26 - Math.sin(t * Math.PI) * 6;
    ctx.lineTo(px, py);
  }
  // Bottom edge
  for (let i = stepsX; i >= 0; i--) {
    const t = i / stepsX;
    const px = t * w;
    const edgeWave = Math.sin(t * Math.PI * 4.5 + 0.4) * 5 + (rand() - 0.5) * 7;
    const py = h + edgeWave + Math.sin(t * Math.PI) * 6;
    ctx.lineTo(px, py);
  }
  // Left ragged brush edge
  for (let i = stepsY - 1; i >= 0; i--) {
    const t = i / stepsY;
    const py = t * h;
    const px = (rand() - 0.5) * 26 + Math.sin(t * Math.PI) * 6;
    ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#FFF3EC';
  ctx.fill();
  ctx.restore();
}

export function createDropletNormalMap(): THREE.DataTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);

  const rand = mulberry32(42071);
  for (let i = 0; i < 340; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 2 + rand() * 13;
    // Tile across wrap boundaries
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = cx + ox * size;
        const py = cy + oy * size;
        if (px + r < 0 || px - r > size || py + r < 0 || py - r > size) continue;
        const grad = ctx.createRadialGradient(px, py, 0, px, py, r);
        grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
        grad.addColorStop(0.55, 'rgba(185, 185, 185, 0.85)');
        grad.addColorStop(0.88, 'rgba(60, 60, 60, 0.45)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const imgData = ctx.getImageData(0, 0, size, size).data;
  const out = new Uint8Array(size * size * 4);
  const strength = 2.2;

  const hAt = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return imgData[(wy * size + wx) * 4] / 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      out[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(out, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2.4);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function drawFallbackFrontLabel(canvas: HTMLCanvasElement, flavour: Flavour) {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 1024, 512);
  drawBrushRibbonPath(ctx, 112, 86, 800, 340, -0.055, 77 + flavour.id * 11);

  ctx.save();
  ctx.translate(512, 256);
  ctx.rotate(-0.055);
  ctx.translate(-512, -256);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = flavour.ink;
  ctx.font = 'italic 900 230px "Barlow Condensed", Impact, sans-serif';
  ctx.fillText('SUNFIZZ', 512, 240);

  ctx.font = 'italic 800 64px "Barlow Condensed", Impact, sans-serif';
  ctx.fillText(flavour.name, 512, 355);
  ctx.restore();
}

export async function loadFrontLabelTextures(maxAniso: number): Promise<THREE.CanvasTexture[]> {
  const textures: THREE.CanvasTexture[] = [];
  const canvases: HTMLCanvasElement[] = [];

  for (let i = 0; i < 8; i++) {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    canvases.push(c);
  }

  const loadedImg = await new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 9000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = LABEL_SHEET_URL;
  });

  for (let i = 0; i < 8; i++) {
    const c = canvases[i];
    const ctx = c.getContext('2d')!;
    if (loadedImg && loadedImg.naturalWidth > 0 && loadedImg.naturalHeight > 0) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const cellW = loadedImg.naturalWidth / 2;
      const cellH = loadedImg.naturalHeight / 4;
      ctx.clearRect(0, 0, 1024, 512);
      ctx.drawImage(loadedImg, col * cellW, row * cellH, cellW, cellH, 0, 0, 1024, 512);
    } else {
      drawFallbackFrontLabel(c, FLAVOURS[i]);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.needsUpdate = true;
    textures.push(tex);
  }

  return textures;
}

function drawBackRowIcon(ctx: CanvasRenderingContext2D, kind: 0 | 1 | 2, cx: number, cy: number) {
  ctx.save();
  ctx.strokeStyle = '#4A1E17';
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 80px outlined circle
  ctx.beginPath();
  ctx.arc(cx, cy, 40, 0, Math.PI * 2);
  ctx.stroke();

  if (kind === 0) {
    // Leaf
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy + 12);
    ctx.quadraticCurveTo(cx - 14, cy - 14, cx + 14, cy - 14);
    ctx.quadraticCurveTo(cx + 14, cy + 14, cx - 12, cy + 12);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 15, cy + 15);
    ctx.quadraticCurveTo(cx - 2, cy + 2, cx + 7, cy - 7);
    ctx.stroke();
  } else if (kind === 1) {
    // Bubbles
    ctx.beginPath();
    ctx.arc(cx - 7, cy - 6, 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 9, cy + 4, 6.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx - 5, cy + 13, 4.5, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Fruit (peach / stone fruit)
    ctx.beginPath();
    ctx.moveTo(cx, cy - 9);
    ctx.bezierCurveTo(cx + 18, cy - 14, cx + 22, cy + 10, cx, cy + 17);
    ctx.bezierCurveTo(cx - 22, cy + 10, cx - 18, cy - 14, cx, cy - 9);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - 9);
    ctx.quadraticCurveTo(cx + 5, cy - 20, cx + 13, cy - 17);
    ctx.quadraticCurveTo(cx + 7, cy - 11, cx, cy - 9);
    ctx.stroke();
  }
  ctx.restore();
}

export function createBackLabelTexture(flavour: Flavour, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 700;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 1024, 700);

  // Brush-banner shape in cream
  drawBrushRibbonPath(ctx, 44, 24, 936, 656, 0, 313 + flavour.id * 17);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  // "SUNFIZZ" (900 italic 104px, ink colour, at y 118)
  ctx.fillStyle = flavour.ink;
  ctx.font = 'italic 900 104px "Barlow Condensed", Impact, sans-serif';
  ctx.fillText('SUNFIZZ', 512, 118);

  // "SPARKLING FRUIT SODA" (800 italic 30px, at y 156)
  ctx.fillStyle = '#4A1E17';
  ctx.font = 'italic 800 30px "Barlow Condensed", Impact, sans-serif';
  ctx.fillText('SPARKLING FRUIT SODA', 512, 156);

  const rows: Array<{ title: string; detail: string; kind: 0 | 1 | 2; y: number }> = [
    { title: 'REAL FRUIT', detail: `18% ${flavour.fruit} juice, never from concentrate`, kind: 0, y: 175 },
    { title: 'LIGHT FIZZ', detail: 'Fine bubbles, a soft natural sparkle', kind: 1, y: 325 },
    { title: 'NO SUGAR ADDED', detail: '4.2 g sugar per 100 ml, all from fruit', kind: 2, y: 475 },
  ];

  const rowX = 150;
  ctx.textAlign = 'left';

  for (const row of rows) {
    drawBackRowIcon(ctx, row.kind, rowX + 70, row.y + 70);

    ctx.fillStyle = '#4A1E17';
    ctx.font = 'italic 800 60px "Barlow Condensed", Impact, sans-serif';
    ctx.fillText(row.title, rowX + 135, row.y + 68);

    ctx.fillStyle = 'rgba(74, 30, 23, 0.86)';
    ctx.font = '500 25px "Manrope", system-ui, sans-serif';
    ctx.fillText(row.detail, rowX + 135, row.y + 108);
  }

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(74, 30, 23, 0.78)';
  ctx.font = '500 24px "Manrope", system-ui, sans-serif';
  ctx.fillText('330 ml · 92 kcal · best served cold', 512, 662);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

export function createManifestoTextures(): {
  sharp: THREE.CanvasTexture;
  soft: THREE.CanvasTexture;
} {
  const make = (blurPx: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 2048, 1024);

    // Measure and fit "REAL FRUIT" / "REAL FIZZ" to 1880px wide
    ctx.font = 'italic 900 400px "Barlow Condensed", Impact, sans-serif';
    const measured = Math.max(ctx.measureText('REAL FRUIT').width, 1);
    const fontSize = Math.floor(400 * (1880 / measured));

    ctx.filter = `blur(${blurPx}px)`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `italic 900 ${fontSize}px "Barlow Condensed", Impact, sans-serif`;

    const lineGap = fontSize * 0.86;
    ctx.fillText('REAL FRUIT', 1024, 512 - lineGap * 0.5);
    ctx.fillText('REAL FIZZ', 1024, 512 + lineGap * 0.5);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    sharp: make(5),
    soft: make(26),
  };
}

export function createRadialGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  g.addColorStop(0.35, 'rgba(255, 255, 255, 0.45)');
  g.addColorStop(0.7, 'rgba(255, 255, 255, 0.10)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createRowGlowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const vy = Math.sin((y / (h - 1)) * Math.PI);
    const vFall = Math.pow(vy, 1.6);
    for (let x = 0; x < w; x++) {
      const vx = Math.sin((x / (w - 1)) * Math.PI);
      const hFall = Math.pow(vx, 1.3);
      const a = Math.round(255 * vFall * hFall);
      const idx = (y * w + x) * 4;
      img.data[idx] = 255;
      img.data[idx + 1] = 255;
      img.data[idx + 2] = 255;
      img.data[idx + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
