import * as THREE from 'three';

export interface TextureLibrary {
  // Albedo maps (SRGBColorSpace)
  schoolWall: THREE.CanvasTexture;
  upperFacade: THREE.CanvasTexture;
  parapetWall: THREE.CanvasTexture;
  outerWall: THREE.CanvasTexture;
  floorTile: THREE.CanvasTexture;
  courtyard: THREE.CanvasTexture;
  chalkboard: THREE.CanvasTexture;
  noticeBoard: THREE.CanvasTexture;
  mainSign: THREE.CanvasTexture;
  woodDesk: THREE.CanvasTexture;
  lockerMetal: THREE.CanvasTexture;
  principalPlate: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;

  // PBR Normal maps (Linear / NoColorSpace)
  schoolWallNormal: THREE.CanvasTexture;
  upperFacadeNormal: THREE.CanvasTexture;
  parapetNormal: THREE.CanvasTexture;
  outerWallNormal: THREE.CanvasTexture;
  floorTileNormal: THREE.CanvasTexture;
  courtyardNormal: THREE.CanvasTexture;
  woodDeskNormal: THREE.CanvasTexture;
  lockerNormal: THREE.CanvasTexture;

  // PBR Roughness maps (Linear / NoColorSpace)
  schoolWallRough: THREE.CanvasTexture;
  upperFacadeRough: THREE.CanvasTexture;
  outerWallRough: THREE.CanvasTexture;
  floorTileRough: THREE.CanvasTexture;
  courtyardRough: THREE.CanvasTexture;
  woodDeskRough: THREE.CanvasTexture;
  lockerRough: THREE.CanvasTexture;

  // Emissive maps (SRGBColorSpace)
  upperFacadeEmissive: THREE.CanvasTexture;
  mainSignEmissive: THREE.CanvasTexture;

  // Particle sprite textures
  particleGlow: THREE.CanvasTexture;
  particleSteam: THREE.CanvasTexture;

  // Room Signs
  signDetention: THREE.CanvasTexture;
  signCell4A: THREE.CanvasTexture;
  signClass8A: THREE.CanvasTexture;
  signClass9B: THREE.CanvasTexture;
  signClass: THREE.CanvasTexture;
  signClass11A: THREE.CanvasTexture;
  signClass12B: THREE.CanvasTexture;
  signComputerLab: THREE.CanvasTexture;
  signLibrary: THREE.CanvasTexture;
  signStaffRoom: THREE.CanvasTexture;
  signCanteen: THREE.CanvasTexture;
  signPrincipal: THREE.CanvasTexture;
  signLeftGali: THREE.CanvasTexture;
  signRightGali: THREE.CanvasTexture;
  signSchoolEntrance: THREE.CanvasTexture;
  signFeesCounter: THREE.CanvasTexture;
  signClass10A: THREE.CanvasTexture;
  signClass10B: THREE.CanvasTexture;
  signClass10C: THREE.CanvasTexture;
  signClass12A: THREE.CanvasTexture;
  signClass12A1: THREE.CanvasTexture;
  signClass12B1: THREE.CanvasTexture;
  signClass12C: THREE.CanvasTexture;
  signClass12D: THREE.CanvasTexture;
  signBoysWashroom: THREE.CanvasTexture;
  signGirlsWashroom: THREE.CanvasTexture;
  signSideEntrance: THREE.CanvasTexture;
  signCampus: THREE.CanvasTexture;

  dispose: () => void;
}

// Deterministic pseudo-random so textures look consistent across sessions
function hash2(x: number, y: number, seed = 1337): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  isColor = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a tangent-space normal map from any grayscale height canvas via a Sobel filter.
 */
function buildNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.2): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const outCtx = out.getContext('2d')!;
  const dst = outCtx.createImageData(w, h);
  const dd = dst.data;

  const sample = (x: number, y: number) => {
    const cx = (x + w) % w;
    const cy = (y + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dZ = 1.0;
      const invLen = 1 / Math.sqrt(dX * dX + dY * dY + dZ * dZ);

      const idx = (y * w + x) * 4;
      dd[idx] = Math.round(((-dX * invLen) * 0.5 + 0.5) * 255);
      dd[idx + 1] = Math.round(((dY * invLen) * 0.5 + 0.5) * 255);
      dd[idx + 2] = Math.round(((dZ * invLen) * 0.5 + 0.5) * 255);
      dd[idx + 3] = 255;
    }
  }
  outCtx.putImageData(dst, 0, 0);
  return out;
}

// Interior classroom / corridor wall: crisp white plaster + crimson-red dado band + paired PBR maps
function createSchoolWallSet(): {
  albedo: HTMLCanvasElement;
  height: HTMLCanvasElement;
  rough: HTMLCanvasElement;
} {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = 512;
  hc.height = 512;
  const hctx = hc.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = 512;
  rc.height = 512;
  const rctx = rc.getContext('2d')!;

  // Base plaster
  ctx.fillStyle = '#f2f4f8';
  ctx.fillRect(0, 0, 512, 340);
  hctx.fillStyle = '#888888';
  hctx.fillRect(0, 0, 512, 340);
  rctx.fillStyle = '#e0e0e0'; // matte plaster (~0.88 roughness)
  rctx.fillRect(0, 0, 512, 340);

  // Subtle recessed architectural panels
  ctx.strokeStyle = 'rgba(180,190,205,0.4)';
  ctx.lineWidth = 4;
  for (let px = 32; px < 512; px += 160) {
    ctx.strokeRect(px, 42, 128, 256);
    hctx.strokeStyle = '#404040';
    hctx.lineWidth = 6;
    hctx.strokeRect(px, 42, 128, 256);
  }

  // Crimson-red raised dado band (satin painted finish)
  ctx.fillStyle = '#d91e2a';
  ctx.fillRect(0, 340, 512, 18);
  hctx.fillStyle = '#e0e0e0';
  hctx.fillRect(0, 340, 512, 18);
  rctx.fillStyle = '#707070'; // satin enamel ~0.44 roughness
  rctx.fillRect(0, 340, 512, 18);

  // Lower wall
  ctx.fillStyle = '#e5e9f0';
  ctx.fillRect(0, 358, 512, 126);
  hctx.fillStyle = '#9a9a9a';
  hctx.fillRect(0, 358, 512, 126);
  rctx.fillStyle = '#b4b4b4'; // semi-matte lower wash
  rctx.fillRect(0, 358, 512, 126);

  // Crimson baseboard
  ctx.fillStyle = '#c41824';
  ctx.fillRect(0, 484, 512, 28);
  hctx.fillStyle = '#ececec';
  hctx.fillRect(0, 484, 512, 28);
  rctx.fillStyle = '#686868';
  rctx.fillRect(0, 484, 512, 28);

  // Fine plaster micro-grain
  for (let i = 0; i < 1600; i++) {
    const x = hash2(i, 1) * 512;
    const y = hash2(i, 2) * 512;
    const s = 1.5 + hash2(i, 3) * 2.5;
    ctx.fillStyle = hash2(i, 4) > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(20,30,50,0.035)';
    ctx.fillRect(x, y, s, s);
    hctx.fillStyle = hash2(i, 5) > 0.5 ? '#969696' : '#767676';
    hctx.fillRect(x, y, s, s);
  }

  return { albedo: c, height: hc, rough: rc };
}

// Signature multi-story white facade with red pilasters, gabled windows, PBR normal/rough & glowing night EMISSIVE map!
function createUpperFacadeSet(): {
  albedo: HTMLCanvasElement;
  height: HTMLCanvasElement;
  rough: HTMLCanvasElement;
  emissive: HTMLCanvasElement;
} {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = 512;
  hc.height = 512;
  const hctx = hc.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = 512;
  rc.height = 512;
  const rctx = rc.getContext('2d')!;

  const ec = document.createElement('canvas');
  ec.width = 512;
  ec.height = 512;
  const ectx = ec.getContext('2d')!;

  // Base white plaster
  ctx.fillStyle = '#f4f6f9';
  ctx.fillRect(0, 0, 512, 512);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 512, 512);
  rctx.fillStyle = '#dadada';
  rctx.fillRect(0, 0, 512, 512);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 512, 512);

  // Vertical crimson pilasters (raised in heightmap, satin finish)
  ctx.fillStyle = '#d91e2a';
  hctx.fillStyle = '#e8e8e8';
  rctx.fillStyle = '#707070';
  [0, 245, 490].forEach((px) => {
    ctx.fillRect(px, 0, 22, 512);
    hctx.fillRect(px, 0, 22, 512);
    rctx.fillRect(px, 0, 22, 512);
  });

  // Horizontal crimson cornice band
  ctx.fillRect(0, 240, 512, 24);
  hctx.fillRect(0, 240, 512, 24);
  rctx.fillRect(0, 240, 512, 24);
  ctx.fillStyle = '#a8131d';
  ctx.fillRect(0, 264, 512, 6);

  // Helper to draw gabled windows with lit night interior glow in emissive map
  const drawGabledWindow = (cx: number, topY: number, litMode: 'warm' | 'cool' | 'dim') => {
    const ww = 128;
    const wh = 104;
    const wx = cx - ww * 0.5;
    const wy = topY + 46;

    // Triangular red pediment hood
    const drawTri = (target: CanvasRenderingContext2D, style: string, padX: number, topOff: number) => {
      target.fillStyle = style;
      target.beginPath();
      target.moveTo(cx, topY + topOff);
      target.lineTo(wx - padX, wy + 2);
      target.lineTo(wx + ww + padX, wy + 2);
      target.closePath();
      target.fill();
    };
    drawTri(ctx, '#d91e2a', 22, -4);
    drawTri(hctx, '#f2f2f2', 22, -4);
    drawTri(rctx, '#6e6e6e', 22, -4);

    // Inner white gable triangle
    drawTri(ctx, '#f4f6f9', 4, 12);
    drawTri(hctx, '#b0b0b0', 4, 12);

    // Tiny crimson accent bar
    ctx.fillStyle = '#d91e2a';
    ctx.fillRect(cx - 10, topY + 26, 20, 8);

    // Recessed window glass pane (smooth low roughness = glossy night reflection!)
    ctx.fillStyle = '#182b42';
    ctx.fillRect(wx, wy, ww, wh);
    hctx.fillStyle = '#202020';
    hctx.fillRect(wx, wy, ww, wh);
    rctx.fillStyle = '#161616'; // ultra-smooth glass ~0.09 roughness!
    rctx.fillRect(wx, wy, ww, wh);

    // Subtle interior light gradient on albedo + vibrant EMISSIVE map!
    if (litMode !== 'dim') {
      const eGrad = ectx.createLinearGradient(wx, wy, wx, wy + wh);
      if (litMode === 'warm') {
        eGrad.addColorStop(0, '#ffd485');
        eGrad.addColorStop(0.65, '#f59e0b');
        eGrad.addColorStop(1, '#92400e');
      } else {
        eGrad.addColorStop(0, '#c7ecff');
        eGrad.addColorStop(0.65, '#60a5fa');
        eGrad.addColorStop(1, '#1e3a8a');
      }
      ectx.fillStyle = eGrad;
      ectx.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);

      // Subtle silhouette of chalkboard / ceiling tube light inside classroom
      ectx.fillStyle = 'rgba(10,14,24,0.32)';
      ectx.fillRect(wx + 12, wy + wh - 24, 34, 24);
      ectx.fillRect(wx + 76, wy + wh - 28, 38, 28);
      ectx.fillStyle = 'rgba(255,255,255,0.65)';
      ectx.fillRect(wx + 24, wy + 12, ww - 48, 8);

      // Faint warm wash on albedo too
      ctx.fillStyle = litMode === 'warm' ? 'rgba(255,214,133,0.38)' : 'rgba(165,220,255,0.32)';
      ctx.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);
    }

    // White mullions (block emission!)
    ctx.fillStyle = '#e5e9f0';
    ctx.fillRect(cx - 3, wy, 6, wh);
    ctx.fillRect(wx, wy + wh * 0.52, ww, 5);
    hctx.fillStyle = '#c8c8c8';
    hctx.fillRect(cx - 3, wy, 6, wh);
    hctx.fillRect(wx, wy + wh * 0.52, ww, 5);
    ectx.fillStyle = '#000000';
    ectx.fillRect(cx - 4, wy, 8, wh);
    ectx.fillRect(wx, wy + wh * 0.52 - 1, ww, 7);

    // Crimson window sill
    ctx.fillStyle = '#d91e2a';
    ctx.fillRect(wx - 12, wy + wh, ww + 24, 12);
    hctx.fillStyle = '#f5f5f5';
    hctx.fillRect(wx - 12, wy + wh, ww + 24, 12);
    rctx.fillStyle = '#686868';
    rctx.fillRect(wx - 12, wy + wh, ww + 24, 12);
  };

  drawGabledWindow(133, 38, 'warm');
  drawGabledWindow(378, 38, 'cool');
  drawGabledWindow(133, 294, 'dim');
  drawGabledWindow(378, 294, 'warm');

  return { albedo: c, height: hc, rough: rc, emissive: ec };
}

function createParapetSet(): { albedo: HTMLCanvasElement; height: HTMLCanvasElement } {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = 512;
  hc.height = 128;
  const hctx = hc.getContext('2d')!;

  ctx.fillStyle = '#f4f6f9';
  ctx.fillRect(0, 0, 512, 128);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 512, 128);

  ctx.fillStyle = '#d91e2a';
  ctx.fillRect(0, 0, 512, 18);
  ctx.fillRect(0, 108, 512, 20);
  hctx.fillStyle = '#e8e8e8';
  hctx.fillRect(0, 0, 512, 18);
  hctx.fillRect(0, 108, 512, 20);

  for (let x = 24; x < 512; x += 64) {
    ctx.strokeStyle = '#d91e2a';
    ctx.lineWidth = 4;
    ctx.strokeRect(x, 34, 24, 56);
    ctx.fillStyle = '#dce2ec';
    ctx.fillRect(x + 2, 36, 20, 52);

    hctx.fillStyle = '#252525';
    hctx.fillRect(x + 2, 36, 20, 52);
  }
  return { albedo: c, height: hc };
}

function createOuterWallSet(): {
  albedo: HTMLCanvasElement;
  height: HTMLCanvasElement;
  rough: HTMLCanvasElement;
} {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = 512;
  hc.height = 512;
  const hctx = hc.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = 512;
  rc.height = 512;
  const rctx = rc.getContext('2d')!;

  ctx.fillStyle = '#f1f4f8';
  ctx.fillRect(0, 0, 512, 512);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 512, 512);
  rctx.fillStyle = '#dfdfdf';
  rctx.fillRect(0, 0, 512, 512);

  ctx.fillStyle = '#d91e2a';
  hctx.fillStyle = '#ececec';
  rctx.fillStyle = '#757575';
  ctx.fillRect(0, 0, 512, 36);
  hctx.fillRect(0, 0, 512, 36);
  rctx.fillRect(0, 0, 512, 36);
  ctx.fillRect(0, 390, 512, 122);
  hctx.fillRect(0, 390, 512, 122);
  rctx.fillRect(0, 390, 512, 122);

  [0, 246, 492].forEach((px) => {
    ctx.fillRect(px, 0, 20, 512);
    hctx.fillRect(px, 0, 20, 512);
    rctx.fillRect(px, 0, 20, 512);
  });

  ctx.strokeStyle = 'rgba(217,30,42,0.58)';
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 72, 170, 280);
  ctx.strokeRect(294, 72, 170, 280);
  hctx.fillStyle = '#484848';
  hctx.fillRect(52, 76, 162, 272);
  hctx.fillRect(298, 76, 162, 272);

  return { albedo: c, height: hc, rough: rc };
}

// Polished indoor marble tile checkerboard with crisp grout normal & low-roughness sheen!
function createFloorTileSet(): {
  albedo: HTMLCanvasElement;
  height: HTMLCanvasElement;
  rough: HTMLCanvasElement;
} {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = 512;
  hc.height = 512;
  const hctx = hc.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = 512;
  rc.height = 512;
  const rctx = rc.getContext('2d')!;

  const cells = 4;
  const size = 512 / cells;
  for (let r = 0; r < cells; r++) {
    for (let col = 0; col < cells; col++) {
      const dark = (r + col) % 2 === 0;
      const x = col * size;
      const y = r * size;
      ctx.fillStyle = dark ? '#cfd6e2' : '#eef2f7';
      ctx.fillRect(x, y, size, size);

      // Subtle marble vein lines
      ctx.strokeStyle = dark ? 'rgba(90,104,126,0.16)' : 'rgba(140,155,178,0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 8, y + hash2(col, r, 7) * size);
      ctx.quadraticCurveTo(x + size * 0.5, y + hash2(r, col, 9) * size, x + size - 8, y + hash2(col, r, 11) * size);
      ctx.stroke();

      // Grout recession in heightmap & matte grout in roughness map
      hctx.fillStyle = '#c8c8c8';
      hctx.fillRect(x + 3, y + 3, size - 6, size - 6);
      hctx.strokeStyle = '#202020';
      hctx.lineWidth = 5;
      hctx.strokeRect(x + 2, y + 2, size - 4, size - 4);

      rctx.fillStyle = dark ? '#343434' : '#4a4a4a'; // polished marble reflection!
      rctx.fillRect(x + 3, y + 3, size - 6, size - 6);
      rctx.strokeStyle = '#e8e8e8'; // rough grout
      rctx.lineWidth = 5;
      rctx.strokeRect(x + 2, y + 2, size - 4, size - 4);

      ctx.strokeStyle = 'rgba(90,102,120,0.42)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 2, y + 2, size - 4, size - 4);
    }
  }
  return { albedo: c, height: hc, rough: rc };
}

// Wet-after-rain courtyard pavers with shiny puddle patches in roughness map!
function createCourtyardSet(): {
  albedo: HTMLCanvasElement;
  height: HTMLCanvasElement;
  rough: HTMLCanvasElement;
} {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = 512;
  hc.height = 512;
  const hctx = hc.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = 512;
  rc.height = 512;
  const rctx = rc.getContext('2d')!;

  ctx.fillStyle = '#aeb8c6';
  ctx.fillRect(0, 0, 512, 512);
  hctx.fillStyle = '#a0a0a0';
  hctx.fillRect(0, 0, 512, 512);
  rctx.fillStyle = '#b4b4b4';
  rctx.fillRect(0, 0, 512, 512);

  // Subtle wet puddle patches (dark sheen + mirror-low roughness!)
  for (let i = 0; i < 6; i++) {
    const px = hash2(i, 21, 5) * 512;
    const py = hash2(i, 33, 5) * 512;
    const rad = 55 + hash2(i, 44, 5) * 95;
    const rGrad = rctx.createRadialGradient(px, py, rad * 0.2, px, py, rad);
    rGrad.addColorStop(0, '#141414'); // glossy wet puddle ~0.08 roughness!
    rGrad.addColorStop(0.65, '#3a3a3a');
    rGrad.addColorStop(1, 'rgba(180,180,180,0)');
    rctx.fillStyle = rGrad;
    rctx.fillRect(0, 0, 512, 512);

    const aGrad = ctx.createRadialGradient(px, py, rad * 0.2, px, py, rad);
    aGrad.addColorStop(0, 'rgba(40,56,82,0.28)');
    aGrad.addColorStop(1, 'rgba(40,56,82,0)');
    ctx.fillStyle = aGrad;
    ctx.fillRect(0, 0, 512, 512);
  }

  // Interlocking paver joints
  ctx.strokeStyle = 'rgba(65,78,96,0.34)';
  ctx.lineWidth = 2;
  hctx.strokeStyle = '#303030';
  hctx.lineWidth = 4;
  for (let i = 0; i <= 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();

    hctx.beginPath();
    hctx.moveTo(i, 0);
    hctx.lineTo(i, 512);
    hctx.stroke();
    hctx.beginPath();
    hctx.moveTo(0, i);
    hctx.lineTo(512, i);
    hctx.stroke();
  }

  for (let i = 0; i < 1600; i++) {
    const x = hash2(i, 1, 99) * 512;
    const y = hash2(i, 2, 99) * 512;
    ctx.fillStyle = hash2(i, 3, 99) > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(30,45,65,0.08)';
    ctx.fillRect(x, y, 2.5, 2.5);
  }

  return { albedo: c, height: hc, rough: rc };
}

// Backlit Main Gate Signboard with crisp glowing emissive map!
function createMainSignSet(): { albedo: HTMLCanvasElement; emissive: HTMLCanvasElement } {
  const draw = (isEmissive: boolean): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const ctx = c.getContext('2d')!;

    ctx.fillStyle = isEmissive ? '#241820' : '#f8fafc';
    ctx.fillRect(0, 0, 1024, 256);

    ctx.fillStyle = isEmissive ? '#ff2a3c' : '#d91e2a';
    ctx.fillRect(0, 174, 1024, 82);
    ctx.strokeStyle = isEmissive ? '#ff3a4c' : '#d91e2a';
    ctx.lineWidth = 18;
    ctx.strokeRect(9, 9, 1006, 238);

    const drawEmblem = (cx: number) => {
      ctx.strokeStyle = isEmissive ? '#ff3a4c' : '#d91e2a';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(cx, 96, 36, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = isEmissive ? '#ffccd2' : '#d91e2a';
      ctx.beginPath();
      ctx.arc(cx, 96, 13, 0, Math.PI * 2);
      ctx.fill();
    };
    drawEmblem(96);
    drawEmblem(928);

    ctx.fillStyle = isEmissive ? '#ffffff' : '#b9121d';
    ctx.font = '800 92px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HUS HUS HUS !', 512, 86);

    ctx.fillStyle = isEmissive ? '#fde047' : '#334155';
    ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('FICTIONAL SCHOOL PARODY  ·  BUNK & EXPLORE', 512, 146);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 30px "Barlow Condensed", sans-serif';
    ctx.fillText('NO ESCAPE ZONE  ·  COLLECT 3 KEYS TO OPEN GATE', 512, 214);
    return c;
  };
  return { albedo: draw(false), emissive: draw(true) };
}

function createChalkboardCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#1b382b';
  ctx.fillRect(0, 0, 1024, 512);

  const grad = ctx.createRadialGradient(512, 256, 50, 512, 256, 500);
  grad.addColorStop(0, 'rgba(255,255,255,0.09)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  ctx.strokeStyle = '#d91e2a';
  ctx.lineWidth = 26;
  ctx.strokeRect(13, 13, 998, 486);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.font = '700 56px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('HUS HUS HUS ! — CLASS 10-B', 512, 108);

  ctx.textAlign = 'left';
  ctx.font = '600 36px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#fde047';
  ctx.fillText('1. Homework: 100 Pages (Tomorrow!)', 92, 198);
  ctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
  ctx.fillText('2. Mobile / Tiffin noise = CONFISCATED', 92, 265);
  ctx.fillText('3. Umakant Sir is patrolling Campus Gate...', 92, 332);

  ctx.fillStyle = '#fb7185';
  ctx.font = '800 46px "Barlow Condensed", sans-serif';
  ctx.fillText('TIP: PRESS E ON DOORS TO OPEN / CLOSE!', 92, 420);

  return c;
}

function createNoticeBoardCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#e8edf3';
  ctx.fillRect(0, 0, 512, 320);

  ctx.strokeStyle = '#d91e2a';
  ctx.lineWidth = 16;
  ctx.strokeRect(8, 8, 496, 304);

  const drawPaper = (x: number, y: number, w: number, h: number, tilt: number, bg: string, title: string, line: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.fillStyle = bg;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 2;
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#d91e2a';
    ctx.beginPath();
    ctx.arc(0, -h / 2 + 12, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b9121d';
    ctx.font = '800 22px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, 0, -10);
    ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#1e293b';
    ctx.fillText(line, 0, 22);
    ctx.restore();
  };

  drawPaper(135, 165, 170, 190, -0.05, '#ffffff', 'MOST WANTED', 'Bunkers in Cell 4B');
  drawPaper(365, 160, 185, 175, 0.04, '#fef3c7', 'SAMOSA FEST', 'Samosa only ₹10');
  drawPaper(255, 86, 155, 76, -0.02, '#ffe4e6', 'PARODY RULE', 'Call Parents!');
  return c;
}

function createRoomSignCanvas(text: string, bg: string, fg: string, border?: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = border ?? fg;
  ctx.lineWidth = 10;
  ctx.strokeRect(6, 6, 500, 116);
  ctx.fillStyle = fg;
  ctx.font = '800 56px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);
  return c;
}

function createWoodSet(): {
  albedo: HTMLCanvasElement;
  height: HTMLCanvasElement;
  rough: HTMLCanvasElement;
} {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = 256;
  hc.height = 256;
  const hctx = hc.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = 256;
  rc.height = 256;
  const rctx = rc.getContext('2d')!;

  ctx.fillStyle = '#8b5e3c';
  ctx.fillRect(0, 0, 256, 256);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 256, 256);
  rctx.fillStyle = '#909090';
  rctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 120; i++) {
    const y = hash2(i, 4, 21) * 256;
    const h = 1.5 + hash2(i, 5, 21) * 4;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(55,32,14,0.2)' : 'rgba(180,130,85,0.16)';
    ctx.fillRect(0, y, 256, h);
    hctx.fillStyle = i % 2 === 0 ? '#626262' : '#9c9c9c';
    hctx.fillRect(0, y, 256, h);
    rctx.fillStyle = i % 2 === 0 ? '#b2b2b2' : '#707070';
    rctx.fillRect(0, y, 256, h);
  }
  return { albedo: c, height: hc, rough: rc };
}

function createLockerSet(): {
  albedo: HTMLCanvasElement;
  height: HTMLCanvasElement;
  rough: HTMLCanvasElement;
} {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = 256;
  hc.height = 512;
  const hctx = hc.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = 256;
  rc.height = 512;
  const rctx = rc.getContext('2d')!;

  ctx.fillStyle = '#dce2ec';
  ctx.fillRect(0, 0, 256, 512);
  hctx.fillStyle = '#909090';
  hctx.fillRect(0, 0, 256, 512);
  rctx.fillStyle = '#606060'; // brushed steel ~0.38 roughness
  rctx.fillRect(0, 0, 256, 512);

  // Subtle horizontal brushed-metal lines
  for (let i = 0; i < 180; i++) {
    const y = hash2(i, 7, 55) * 512;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, y, 256, 1.5);
    rctx.fillStyle = i % 2 === 0 ? '#525252' : '#727272';
    rctx.fillRect(0, y, 256, 1.5);
  }

  ctx.strokeStyle = '#d91e2a';
  ctx.lineWidth = 12;
  ctx.strokeRect(10, 10, 236, 492);
  hctx.strokeStyle = '#e0e0e0';
  hctx.lineWidth = 12;
  hctx.strokeRect(10, 10, 236, 492);

  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(125, 16, 6, 480);
  hctx.fillStyle = '#202020';
  hctx.fillRect(125, 16, 6, 480);

  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = '#334155';
    ctx.fillRect(36, 44 + i * 16, 68, 7);
    ctx.fillRect(152, 44 + i * 16, 68, 7);
    hctx.fillStyle = '#181818';
    hctx.fillRect(36, 44 + i * 16, 68, 7);
    hctx.fillRect(152, 44 + i * 16, 68, 7);
  }

  ctx.fillStyle = '#d91e2a';
  ctx.fillRect(54, 415, 148, 42);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 24px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ALMIRAH  ·  HIDE', 128, 437);

  return { albedo: c, height: hc, rough: rc };
}

function createContactShadowCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.52)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.2)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return c;
}

function createParticleGlowCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return c;
}

function createParticleSteamCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(255,248,236,0.65)');
  grad.addColorStop(0.45, 'rgba(235,235,240,0.28)');
  grad.addColorStop(1, 'rgba(220,220,230,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return c;
}

export function createTextureLibrary(anisotropy: number): TextureLibrary {
  const swSet = createSchoolWallSet();
  const ufSet = createUpperFacadeSet();
  const ppSet = createParapetSet();
  const owSet = createOuterWallSet();
  const ftSet = createFloorTileSet();
  const cySet = createCourtyardSet();
  const wdSet = createWoodSet();
  const lkSet = createLockerSet();
  const msSet = createMainSignSet();

  // Albedo (sRGB)
  const schoolWall = finalizeTexture(swSet.albedo, anisotropy, 1, 1, true);
  const upperFacade = finalizeTexture(ufSet.albedo, anisotropy, 4, 1, true);
  const parapetWall = finalizeTexture(ppSet.albedo, anisotropy, 6, 1, true);
  const outerWall = finalizeTexture(owSet.albedo, anisotropy, 4, 1, true);
  const floorTile = finalizeTexture(ftSet.albedo, anisotropy, 12, 12, true);
  const courtyard = finalizeTexture(cySet.albedo, anisotropy, 8, 8, true);
  const chalkboard = finalizeTexture(createChalkboardCanvas(), anisotropy);
  const noticeBoard = finalizeTexture(createNoticeBoardCanvas(), anisotropy);
  const mainSign = finalizeTexture(msSet.albedo, anisotropy);
  const woodDesk = finalizeTexture(wdSet.albedo, anisotropy, 1, 1, true);
  const lockerMetal = finalizeTexture(lkSet.albedo, anisotropy);
  const principalPlate = finalizeTexture(createRoomSignCanvas('PRINCIPAL', '#ffffff', '#d91e2a', '#d91e2a'), anisotropy);
  const contactShadow = finalizeTexture(createContactShadowCanvas(), 1);

  // Normal maps (Linear / NoColorSpace)
  const schoolWallNormal = finalizeTexture(buildNormalCanvas(swSet.height, 2.0), anisotropy, 1, 1, false);
  const upperFacadeNormal = finalizeTexture(buildNormalCanvas(ufSet.height, 3.0), anisotropy, 4, 1, false);
  const parapetNormal = finalizeTexture(buildNormalCanvas(ppSet.height, 2.6), anisotropy, 6, 1, false);
  const outerWallNormal = finalizeTexture(buildNormalCanvas(owSet.height, 2.4), anisotropy, 4, 1, false);
  const floorTileNormal = finalizeTexture(buildNormalCanvas(ftSet.height, 2.5), anisotropy, 12, 12, false);
  const courtyardNormal = finalizeTexture(buildNormalCanvas(cySet.height, 2.4), anisotropy, 8, 8, false);
  const woodDeskNormal = finalizeTexture(buildNormalCanvas(wdSet.height, 2.0), anisotropy, 1, 1, false);
  const lockerNormal = finalizeTexture(buildNormalCanvas(lkSet.height, 2.6), anisotropy, 1, 1, false);

  // Roughness maps (Linear / NoColorSpace)
  const schoolWallRough = finalizeTexture(swSet.rough, anisotropy, 1, 1, false);
  const upperFacadeRough = finalizeTexture(ufSet.rough, anisotropy, 4, 1, false);
  const outerWallRough = finalizeTexture(owSet.rough, anisotropy, 4, 1, false);
  const floorTileRough = finalizeTexture(ftSet.rough, anisotropy, 12, 12, false);
  const courtyardRough = finalizeTexture(cySet.rough, anisotropy, 8, 8, false);
  const woodDeskRough = finalizeTexture(wdSet.rough, anisotropy, 1, 1, false);
  const lockerRough = finalizeTexture(lkSet.rough, anisotropy, 1, 1, false);

  // Emissive maps (sRGB)
  const upperFacadeEmissive = finalizeTexture(ufSet.emissive, anisotropy, 4, 1, true);
  const mainSignEmissive = finalizeTexture(msSet.emissive, anisotropy, 1, 1, true);

  // Particle sprites
  const particleGlow = finalizeTexture(createParticleGlowCanvas(), 1, 1, 1, true);
  const particleSteam = finalizeTexture(createParticleSteamCanvas(), 1, 1, 1, true);

  // Room header signs
  const signDetention = finalizeTexture(createRoomSignCanvas('CLASS 6-A · BACKBENCH', '#d91e2a', '#ffffff', '#fde047'), anisotropy);
  const signCell4A = finalizeTexture(createRoomSignCanvas('CLASS 7-B', '#d91e2a', '#ffffff', '#ffffff'), anisotropy);
  const signClass8A = finalizeTexture(createRoomSignCanvas('CLASS 8-A', '#ffffff', '#b9121d', '#d91e2a'), anisotropy);
  const signClass9B = finalizeTexture(createRoomSignCanvas('CLASS 9-B', '#ffffff', '#b9121d', '#d91e2a'), anisotropy);
  const signClass = finalizeTexture(createRoomSignCanvas('CLASS 10-B', '#ffffff', '#b9121d', '#d91e2a'), anisotropy);
  const signClass11A = finalizeTexture(createRoomSignCanvas('CLASS 11-A', '#ffffff', '#b9121d', '#d91e2a'), anisotropy);
  const signClass12B = finalizeTexture(createRoomSignCanvas('CLASS 12-B', '#ffffff', '#b9121d', '#d91e2a'), anisotropy);
  const signComputerLab = finalizeTexture(createRoomSignCanvas('COMPUTER LAB', '#1e293b', '#fde047', '#d91e2a'), anisotropy);
  const signLibrary = finalizeTexture(createRoomSignCanvas('LIBRARY', '#ffffff', '#b9121d', '#d91e2a'), anisotropy);
  const signStaffRoom = finalizeTexture(createRoomSignCanvas('STAFF ROOM', '#d91e2a', '#ffffff', '#ffffff'), anisotropy);
  const signCanteen = finalizeTexture(createRoomSignCanvas('INDOOR CANTEEN · SAMOSA', '#d91e2a', '#fef08a', '#ffffff'), anisotropy);
  const signPrincipal = finalizeTexture(createRoomSignCanvas('PRINCIPAL OFFICE', '#ffffff', '#b9121d', '#d91e2a'), anisotropy);
  const signLeftGali = finalizeTexture(createRoomSignCanvas('← LEFT GALI · 10-B · LIBRARY', '#0f172a', '#fde047', '#d91e2a'), anisotropy);
  const signRightGali = finalizeTexture(createRoomSignCanvas('RIGHT GALI · CANTEEN · 12-B →', '#0f172a', '#fde047', '#d91e2a'), anisotropy);
  const signSchoolEntrance = finalizeTexture(createRoomSignCanvas('SCHOOL ENTRANCE', '#d91e2a', '#ffffff', '#fde047'), anisotropy);
  const signFeesCounter = finalizeTexture(createRoomSignCanvas('FEES COUNTER', '#0f172a', '#fde047', '#f59e0b'), anisotropy);
  const signClass10A = finalizeTexture(createRoomSignCanvas('CLASS 10-A', '#ffffff', '#b9121d', '#d91e2a'), anisotropy);
  const signClass10B = finalizeTexture(createRoomSignCanvas('CLASS 10-B', '#d91e2a', '#ffffff', '#fde047'), anisotropy);
  const signClass10C = finalizeTexture(createRoomSignCanvas('CLASS 10-C', '#ffffff', '#b9121d', '#d91e2a'), anisotropy);
  const signClass12A = finalizeTexture(createRoomSignCanvas('CLASS 12-A', '#ffffff', '#1d4ed8', '#3b82f6'), anisotropy);
  const signClass12A1 = finalizeTexture(createRoomSignCanvas('CLASS 12-A1', '#ffffff', '#1d4ed8', '#3b82f6'), anisotropy);
  const signClass12B1 = finalizeTexture(createRoomSignCanvas('CLASS 12-B1', '#ffffff', '#1d4ed8', '#3b82f6'), anisotropy);
  const signClass12C = finalizeTexture(createRoomSignCanvas('CLASS 12-C', '#1d4ed8', '#ffffff', '#fde047'), anisotropy);
  const signClass12D = finalizeTexture(createRoomSignCanvas('CLASS 12-D', '#ffffff', '#1d4ed8', '#3b82f6'), anisotropy);
  const signBoysWashroom = finalizeTexture(createRoomSignCanvas('BOYS WASHROOM', '#0c4a6e', '#e0f2fe', '#38bdf8'), anisotropy);
  const signGirlsWashroom = finalizeTexture(createRoomSignCanvas('GIRLS WASHROOM', '#831843', '#fce7f3', '#f472b6'), anisotropy);
  const signSideEntrance = finalizeTexture(createRoomSignCanvas('ENTRANCE', '#0f172a', '#fde047', '#d91e2a'), anisotropy);
  const signCampus = finalizeTexture(createRoomSignCanvas('CENTRAL CAMPUS', '#1e293b', '#fde047', '#d91e2a'), anisotropy);

  const all: THREE.Texture[] = [
    schoolWall, upperFacade, parapetWall, outerWall, floorTile, courtyard, chalkboard, noticeBoard,
    mainSign, woodDesk, lockerMetal, principalPlate, contactShadow,
    schoolWallNormal, upperFacadeNormal, parapetNormal, outerWallNormal, floorTileNormal, courtyardNormal,
    woodDeskNormal, lockerNormal,
    schoolWallRough, upperFacadeRough, outerWallRough, floorTileRough, courtyardRough, woodDeskRough, lockerRough,
    upperFacadeEmissive, mainSignEmissive,
    particleGlow, particleSteam,
    signDetention, signCell4A, signClass8A, signClass9B, signClass, signClass11A, signClass12B,
    signComputerLab, signLibrary, signStaffRoom, signCanteen, signPrincipal,
    signLeftGali, signRightGali, signSchoolEntrance,
    signFeesCounter, signClass10A, signClass10B, signClass10C,
    signClass12A, signClass12A1, signClass12B1, signClass12C, signClass12D,
    signBoysWashroom, signGirlsWashroom, signSideEntrance, signCampus,
  ];

  return {
    schoolWall, upperFacade, parapetWall, outerWall, floorTile, courtyard, chalkboard, noticeBoard,
    mainSign, woodDesk, lockerMetal, principalPlate, contactShadow,
    schoolWallNormal, upperFacadeNormal, parapetNormal, outerWallNormal, floorTileNormal, courtyardNormal,
    woodDeskNormal, lockerNormal,
    schoolWallRough, upperFacadeRough, outerWallRough, floorTileRough, courtyardRough, woodDeskRough, lockerRough,
    upperFacadeEmissive, mainSignEmissive,
    particleGlow, particleSteam,
    signDetention, signCell4A, signClass8A, signClass9B, signClass, signClass11A, signClass12B,
    signComputerLab, signLibrary, signStaffRoom, signCanteen, signPrincipal,
    signLeftGali, signRightGali, signSchoolEntrance,
    signFeesCounter, signClass10A, signClass10B, signClass10C,
    signClass12A, signClass12A1, signClass12B1, signClass12C, signClass12D,
    signBoysWashroom, signGirlsWashroom, signSideEntrance, signCampus,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
