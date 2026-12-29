import { SFX } from '../audio.js';
import {
  appRoot,
  pixoPopover,
  welcomeCubeCanvas,
  welcomeCubeWrap,
  welcomeOverlay,
  welcomePlayBtn,
  welcomePlayFlood
} from '../dom.js';
import { state } from '../state.js';
import { savePrefsNow } from '../storage.js';
import { startPixoTour } from './pixo.js';
import { updateAudioUI, updateTopUI } from './topbar.js';
import { clamp, normalizeWheelDelta } from '../utils.js';

/* =========================================================================
   SPRITELAB MINIMAL START SCREEN + INTERACTIVE 3D FAVICON CUBE
   - Pixel-perfect 64x64 software-rasterized 3D translucent orange glass cube
     matching spritelab_favicon.png's exact 5-color palette & internal back edges.
   - Playful tactile 3D title physics: drag to spin/fling in 3D,
     elastic rubber-band tug, click/poke squash-hop + crystal pixel sparks,
     double-click barrel roll, wheel flick, subtle hover lean.
   - Switch-2-inspired boot-out choreography & full-screen PLAY button expansion
     flood fading smoothly into the live viewport + building out UI chrome.
   - Zero music on Start Screen; quiet TOUCH THE ambient starts only on PLAY.
   ========================================================================= */

// Exact spritelab_favicon.png 5-color translucent orange palette (RGB)
const PAL_TIERS = [
  [251, 157, 94],  // 0: #FB9D5E (luminous peach-orange top face)
  [223, 113, 38],  // 1: #DF7126 (vibrant SPRITELAB orange front face)
  [162, 69, 5],    // 2: #A24505 (deep burnt-amber right face)
  [119, 49, 0]     // 3: #773100 (deep shadow amber)
];

// Exact one-shade-darker internal refraction colors seen through translucent front faces
const INNER_EDGE_TIERS = [
  [223, 113, 38],  // behind Tier 0 (#FB9D5E) -> #DF7126
  [162, 69, 5],    // behind Tier 1 (#DF7126) -> #A24505
  [119, 49, 0],    // behind Tier 2 (#A24505) -> #773100
  [77, 30, 0]      // behind Tier 3 (#773100) -> #4D1E00
];

const SPEC_GLINT = [255, 212, 174]; // Crisp top-left translucent crystal glint

// Unit cube [-1, 1]^3 geometry (right-handed: +X right, +Y up, +Z toward viewer)
const CUBE_VERTS = [
  [-1, -1, -1], // 0: back-bottom-left
  [ 1, -1, -1], // 1: back-bottom-right
  [ 1,  1, -1], // 2: back-top-right
  [-1,  1, -1], // 3: back-top-left
  [-1, -1,  1], // 4: front-bottom-left
  [ 1, -1,  1], // 5: front-bottom-right
  [ 1,  1,  1], // 6: front-top-right
  [-1,  1,  1]  // 7: front-top-left
];

// 6 quad faces with CCW outward winding
const CUBE_FACES = [
  { v: [4, 5, 6, 7], n: [ 0,  0,  1] }, // 0: Front (+Z)
  { v: [1, 0, 3, 2], n: [ 0,  0, -1] }, // 1: Back (-Z)
  { v: [7, 6, 2, 3], n: [ 0,  1,  0] }, // 2: Top (+Y)
  { v: [0, 1, 5, 4], n: [ 0, -1,  0] }, // 3: Bottom (-Y)
  { v: [5, 1, 2, 6], n: [ 1,  0,  0] }, // 4: Right (+X)
  { v: [0, 4, 7, 3], n: [-1,  0,  0] }  // 5: Left (-X)
];

// 12 edges with their 2 adjacent face indices [vA, vB, faceA, faceB]
const CUBE_EDGES = [
  [4, 5, 0, 3], [5, 6, 0, 4], [6, 7, 0, 2], [7, 4, 0, 5],
  [0, 1, 1, 3], [1, 2, 1, 4], [2, 3, 1, 2], [3, 0, 1, 5],
  [0, 4, 3, 5], [1, 5, 3, 4], [2, 6, 2, 4], [3, 7, 2, 5]
];

// Top-front-left studio key light matching spritelab_favicon.png face luminance
const LIGHT_DIR = (() => {
  const x = -0.46;
  const y = 0.74;
  const z = 0.49;
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
})();

// --- Fast Unit Quaternion Math (Zero Gimbal Lock) ---
function qFromAxisAngle(ax, ay, az, rad) {
  const half = rad * 0.5;
  const s = Math.sin(half);
  return [Math.cos(half), ax * s, ay * s, az * s];
}

function qMul(a, b) {
  const aw = a[0], ax = a[1], ay = a[2], az = a[3];
  const bw = b[0], bx = b[1], by = b[2], bz = b[3];
  return [
    aw * bw - ax * bx - ay * by - az * bz,
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw
  ];
}

function qNormalize(q) {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  q[0] /= len;
  q[1] /= len;
  q[2] /= len;
  q[3] /= len;
  return q;
}

function qSlerpStep(from, to, t) {
  let dot = from[0] * to[0] + from[1] * to[1] + from[2] * to[2] + from[3] * to[3];
  let tw = to[0], tx = to[1], ty = to[2], tz = to[3];
  if (dot < 0) {
    dot = -dot;
    tw = -tw; tx = -tx; ty = -ty; tz = -tz;
  }
  const out = [
    from[0] + (tw - from[0]) * t,
    from[1] + (tx - from[1]) * t,
    from[2] + (ty - from[2]) * t,
    from[3] + (tz - from[3]) * t
  ];
  return qNormalize(out);
}

function qRotateVec(q, v) {
  const w = q[0], qx = q[1], qy = q[2], qz = q[3];
  const vx = v[0], vy = v[1], vz = v[2];
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + w * tx + (qy * tz - qz * ty),
    vy + w * ty + (qz * tx - qx * tz),
    vz + w * tz + (qx * ty - qy * tx)
  ];
}

// Iconic spritelab_favicon.png resting orientation (Top #FB9D5E, Front #DF7126, Right #A24505)
const HOME_Q = qNormalize(
  qMul(
    qFromAxisAngle(1, 0, 0, 0.36),
    qFromAxisAngle(0, 1, 0, -0.38)
  )
);

// --- 160x160 Pixel-Art Subdivided Soft-Body Rasterizer (curved rubber-glass deformation, zero clipping) ---
const CW = 160;
const CH = 160;
const CX = 80;
const CY = 80;
const SHADOW_Y = 105.5;
const SUBDIV = 6; // 6x6 micro-quads per face -> smooth curved hourglass necking & jello ripples
const GRID_N = SUBDIV + 1;

// Precomputed 3D face grid points [face][iy * GRID_N + ix] = [x, y, z]
const FACE_GRID_3D = CUBE_FACES.map(face => {
  const p0 = CUBE_VERTS[face.v[0]];
  const p1 = CUBE_VERTS[face.v[1]];
  const p2 = CUBE_VERTS[face.v[2]];
  const p3 = CUBE_VERTS[face.v[3]];
  const pts = [];
  for (let iy = 0; iy < GRID_N; iy++) {
    const v = iy / SUBDIV;
    for (let ix = 0; ix < GRID_N; ix++) {
      const u = ix / SUBDIV;
      const w0 = (1 - u) * (1 - v);
      const w1 = u * (1 - v);
      const w2 = u * v;
      const w3 = (1 - u) * v;
      pts.push([
        p0[0] * w0 + p1[0] * w1 + p2[0] * w2 + p3[0] * w3,
        p0[1] * w0 + p1[1] * w1 + p2[1] * w2 + p3[1] * w3,
        p0[2] * w0 + p1[2] * w1 + p2[2] * w2 + p3[2] * w3
      ]);
    }
  }
  return pts;
});

// Precomputed 3D edge polyline points [edge][i] = [x, y, z] (matches face grid boundary 100%)
const EDGE_PTS_3D = CUBE_EDGES.map(edge => {
  const a = CUBE_VERTS[edge[0]];
  const b = CUBE_VERTS[edge[1]];
  const pts = [];
  for (let i = 0; i < GRID_N; i++) {
    const t = i / SUBDIV;
    pts.push([
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t
    ]);
  }
  return pts;
});

const frontTierBuf = new Uint8Array(CW * CH);
const faceStampBuf = new Uint16Array(CW * CH);
let curStampId = 1;
const projPts = Array.from({ length: 8 }, () => [0, 0, 0]);
const faceProjX = Array.from({ length: 6 }, () => new Float32Array(GRID_N * GRID_N));
const faceProjY = Array.from({ length: 6 }, () => new Float32Array(GRID_N * GRID_N));
const edgeProjX = Array.from({ length: 12 }, () => new Float32Array(GRID_N));
const edgeProjY = Array.from({ length: 12 }, () => new Float32Array(GRID_N));
const faceFront = new Uint8Array(6);
const faceTier = new Uint8Array(6);
const scanXs = new Float32Array(8);
const _deformOut = [0, 0, 0];
const STRETCH_NOTCHES = [0.22, 0.46, 0.70, 0.88];

let cubeCtx = null;
let cubeImgData = null;
let cubeBuf = null;
let cubeRafId = 0;
let lastCubeTime = 0;
let isLaunching = false;
const bootTimers = [];

const cube = {
  q: HOME_Q.slice(),
  angVelX: 0,
  angVelY: 0,
  angVelZ: 0,
  // Interactive drag, grab anchor & elastic rubber-band tether
  dragging: false,
  pointerId: null,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  grabOffNx: 0,
  grabOffNy: 0,
  dragDist: 0,
  pullX: 0,
  pullY: 0,
  pullVelX: 0,
  pullVelY: 0,
  targetPullX: 0,
  targetPullY: 0,
  // 3D directional elastic stretch + curved hourglass necking + bend + jello wave springs
  stretchX: 0,
  stretchY: 0,
  stretchVelX: 0,
  stretchVelY: 0,
  targetStretchX: 0,
  targetStretchY: 0,
  bendX: 0,
  bendY: 0,
  bendVelX: 0,
  bendVelY: 0,
  jelloAmp: 0,
  jelloPhase: 0,
  jelloAxisX: 1,
  jelloAxisY: 0,
  tension: 0,
  prevTension: 0,
  stretchSpeedSmooth: 0,
  stretchSignedVel: 0,
  shearX: 0,
  shearVelX: 0,
  // Tactile vertical squash-and-stretch + hop springs
  squash: 0,
  squashVel: 0,
  hop: 0,
  hopVel: 0,
  // Center-crossing rebound thud state after high-tension snap-back
  recoilArmed: false,
  recoilStrength: 0,
  recoilDirX: 0,
  recoilDirY: 0,
  // Arrival settle into iconic favicon pose
  arrivalT: 0,
  // Responsive hover lean toward mouse cursor across the start screen
  cursorNx: 0,
  cursorNy: 0,
  leanX: 0,
  leanY: 0,
  hovering: false,
  // Discovery / playful attention state (zero text bloat)
  hasInteracted: false,
  nextIdleNudgeTime: 2.6,
  lastPlayTeaseAt: 0,
  // Toy combo & sound pacing
  pokeCombo: 0,
  lastPokeTime: 0,
  lastClickTime: 0,
  spinSoundAccum: 0,
  stretchNotch: 0,
  lastStretchSfxAt: 0,
  lastSpinSfxAt: 0,
  tensionSparkTimer: 0,
  time: 0,
  // Crisp pixel sparks
  sparks: []
};

function markCubeInteracted() {
  if (cube.hasInteracted) return;
  cube.hasInteracted = true;
  if (welcomeCubeWrap) welcomeCubeWrap.classList.add('cube-touched');
}

function clearBootTimers() {
  while (bootTimers.length) clearTimeout(bootTimers.pop());
}

function spawnSparks(count, speedMult = 1, burstY = 0, dirBiasX = 0, dirBiasY = 0) {
  const sparkColors = [
    [255, 226, 196],
    [251, 157, 94],
    [223, 113, 38]
  ];
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.6;
    const spd = (20 + Math.random() * 26) * speedMult;
    cube.sparks.push({
      x: CX + cube.pullX + Math.cos(ang) * (9 + Math.random() * 6),
      y: CY - 1 + cube.pullY - cube.hop + burstY + Math.sin(ang) * (9 + Math.random() * 6),
      vx: Math.cos(ang) * spd + dirBiasX * 28,
      vy: Math.sin(ang) * spd - 10 * speedMult + dirBiasY * 28,
      life: 0.28 + Math.random() * 0.26,
      maxLife: 0.54,
      size: Math.random() < 0.35 ? 2 : 1,
      col: sparkColors[Math.floor(Math.random() * sparkColors.length)]
    });
  }
  if (cube.sparks.length > 48) {
    cube.sparks.splice(0, cube.sparks.length - 48);
  }
}

function blendPixel(x, y, r, g, b, alpha) {
  if (x < 0 || x >= CW || y < 0 || y >= CH) return;
  const idx = (y * CW + x) << 2;
  const dstA = cubeBuf[idx + 3] / 255;
  if (alpha >= 0.999 || dstA <= 0.001) {
    cubeBuf[idx] = r;
    cubeBuf[idx + 1] = g;
    cubeBuf[idx + 2] = b;
    cubeBuf[idx + 3] = Math.round(alpha * 255);
    return;
  }
  const outA = alpha + dstA * (1 - alpha);
  const invOut = 1 / outA;
  cubeBuf[idx] = Math.round((r * alpha + cubeBuf[idx] * dstA * (1 - alpha)) * invOut);
  cubeBuf[idx + 1] = Math.round((g * alpha + cubeBuf[idx + 1] * dstA * (1 - alpha)) * invOut);
  cubeBuf[idx + 2] = Math.round((b * alpha + cubeBuf[idx + 2] * dstA * (1 - alpha)) * invOut);
  cubeBuf[idx + 3] = Math.round(outA * 255);
}

function drawGroundShadow(cx, cy, rx, ry) {
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(CH - 1, Math.ceil(cy + ry));
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(CW - 1, Math.ceil(cx + rx));
  for (let y = y0; y <= y1; y++) {
    const dy = (y + 0.5 - cy) / ry;
    const dy2 = dy * dy;
    if (dy2 > 1) continue;
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const d2 = dx * dx + dy2;
      if (d2 > 1) continue;
      const alpha = d2 < 0.42 ? 0.34 : (d2 < 0.76 ? 0.22 : 0.11);
      blendPixel(x, y, 4, 5, 8, alpha);
    }
  }
}

function fillQuadCoords(x0, y0, x1, y1, x2, y2, x3, y3, r, g, b, alpha, recordTier, stampId) {
  let minY = y0;
  let maxY = y0;
  if (y1 < minY) minY = y1; if (y1 > maxY) maxY = y1;
  if (y2 < minY) minY = y2; if (y2 > maxY) maxY = y2;
  if (y3 < minY) minY = y3; if (y3 > maxY) maxY = y3;
  const yStart = Math.max(0, Math.ceil(minY - 0.5));
  const yEnd = Math.min(CH - 1, Math.floor(maxY - 0.5));
  for (let y = yStart; y <= yEnd; y++) {
    const sy = y + 0.5;
    let count = 0;
    if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) scanXs[count++] = x0 + ((sy - y0) / (y1 - y0)) * (x1 - x0);
    if ((y1 <= sy && y2 > sy) || (y2 <= sy && y1 > sy)) scanXs[count++] = x1 + ((sy - y1) / (y2 - y1)) * (x2 - x1);
    if ((y2 <= sy && y3 > sy) || (y3 <= sy && y2 > sy)) scanXs[count++] = x2 + ((sy - y2) / (y3 - y2)) * (x3 - x2);
    if ((y3 <= sy && y0 > sy) || (y0 <= sy && y3 > sy)) scanXs[count++] = x3 + ((sy - y3) / (y0 - y3)) * (x0 - x3);
    if (count < 2) continue;
    let xMin = scanXs[0];
    let xMax = scanXs[1];
    if (count > 2) {
      for (let i = 0; i < count; i++) {
        if (scanXs[i] < xMin) xMin = scanXs[i];
        if (scanXs[i] > xMax) xMax = scanXs[i];
      }
    } else if (xMin > xMax) {
      const tmp = xMin;
      xMin = xMax;
      xMax = tmp;
    }
    const xStart = Math.max(0, Math.ceil(xMin - 0.5));
    const xEnd = Math.min(CW - 1, Math.floor(xMax - 0.5));
    const rowOff = y * CW;
    for (let x = xStart; x <= xEnd; x++) {
      const pi = rowOff + x;
      if (faceStampBuf[pi] === stampId) continue;
      faceStampBuf[pi] = stampId;
      blendPixel(x, y, r, g, b, alpha);
      if (recordTier >= 0) {
        frontTierBuf[pi] = recordTier;
      }
    }
  }
}

function nextFaceStamp() {
  curStampId++;
  if (curStampId >= 65530) {
    faceStampBuf.fill(0);
    curStampId = 1;
  }
  return curStampId;
}

function drawLineBresenham(x0, y0, x1, y1, pixelFn) {
  let ix0 = Math.floor(x0);
  let iy0 = Math.floor(y0);
  const ix1 = Math.floor(x1);
  const iy1 = Math.floor(y1);
  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;

  for (let guard = 0; guard < 512; guard++) {
    pixelFn(ix0, iy0);
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = err << 1;
    if (e2 > -dy) {
      err -= dy;
      ix0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      iy0 += sy;
    }
  }
}

function dotToTier(d) {
  if (d >= 0.55) return 0;   // #FB9D5E
  if (d >= 0.04) return 1;   // #DF7126
  if (d >= -0.45) return 2;  // #A24505
  return 3;                  // #773100
}

function renderCubeFrame() {
  if (!cubeCtx || !cubeImgData || !cubeBuf) return;

  cubeBuf.fill(0);
  frontTierBuf.fill(255);

  // Subtle idle float + bounded hop + elastic drag pull + delicate high-tension micro-tremor
  const idleBob = cube.dragging ? 0 : Math.sin(cube.time * 2.15) * 1.25;
  const tremorAmp = cube.dragging && cube.tension > 0.74 ? (cube.tension - 0.74) * 1.15 : 0;
  const tremorX = tremorAmp > 0 ? Math.sin(cube.time * 68) * tremorAmp : 0;
  const tremorY = tremorAmp > 0 ? Math.cos(cube.time * 82) * tremorAmp : 0;
  const centerX = CX + cube.pullX + tremorX;
  const centerY = CY + cube.pullY - cube.hop + idleBob + tremorY;

  // Grounding pixel shadow responds dynamically to hop/bob height, elastic pull & stretch width
  const elev = Math.max(0, cube.hop - cube.pullY * 0.45 - idleBob);
  const shadowScale = clamp(1 - elev * 0.022, 0.52, 1.15);
  const shadowStretchW = clamp(1 + Math.abs(cube.stretchX) * 0.42 - cube.squash * 0.28, 0.68, 1.62);
  drawGroundShadow(CX + cube.pullX * 0.56, SHADOW_Y, 14.5 * shadowScale * shadowStretchW, 2.8 * shadowScale);

  // Combine interactive orientation with subtle hover lean
  let renderQ = cube.q;
  if (Math.abs(cube.leanX) > 0.0005 || Math.abs(cube.leanY) > 0.0005) {
    const qLean = qMul(
      qFromAxisAngle(1, 0, 0, cube.leanX),
      qFromAxisAngle(0, 1, 0, cube.leanY)
    );
    renderQ = qNormalize(qMul(qLean, cube.q));
  }

  // Volume-preserving vertical squash & stretch + subtle centrifugal bulge during fast spin
  const spinMag = Math.hypot(cube.angVelX, cube.angVelY);
  const spinSquash = clamp(spinMag * 0.006, 0, 0.09);
  const sY = clamp(1 + cube.squash - spinSquash, 0.64, 1.44);
  const sXZ = 1 / Math.sqrt(sY);

  // Nonlinear curved elastic soft-body parameters (3D +Y is up -> negate screen Y)
  const stX = cube.stretchX;
  const stY = -cube.stretchY;
  const stMag = Math.hypot(stX, stY);
  const hasDirStretch = stMag > 0.001;
  const ux = hasDirStretch ? (stX / stMag) : cube.jelloAxisX;
  const uy = hasDirStretch ? (stY / stMag) : -cube.jelloAxisY;
  const stClamped = clamp(stMag, 0, 0.96);
  const basePinch = 1 / Math.sqrt(1 + stClamped * 0.60);
  const shear = clamp(cube.shearX, -0.34, 0.34);
  const bend3X = clamp(cube.bendX, -0.45, 0.45);
  const bend3Y = clamp(-cube.bendY, -0.45, 0.45);
  const hasBend = Math.abs(bend3X) > 0.001 || Math.abs(bend3Y) > 0.001;
  const jAmp = cube.jelloAmp;
  const jPhase = cube.jelloPhase;
  const hasJello = jAmp > 0.003;
  const isDeforming = hasDirStretch || hasBend || hasJello || Math.abs(shear) > 0.001;

  const focal = 7.4;
  const camDist = 7.4;
  const scalePx = 14.2;

  const projectDeformedPoint = (pt, outArr, snapToGrid) => {
    const rv = qRotateVec(renderQ, pt);
    let vx = rv[0] * sXZ;
    let vy = rv[1] * sY;
    let vz = rv[2] * sXZ;

    if (Math.abs(shear) > 0.0005) {
      vx += vy * shear;
    }

    if (hasDirStretch) {
      const along = vx * ux + vy * uy;
      const px = -uy;
      const py = ux;
      const side = vx * px + vy * py;

      // Smooth asymmetric rubber-taffy stretch: anchored back stays grounded, pulled tip extends smoothly
      const tNorm = clamp((along + 1.25) / 2.5, 0, 1);
      const newAlong = along * (1 + stClamped * 0.66) + stClamped * 0.40 * (tNorm * tNorm - 0.22);

      // Curved hourglass waist necking (plump volumetric silicone pinch in the middle + soft tip rounding!)
      const waistBell = Math.exp(-Math.pow((along - 0.05) * 1.45, 2));
      const tipRound = 1 + stClamped * 0.16 * Math.max(0, along - 0.50);
      const perpScale = clamp(basePinch * (1 - stClamped * 0.28 * waistBell) * tipRound, 0.52, 1.32);

      vx = ux * newAlong + px * (side * perpScale);
      vy = uy * newAlong + py * (side * perpScale);
      vz *= perpScale;
    }

    // Organic lateral rubber bend when sweeping the pulled cube in an arc
    if (hasBend) {
      const along = vx * ux + vy * uy;
      const bendCurve = (along + 0.9) * (along + 0.9) * 0.24 - 0.18;
      vx += bend3X * bendCurve;
      vy += bend3Y * bendCurve;
    }

    // Traveling volume-preserving jelly wobble ripple on release!
    if (hasJello) {
      const along = vx * ux + vy * uy;
      const px = -uy;
      const py = ux;
      const side = vx * px + vy * py;
      const wave = Math.sin(jPhase - along * 1.65) * jAmp;
      const aScale = 1 + wave * 0.26;
      const pScale = 1 / Math.sqrt(Math.max(0.55, aScale));
      vx = ux * (along * aScale) + px * (side * pScale);
      vy = uy * (along * aScale) + py * (side * pScale);
      vz *= pScale;
    }

    const persp = focal / (camDist - vz);
    const sx = centerX + vx * scalePx * persp;
    const sy = centerY - vy * scalePx * persp;
    if (snapToGrid) {
      outArr[0] = Math.round(sx) + 0.5;
      outArr[1] = Math.round(sy) + 0.5;
    } else {
      outArr[0] = sx;
      outArr[1] = sy;
    }
    outArr[2] = vz;
  };

  // Project the 8 primary corners for face winding & lighting classification
  const snapExact = !isDeforming;
  for (let i = 0; i < 8; i++) {
    projectDeformedPoint(CUBE_VERTS[i], projPts[i], snapExact);
  }

  for (let f = 0; f < 6; f++) {
    const face = CUBE_FACES[f];
    const p0 = projPts[face.v[0]];
    const p1 = projPts[face.v[1]];
    const p2 = projPts[face.v[2]];
    const cross2d = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
    faceFront[f] = cross2d < 0 ? 1 : 0;

    const rn = qRotateVec(renderQ, face.n);
    const d = rn[0] * LIGHT_DIR[0] + rn[1] * LIGHT_DIR[1] + rn[2] * LIGHT_DIR[2];
    faceTier[f] = dotToTier(d);
  }

  // Project subdivided 6x6 grids & 6-segment curved edges when deforming (or use crisp 4-corner fast path at rest)
  const useSubdiv = isDeforming;
  if (useSubdiv) {
    for (let f = 0; f < 6; f++) {
      const g3 = FACE_GRID_3D[f];
      const fx = faceProjX[f];
      const fy = faceProjY[f];
      for (let i = 0; i < g3.length; i++) {
        projectDeformedPoint(g3[i], _deformOut, false);
        fx[i] = _deformOut[0];
        fy[i] = _deformOut[1];
      }
    }
    for (let e = 0; e < 12; e++) {
      const e3 = EDGE_PTS_3D[e];
      const ex = edgeProjX[e];
      const ey = edgeProjY[e];
      for (let i = 0; i < GRID_N; i++) {
        projectDeformedPoint(e3[i], _deformOut, false);
        ex[i] = _deformOut[0];
        ey[i] = _deformOut[1];
      }
    }
  }

  const drawFaceSurface = (f, r, g, b, alpha, recordTier) => {
    const stamp = nextFaceStamp();
    if (!useSubdiv) {
      const v = CUBE_FACES[f].v;
      fillQuadCoords(
        projPts[v[0]][0], projPts[v[0]][1],
        projPts[v[1]][0], projPts[v[1]][1],
        projPts[v[2]][0], projPts[v[2]][1],
        projPts[v[3]][0], projPts[v[3]][1],
        r, g, b, alpha, recordTier, stamp
      );
      return;
    }
    const fx = faceProjX[f];
    const fy = faceProjY[f];
    for (let iy = 0; iy < SUBDIV; iy++) {
      const row0 = iy * GRID_N;
      const row1 = (iy + 1) * GRID_N;
      for (let ix = 0; ix < SUBDIV; ix++) {
        const i0 = row0 + ix;
        const i1 = i0 + 1;
        const i2 = row1 + ix + 1;
        const i3 = row1 + ix;
        fillQuadCoords(
          fx[i0], fy[i0],
          fx[i1], fy[i1],
          fx[i2], fy[i2],
          fx[i3], fy[i3],
          r, g, b, alpha, recordTier, stamp
        );
      }
    }
  };

  const drawCubeEdge = (e, pixelFn, offsetY = 0) => {
    if (!useSubdiv) {
      const edge = CUBE_EDGES[e];
      const a = projPts[edge[0]];
      const b = projPts[edge[1]];
      drawLineBresenham(a[0], a[1] + offsetY, b[0], b[1] + offsetY, pixelFn);
      return;
    }
    const ex = edgeProjX[e];
    const ey = edgeProjY[e];
    for (let i = 0; i < SUBDIV; i++) {
      drawLineBresenham(ex[i], ey[i] + offsetY, ex[i + 1], ey[i + 1] + offsetY, pixelFn);
    }
  };

  // Subtle translucent glass warming/thinning when stretched taut
  const strainGlow = clamp((stClamped - 0.16) * 0.42, 0, 0.28);

  // Pass 1: Translucent back-face glass interior shell
  for (let f = 0; f < 6; f++) {
    if (faceFront[f]) continue;
    const tier = Math.min(3, faceTier[f] + 1);
    const c = PAL_TIERS[tier];
    drawFaceSurface(f, c[0], c[1], c[2], 0.34, -1);
  }

  // Pass 2: Luminous translucent front faces (exact favicon palette + subtle tension luminosity)
  for (let f = 0; f < 6; f++) {
    if (!faceFront[f]) continue;
    const tier = faceTier[f];
    const c = PAL_TIERS[tier];
    const r = strainGlow > 0.005 ? Math.round(c[0] + (PAL_TIERS[0][0] - c[0]) * strainGlow) : c[0];
    const g = strainGlow > 0.005 ? Math.round(c[1] + (PAL_TIERS[0][1] - c[1]) * strainGlow) : c[1];
    const b = strainGlow > 0.005 ? Math.round(c[2] + (PAL_TIERS[0][2] - c[2]) * strainGlow) : c[2];
    drawFaceSurface(f, r, g, b, clamp(0.86 - strainGlow * 0.16, 0.78, 0.86), tier);
  }

  // Pass 3: Curved interior back edges seen THROUGH the translucent orange glass!
  for (let e = 0; e < 12; e++) {
    const edge = CUBE_EDGES[e];
    if (faceFront[edge[2]] || faceFront[edge[3]]) continue;
    drawCubeEdge(e, (px, py) => {
      if (px < 0 || px >= CW || py < 0 || py >= CH) return;
      const ft = frontTierBuf[py * CW + px];
      if (ft > 3) return;
      const ic = INNER_EDGE_TIERS[ft];
      blendPixel(px, py, ic[0], ic[1], ic[2], 0.94);
    });
  }

  // Pass 4: Subtle 1px crystal glint along bright top-front crease
  for (let e = 0; e < 12; e++) {
    const edge = CUBE_EDGES[e];
    const fA = edge[2];
    const fB = edge[3];
    if (!(faceFront[fA] && faceFront[fB])) continue;
    if (faceTier[fA] !== 0 && faceTier[fB] !== 0) continue;
    drawCubeEdge(e, (px, py) => {
      if (px < 0 || px >= CW || py < 0 || py >= CH) return;
      if (frontTierBuf[py * CW + px] === 0) {
        blendPixel(px, py, SPEC_GLINT[0], SPEC_GLINT[1], SPEC_GLINT[2], 0.52 + strainGlow * 0.5);
      }
    }, -1);
  }

  // Pass 5: Razor-sharp 1px #000000 curved exterior silhouette & front edges
  for (let e = 0; e < 12; e++) {
    const edge = CUBE_EDGES[e];
    if (!faceFront[edge[2]] && !faceFront[edge[3]]) continue;
    drawCubeEdge(e, (px, py) => {
      blendPixel(px, py, 0, 0, 0, 1);
    });
  }

  // Pass 6: Crisp playful pixel sparks when poked/spun/stretched
  for (let i = 0; i < cube.sparks.length; i++) {
    const sp = cube.sparks[i];
    const alpha = Math.max(0, Math.min(1, sp.life / (sp.maxLife * 0.55)));
    const sx = Math.round(sp.x);
    const sy = Math.round(sp.y);
    for (let oy = 0; oy < sp.size; oy++) {
      for (let ox = 0; ox < sp.size; ox++) {
        blendPixel(sx + ox, sy + oy, sp.col[0], sp.col[1], sp.col[2], alpha);
      }
    }
  }

  cubeCtx.putImageData(cubeImgData, 0, 0);
}

function stepCubePhysics(dt) {
  cube.time += dt;

  // Smooth boot arrival tumble-spin settling into the iconic favicon pose (yields immediately on touch)
  if (cube.arrivalT > 0 && !cube.dragging) {
    cube.arrivalT = Math.max(0, cube.arrivalT - dt);
    const speed = Math.hypot(cube.angVelX, cube.angVelY, cube.angVelZ);
    if (speed > 0.05) {
      const dqX = qFromAxisAngle(1, 0, 0, cube.angVelX * dt);
      const dqY = qFromAxisAngle(0, 1, 0, cube.angVelY * dt);
      cube.q = qNormalize(qMul(dqX, qMul(dqY, cube.q)));
      const arrivalDamp = Math.exp(-4.6 * dt);
      cube.angVelX *= arrivalDamp;
      cube.angVelY *= arrivalDamp;
    }
    // Gently pull into HOME_Q over the second half of the arrival so the 3D spin is clearly visible first
    if (cube.arrivalT < 0.56) {
      const settle = 1 - Math.exp(-6.8 * dt);
      cube.q = qSlerpStep(cube.q, HOME_Q, settle);
    }
    if (cube.arrivalT <= 0.001) {
      cube.q = HOME_Q.slice();
      cube.angVelX = cube.angVelY = cube.angVelZ = 0;
    }
  } else if (!cube.dragging) {
    // Free 3D inertial spin & gentle damping
    const speed = Math.hypot(cube.angVelX, cube.angVelY, cube.angVelZ);
    if (speed > 0.002) {
      const dqX = qFromAxisAngle(1, 0, 0, cube.angVelX * dt);
      const dqY = qFromAxisAngle(0, 1, 0, cube.angVelY * dt);
      const dqZ = qFromAxisAngle(0, 0, 1, cube.angVelZ * dt);
      cube.q = qNormalize(qMul(dqZ, qMul(dqX, qMul(dqY, cube.q))));
      const damp = Math.exp(-2.85 * dt);
      cube.angVelX *= damp;
      cube.angVelY *= damp;
      cube.angVelZ *= damp;
    } else {
      cube.angVelX = cube.angVelY = cube.angVelZ = 0;
    }

    // Playful living idle curiosity nudge if untouched (invites a poke without any text banner)
    if (!cube.hasInteracted && !isLaunching && cube.time >= cube.nextIdleNudgeTime && speed < 0.15) {
      cube.nextIdleNudgeTime = cube.time + 3.4;
      const dir = (Math.floor(cube.time) % 2 === 0) ? 1 : -1;
      cube.hopVel = Math.max(cube.hopVel, 11.5);
      cube.squashVel = Math.max(-3.0, cube.squashVel - 2.1);
      cube.angVelY = dir * 3.1;
      cube.angVelX = -0.9;
      spawnSparks(4, 0.65, -1);
    }
  }

  // Elastic rubber-band tether, curved soft-body bend & continuous stretch audio
  if (cube.dragging) {
    const follow = 1 - Math.exp(-24 * dt);
    const prevStX = cube.stretchX;
    const prevStY = cube.stretchY;
    cube.pullX += (cube.targetPullX - cube.pullX) * follow;
    cube.pullY += (cube.targetPullY - cube.pullY) * follow;
    cube.stretchX += (cube.targetStretchX - cube.stretchX) * follow;
    cube.stretchY += (cube.targetStretchY - cube.stretchY) * follow;
    cube.pullVelX = 0;
    cube.pullVelY = 0;
    cube.stretchVelX = 0;
    cube.stretchVelY = 0;

    // Continuous velocity-and-tension tracked elastic rubber-glass stretch sound
    const dSt = Math.hypot(cube.stretchX - prevStX, cube.stretchY - prevStY) / Math.max(0.004, dt);
    const dTen = (cube.tension - cube.prevTension) / Math.max(0.004, dt);
    cube.prevTension = cube.tension;
    const rawSpd = clamp(dSt * 0.55, 0, 1);
    const spdLerp = 1 - Math.exp(-16 * dt);
    cube.stretchSpeedSmooth += (rawSpd - cube.stretchSpeedSmooth) * spdLerp;
    cube.stretchSignedVel += (clamp(dTen * 0.45, -1, 1) - cube.stretchSignedVel) * spdLerp;
    SFX.updateCubeStretch(
      cube.tension,
      cube.stretchSpeedSmooth,
      cube.stretchSignedVel,
      clamp(cube.pullX / 22, -0.55, 0.55)
    );

    // Shed tiny taut crystal sparks when stretched near peak tension
    if (cube.tension > 0.72) {
      cube.tensionSparkTimer -= dt;
      if (cube.tensionSparkTimer <= 0) {
        cube.tensionSparkTimer = 0.19 - (cube.tension - 0.72) * 0.28;
        const stLen = Math.hypot(cube.stretchX, cube.stretchY) || 1;
        spawnSparks(1, 0.72, 0, cube.stretchX / stLen, cube.stretchY / stLen);
      }
    }
  } else {
    cube.stretchSpeedSmooth = 0;
    cube.stretchSignedVel = 0;
    cube.prevTension = 0;

    const prevPullX = cube.pullX;
    const prevPullY = cube.pullY;
    const kPull = 230;
    const dPull = 11.4;
    cube.pullVelX += (-kPull * cube.pullX - dPull * cube.pullVelX) * dt;
    cube.pullVelY += (-kPull * cube.pullY - dPull * cube.pullVelY) * dt;
    cube.pullX += cube.pullVelX * dt;
    cube.pullY += cube.pullVelY * dt;

    // Detect center-crossing snap recoil after a big elastic stretch -> soft rubbery rebound blup!
    if (cube.recoilArmed) {
      const prevProj = prevPullX * cube.recoilDirX + prevPullY * cube.recoilDirY;
      const curProj = cube.pullX * cube.recoilDirX + cube.pullY * cube.recoilDirY;
      if (prevProj > 0 && curProj <= 0) {
        cube.recoilArmed = false;
        const pan = clamp(cube.pullX / 20, -0.45, 0.45);
        SFX.playCubeBounce(clamp(cube.recoilStrength * 0.85, 0.25, 0.95), pan);
        cube.squashVel = clamp(cube.squashVel + (cube.recoilDirY * 3.8 - Math.abs(cube.recoilDirX) * 2.2), -7.2, 7.2);
        spawnSparks(4, 0.75, 0, -cube.recoilDirX * 0.6, -cube.recoilDirY * 0.6);
      }
    }

    const kStretch = 285;
    const dStretch = 9.2;
    cube.stretchVelX += (-kStretch * cube.stretchX - dStretch * cube.stretchVelX) * dt;
    cube.stretchVelY += (-kStretch * cube.stretchY - dStretch * cube.stretchVelY) * dt;
    cube.stretchX = clamp(cube.stretchX + cube.stretchVelX * dt, -1.05, 1.05);
    cube.stretchY = clamp(cube.stretchY + cube.stretchVelY * dt, -1.05, 1.05);
    cube.tension *= Math.exp(-12 * dt);
  }

  // Soft-body lateral bend spring (curves the cube gracefully as you wave it side-to-side!)
  const kBend = 185;
  const dBend = 9.6;
  cube.bendVelX += (-kBend * cube.bendX - dBend * cube.bendVelX) * dt;
  cube.bendVelY += (-kBend * cube.bendY - dBend * cube.bendVelY) * dt;
  cube.bendX = clamp(cube.bendX + cube.bendVelX * dt, -0.45, 0.45);
  cube.bendY = clamp(cube.bendY + cube.bendVelY * dt, -0.45, 0.45);

  // Damped traveling jelly wobble wave (synced to the cube's snap-back resonance)
  if (cube.jelloAmp > 0.002) {
    cube.jelloPhase += dt * 30;
    cube.jelloAmp *= Math.exp(-7.2 * dt);
  } else {
    cube.jelloAmp = 0;
  }

  // Horizontal soft-body shear spring
  const targetShear = cube.dragging ? clamp(cube.stretchX * 0.24, -0.18, 0.18) : 0;
  cube.shearVelX += (215 * (targetShear - cube.shearX) - 10.2 * cube.shearVelX) * dt;
  cube.shearVelX = clamp(cube.shearVelX, -6.5, 6.5);
  cube.shearX = clamp(cube.shearX + cube.shearVelX * dt, -0.34, 0.34);

  // Squishy vertical squash-and-stretch jello spring
  const targetSquash = cube.dragging ? (-0.075 - cube.tension * 0.04) : 0;
  cube.squashVel += (240 * (targetSquash - cube.squash) - 10.6 * cube.squashVel) * dt;
  cube.squashVel = clamp(cube.squashVel, -8.5, 8.5);
  cube.squash = clamp(cube.squash + cube.squashVel * dt, -0.36, 0.36);

  // Snappy bounded micro-hop spring with rubbery landing squash + subtle bounce thud
  const MAX_HOP = 8.0;
  if (cube.hop > 0 || cube.hopVel > 0) {
    cube.hopVel -= 215 * dt;
    cube.hop += cube.hopVel * dt;
    if (cube.hop > MAX_HOP) {
      cube.hop = MAX_HOP;
      if (cube.hopVel > 0) cube.hopVel = 0;
    }
    if (cube.hop <= 0) {
      cube.hop = 0;
      if (cube.hopVel < -14) {
        const impact = clamp(Math.abs(cube.hopVel) / 34, 0.2, 1);
        cube.squashVel = clamp(cube.squashVel - (2.6 + impact * 2.8), -8.2, 8.2);
        cube.hopVel = -cube.hopVel * 0.26;
        if (cube.hasInteracted && impact > 0.45) {
          SFX.playCubeBounce(impact * 0.55, clamp(cube.pullX / 18, -0.45, 0.45));
        }
      } else {
        cube.hopVel = 0;
      }
    }
  }

  // Responsive 3D cursor tracking across the start screen (visibly turns to watch the mouse move!)
  const leanMult = cube.hovering ? 1.25 : 1.0;
  const targetLeanX = cube.dragging ? 0 : clamp(cube.cursorNy * 0.34 * leanMult, -0.45, 0.45);
  const targetLeanY = cube.dragging ? 0 : clamp(cube.cursorNx * 0.42 * leanMult, -0.55, 0.55);
  const leanLerp = 1 - Math.exp(-8.5 * dt);
  cube.leanX += (targetLeanX - cube.leanX) * leanLerp;
  cube.leanY += (targetLeanY - cube.leanY) * leanLerp;

  // Update pixel sparks
  for (let i = cube.sparks.length - 1; i >= 0; i--) {
    const sp = cube.sparks[i];
    sp.life -= dt;
    if (sp.life <= 0) {
      cube.sparks.splice(i, 1);
      continue;
    }
    sp.vy += 42 * dt;
    sp.x += sp.vx * dt;
    sp.y += sp.vy * dt;
  }
}

function tickCubeLoop(now) {
  if (!welcomeOverlay || !welcomeOverlay.classList.contains('open')) {
    cubeRafId = 0;
    return;
  }
  const dt = Math.min(0.05, Math.max(0.001, (now - lastCubeTime) / 1000));
  lastCubeTime = now;
  stepCubePhysics(dt);
  renderCubeFrame();
  cubeRafId = requestAnimationFrame(tickCubeLoop);
}

function startCubeLoop() {
  if (cubeRafId || !welcomeCubeCanvas) return;
  if (!cubeCtx) {
    cubeCtx = welcomeCubeCanvas.getContext('2d');
    if (cubeCtx) {
      cubeCtx.imageSmoothingEnabled = false;
      cubeImgData = cubeCtx.createImageData(CW, CH);
      cubeBuf = cubeImgData.data;
    }
  }
  lastCubeTime = performance.now();
  renderCubeFrame();
  cubeRafId = requestAnimationFrame(tickCubeLoop);
}

function stopCubeLoop() {
  SFX.stopCubeStretch();
  if (cubeRafId) {
    cancelAnimationFrame(cubeRafId);
    cubeRafId = 0;
  }
}

function pokeCube(isDouble = false, pan = 0) {
  cube.arrivalT = 0;
  const now = performance.now();
  if (now - cube.lastPokeTime < 850) {
    cube.pokeCombo = Math.min(8, cube.pokeCombo + 1);
  } else {
    cube.pokeCombo = 0;
  }
  cube.lastPokeTime = now;

  // Scale hop lift down when already mid-hop so rapid clicks squish & bounce crisply in place
  const MAX_HOP = 8.0;
  const headroom = Math.max(0.15, 1 - cube.hop / MAX_HOP);
  const dir = (cube.pokeCombo % 2 === 0) ? 1 : -1;

  if (isDouble) {
    // Celebratory upward stretch-pop barrel roll + sparkle burst
    cube.squashVel = clamp(cube.squashVel + 5.6, -8.2, 8.2);
    cube.stretchVelY -= 4.2;
    cube.shearVelX += dir * 3.4;
    cube.hopVel = Math.max(cube.hopVel, 32 * headroom);
    cube.angVelY = clamp(cube.angVelY + (Math.random() < 0.5 ? 1 : -1) * 11.5, -18, 18);
    cube.angVelX = clamp(cube.angVelX + (Math.random() - 0.5) * 7.0, -14, 14);
    spawnSparks(14, 1.2, -2);
    SFX.playCubePoke(1.06 + cube.pokeCombo * 0.045, true, pan);
  } else {
    // Juicy gummy squish-and-rebound poke bounce
    cube.squashVel = clamp(cube.squashVel - 5.4, -8.2, 8.2);
    cube.shearVelX += dir * 2.2;
    cube.hopVel = Math.max(cube.hopVel, 20 * headroom);
    cube.angVelY = clamp(cube.angVelY + dir * (3.4 + Math.random() * 2.4), -18, 18);
    cube.angVelX = clamp(cube.angVelX + (Math.random() - 0.5) * 3.2, -14, 14);
    spawnSparks(8, 0.9, 0);
    SFX.playCubePoke(0.92 + cube.pokeCombo * 0.062, false, pan);
  }
}

function bindCubeToyInteractions() {
  const hitTarget = welcomeCubeWrap || welcomeCubeCanvas;
  if (!hitTarget || !welcomeCubeCanvas) return;

  hitTarget.addEventListener('pointerenter', () => {
    if (isLaunching) return;
    cube.hovering = true;
    if (welcomeCubeWrap) welcomeCubeWrap.classList.add('hover-toy');
    if (!cube.dragging) {
      // Tactile spring perk-up on hover so it immediately feels physical & stretchy
      cube.squashVel = Math.min(4.2, cube.squashVel + 2.4);
      cube.shearVelX += (cube.cursorNx >= 0 ? 1 : -1) * 1.1;
      if (cube.hop <= 0.1) cube.hopVel = Math.max(cube.hopVel, 9.5);
      if (!cube.hasInteracted) {
        cube.angVelY += (cube.cursorNx >= 0 ? 1 : -1) * 1.6;
      }
    }
  });

  hitTarget.addEventListener('pointerleave', () => {
    cube.hovering = false;
    if (welcomeCubeWrap) welcomeCubeWrap.classList.remove('hover-toy');
  });

  hitTarget.addEventListener('pointerdown', e => {
    if (e.button !== 0 || isLaunching) return;
    e.preventDefault();
    markCubeInteracted();
    cube.dragging = true;
    cube.arrivalT = 0;
    cube.recoilArmed = false;
    cube.pointerId = e.pointerId;
    cube.startX = cube.lastX = e.clientX;
    cube.startY = cube.lastY = e.clientY;
    cube.dragDist = 0;
    cube.angVelX = 0;
    cube.angVelY = 0;
    cube.angVelZ = 0;
    cube.spinSoundAccum = 0;
    cube.stretchNotch = 0;
    cube.tensionSparkTimer = 0.08;
    cube.targetPullX = cube.pullX * 0.5;
    cube.targetPullY = cube.pullY * 0.5;
    cube.targetStretchX = 0;
    cube.targetStretchY = 0;

    const rect = hitTarget.getBoundingClientRect();
    cube.grabOffNx = clamp(((e.clientX - (rect.left + rect.width * 0.5)) / Math.max(1, rect.width * 0.5)), -1, 1);
    cube.grabOffNy = clamp(((e.clientY - (rect.top + rect.height * 0.5)) / Math.max(1, rect.height * 0.5)), -1, 1);
    cube.squashVel = clamp(cube.squashVel - 2.6, -8.2, 8.2);
    cube.shearVelX += cube.grabOffNx * 1.5;

    welcomeCubeCanvas.classList.add('grabbing');
    if (welcomeCubeWrap) welcomeCubeWrap.classList.add('active-toy', 'grabbing');
    if (hitTarget.setPointerCapture) {
      try { hitTarget.setPointerCapture(e.pointerId); } catch (_) {}
    }
    SFX.unlock();
    SFX.playCubeGrab(cube.grabOffNx * 0.35);
  });

  hitTarget.addEventListener('pointermove', e => {
    if (!cube.dragging || e.pointerId !== cube.pointerId) return;
    const dx = e.clientX - cube.lastX;
    const dy = e.clientY - cube.lastY;
    cube.lastX = e.clientX;
    cube.lastY = e.clientY;
    const stepDist = Math.hypot(dx, dy);
    cube.dragDist += stepDist;

    // Nonlinear elastic rubber-band stretch along drag vector (generous curved reach toward cursor)
    const rawOffX = e.clientX - cube.startX;
    const rawOffY = e.clientY - cube.startY;
    const rawDist = Math.hypot(rawOffX, rawOffY);
    const tension = rawDist > 2 ? Math.tanh(rawDist / 138) : 0;
    const dirX = rawDist > 0.001 ? (rawOffX / rawDist) : 0;
    const dirY = rawDist > 0.001 ? (rawOffY / rawDist) : 0;

    cube.tension = tension;
    cube.targetPullX = dirX * tension * 23.5;
    cube.targetPullY = dirY * tension * 21.0;
    cube.targetStretchX = dirX * tension * 0.90;
    cube.targetStretchY = dirY * tension * 0.90;

    // Lateral velocity bends the stretched rubber body organically in an arc!
    if (tension > 0.14) {
      const perpX = -dirY;
      const perpY = dirX;
      const latStep = dx * perpX + dy * perpY;
      cube.bendVelX = clamp(cube.bendVelX + perpX * latStep * 0.055, -5.5, 5.5);
      cube.bendVelY = clamp(cube.bendVelY + perpY * latStep * 0.055, -5.5, 5.5);
    }

    // Trackball 3D spin (free spinning on short swipes near center; holds plump 3D angle as tension builds)
    const spinGain = 0.0155 * Math.pow(1 - tension, 1.75);
    const rotY = dx * spinGain;
    const rotX = dy * spinGain;
    const torqueZ = (cube.grabOffNx * dy - cube.grabOffNy * dx) * 0.0042;
    const dq = qMul(
      qFromAxisAngle(0, 0, 1, -torqueZ),
      qMul(
        qFromAxisAngle(1, 0, 0, rotX),
        qFromAxisAngle(0, 1, 0, rotY)
      )
    );
    cube.q = qNormalize(qMul(dq, cube.q));

    // Smooth angular velocity estimate for tossing/flinging
    cube.angVelY = cube.angVelY * 0.45 + (rotY * 58) * 0.55;
    cube.angVelX = cube.angVelX * 0.45 + (rotX * 58) * 0.55;
    cube.shearVelX = clamp(cube.shearVelX + clamp(dx * 0.04, -1.6, 1.6), -6.5, 6.5);

    // Subtle crystal micro-sparks when crossing tension milestones (audio runs smoothly & continuously!)
    const now = performance.now();
    const pan = clamp(cube.targetPullX / 22, -0.5, 0.5);
    let nextNotch = 0;
    for (let i = 0; i < STRETCH_NOTCHES.length; i++) {
      if (tension >= STRETCH_NOTCHES[i]) nextNotch = i + 1;
    }
    if (nextNotch > cube.stretchNotch && (now - cube.lastStretchSfxAt) > 120) {
      cube.stretchNotch = nextNotch;
      cube.lastStretchSfxAt = now;
      spawnSparks(2, 0.66, 0, dirX * 0.85, dirY * 0.85);
    } else if (nextNotch < cube.stretchNotch && tension < (STRETCH_NOTCHES[cube.stretchNotch - 1] - 0.10)) {
      cube.stretchNotch = nextNotch;
    }

    // Gentle tactile marble-glass spin tick when orbiting briskly at low stretch tension
    if (tension < 0.30) {
      cube.spinSoundAccum += stepDist;
      if (cube.spinSoundAccum > 115 && (now - cube.lastSpinSfxAt) > 130) {
        cube.spinSoundAccum = 0;
        cube.lastSpinSfxAt = now;
        const speedNorm = clamp(Math.hypot(cube.angVelX, cube.angVelY) / 14, 0.1, 1);
        SFX.playCubeSpinTick(speedNorm, pan);
      }
    }
  });

  const releaseCube = e => {
    if (!cube.dragging) return;
    if (e && e.pointerId != null && cube.pointerId !== e.pointerId) return;
    cube.dragging = false;
    SFX.stopCubeStretch();
    if (hitTarget.releasePointerCapture && cube.pointerId != null) {
      try { hitTarget.releasePointerCapture(cube.pointerId); } catch (_) {}
    }
    cube.pointerId = null;
    welcomeCubeCanvas.classList.remove('grabbing');
    if (welcomeCubeWrap) welcomeCubeWrap.classList.remove('active-toy', 'grabbing');

    const pan = clamp(cube.pullX / 22, -0.5, 0.5);

    if (cube.dragDist < 7) {
      // Quick tap / poke!
      cube.targetPullX = 0;
      cube.targetPullY = 0;
      cube.targetStretchX = 0;
      cube.targetStretchY = 0;
      cube.tension = 0;
      const now = performance.now();
      const isDouble = (now - cube.lastClickTime) < 310;
      cube.lastClickTime = isDouble ? 0 : now;
      pokeCube(isDouble, pan);
    } else {
      // Elastic rubber-band snap-back + traveling jello ripple + fling!
      cube.angVelX = clamp(cube.angVelX, -18, 18);
      cube.angVelY = clamp(cube.angVelY, -18, 18);
      const flingSpeed = Math.hypot(cube.angVelX, cube.angVelY);
      const stMag = Math.hypot(cube.stretchX, cube.stretchY);
      const releaseTension = clamp(Math.max(cube.tension, stMag / 0.90), 0, 1);

      // Slingshot inward snap impulse so the cube overshoots through center & wobbles like jelly!
      const pullSnap = 6.6 + releaseTension * 5.6;
      cube.pullVelX = -cube.pullX * pullSnap;
      cube.pullVelY = -cube.pullY * pullSnap;

      const stretchSnap = 12.0 + releaseTension * 7.2;
      cube.stretchVelX = -cube.stretchX * stretchSnap;
      cube.stretchVelY = -cube.stretchY * stretchSnap;

      // Launch damped traveling jello wobble wave along the snap axis!
      if (stMag > 0.06) {
        cube.jelloAxisX = cube.stretchX / stMag;
        cube.jelloAxisY = cube.stretchY / stMag;
        cube.jelloAmp = clamp(0.18 + releaseTension * 0.62, 0.18, 0.80);
        cube.jelloPhase = 0;
      }

      // Cross-axis jelly coupling & shear recoil
      cube.squashVel = clamp(
        cube.squashVel + (Math.abs(cube.stretchX) - Math.abs(cube.stretchY)) * 6.5 + (flingSpeed > 6 ? 2.2 : 0),
        -8.2,
        8.2
      );
      cube.shearVelX = clamp(cube.shearVelX - cube.stretchX * 5.0, -6.5, 6.5);

      const pullLen = Math.hypot(cube.pullX, cube.pullY);
      if (releaseTension > 0.34 && pullLen > 2) {
        cube.recoilArmed = true;
        cube.recoilStrength = releaseTension;
        cube.recoilDirX = cube.pullX / pullLen;
        cube.recoilDirY = cube.pullY / pullLen;
      } else {
        cube.recoilArmed = false;
      }

      if (releaseTension > 0.10 || flingSpeed > 4.2) {
        const rx = pullLen > 0.1 ? (-cube.pullX / pullLen) : 0;
        const ry = pullLen > 0.1 ? (-cube.pullY / pullLen) : 0;
        spawnSparks(Math.round(5 + releaseTension * 10), 0.85 + releaseTension * 0.45, 0, rx, ry);
        SFX.playCubeSnap(releaseTension, flingSpeed, pan);
      }
    }
  };

  hitTarget.addEventListener('pointerup', releaseCube);
  hitTarget.addEventListener('pointercancel', releaseCube);

  let lastWheelSfxAt = 0;
  hitTarget.addEventListener('wheel', e => {
    if (!welcomeOverlay || !welcomeOverlay.classList.contains('open') || isLaunching) return;
    e.preventDefault();
    markCubeInteracted();
    cube.arrivalT = 0;
    const { dx, dy } = normalizeWheelDelta(e);
    cube.angVelY += clamp(dy * 0.048, -5.6, 5.6);
    cube.angVelX += clamp(dx * 0.032, -4.2, 4.2);
    cube.squashVel = clamp(cube.squashVel - clamp(Math.abs(dy) * 0.016, 0.12, 1.8), -8.2, 8.2);
    cube.shearVelX = clamp(cube.shearVelX + clamp(dy * 0.018, -1.8, 1.8), -6.5, 6.5);
    SFX.unlock();
    const now = performance.now();
    if (now - lastWheelSfxAt > 110) {
      lastWheelSfxAt = now;
      SFX.playCubeSpinTick(clamp(Math.abs(dy) / 120, 0.25, 0.95), 0);
    }
  }, { passive: false });

  if (welcomeOverlay) {
    welcomeOverlay.addEventListener('pointermove', e => {
      if (!welcomeOverlay.classList.contains('open')) return;
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      cube.cursorNx = ((e.clientX / w) - 0.5) * 2;
      cube.cursorNy = ((e.clientY / h) - 0.5) * 2;
    });
  }
}

/* =========================================================================
   ONE-TIME FIRST-LAUNCH START SCREEN & SWITCH-2 UI BUILD-OUT REVEAL
   Only ever shown to absolutely first-time visitors (!state.welcomeDone).
   Players cannot return to this screen once entered.
   ========================================================================= */
export function openFirstTimeStartScreen() {
  if (!welcomeOverlay || state.welcomeDone) return;
  clearBootTimers();
  isLaunching = false;
  if (pixoPopover) pixoPopover.classList.remove('open');

  if (welcomePlayFlood) {
    welcomePlayFlood.classList.remove('active', 'expanding', 'fading');
    welcomePlayFlood.removeAttribute('style');
  }

  // Tuck workspace UI behind the one-time start screen for the Switch-2 build-out reveal
  if (appRoot) {
    appRoot.classList.remove('ui-build-reveal');
    appRoot.classList.add('ui-building');
  }

  // Lively 3D tumble-spin entrance settling into iconic spritelab_favicon.png pose
  cube.q = qNormalize(
    qMul(
      qFromAxisAngle(1, 0, 0, 0.72),
      qFromAxisAngle(0, 1, 0, -1.65)
    )
  );
  cube.angVelX = 2.1;
  cube.angVelY = 7.4;
  cube.angVelZ = 0;
  cube.pullX = cube.pullY = cube.pullVelX = cube.pullVelY = 0;
  cube.targetPullX = cube.targetPullY = 0;
  cube.stretchX = cube.stretchY = cube.stretchVelX = cube.stretchVelY = 0;
  cube.targetStretchX = cube.targetStretchY = 0;
  cube.bendX = cube.bendY = cube.bendVelX = cube.bendVelY = 0;
  cube.jelloAmp = cube.jelloPhase = 0;
  cube.tension = cube.prevTension = cube.stretchSpeedSmooth = cube.stretchSignedVel = 0;
  cube.shearX = cube.shearVelX = 0;
  cube.recoilArmed = false;
  cube.stretchNotch = 0;
  cube.hop = 5.0;
  cube.hopVel = 11;
  cube.squash = 0.22;
  cube.squashVel = -1.8;
  cube.arrivalT = 0.96;
  cube.hasInteracted = false;
  cube.hovering = false;
  cube.time = 0;
  cube.nextIdleNudgeTime = 2.6;
  cube.lastPlayTeaseAt = 0;
  cube.sparks.length = 0;

  if (welcomeCubeWrap) {
    welcomeCubeWrap.classList.remove('cube-touched', 'hover-toy', 'active-toy', 'grabbing');
  }
  welcomeOverlay.classList.remove('boot-cube', 'boot-logo', 'boot-play');
  welcomeOverlay.classList.add('open');
  startCubeLoop();

  // Staged entrance giving the live tumbling 3D cube a crisp spotlight beat before PLAY appears
  bootTimers.push(setTimeout(() => {
    welcomeOverlay.classList.add('boot-cube');
    spawnSparks(10, 0.85, 0);
  }, 40));
  bootTimers.push(setTimeout(() => {
    welcomeOverlay.classList.add('boot-logo');
  }, 420));
  bootTimers.push(setTimeout(() => {
    welcomeOverlay.classList.add('boot-play');
  }, 720));
}

function launchGame() {
  if (!welcomeOverlay || !welcomeOverlay.classList.contains('open') || isLaunching) return;
  isLaunching = true;
  clearBootTimers();

  SFX.unlock();
  SFX.stopCubeStretch();
  SFX.playSwitchSnap();

  // Give the 3D cube a joyful elastic stretch-pop send-off spin & sparkle
  cube.arrivalT = 0;
  cube.hopVel = Math.max(cube.hopVel, 24);
  cube.squashVel = 4.6;
  cube.angVelY = clamp(cube.angVelY + 10.5, -18, 18);
  spawnSparks(14, 1.2, -1);

  state.welcomeDone = true;
  savePrefsNow();
  updateTopUI();

  const startViewportBuildReveal = () => {
    welcomeOverlay.classList.remove('open', 'boot-cube', 'boot-logo', 'boot-play');
    stopCubeLoop();

    // Start quiet TOUCH THE ambient background music ONLY once the player starts!
    SFX.startGameMusic();
    updateAudioUI();

    if (appRoot) {
      appRoot.classList.add('ui-building', 'ui-build-reveal');
      void appRoot.offsetWidth;
    }

    if (welcomePlayFlood) {
      welcomePlayFlood.classList.add('fading');
    }

    // One-time Switch-2-style viewport & chrome build-out reveal
    bootTimers.push(setTimeout(() => {
      if (appRoot) appRoot.classList.remove('ui-building');
    }, 85));

    bootTimers.push(setTimeout(() => {
      if (welcomePlayFlood) {
        welcomePlayFlood.classList.remove('active', 'expanding', 'fading');
        welcomePlayFlood.removeAttribute('style');
      }
      if (appRoot) appRoot.classList.remove('ui-build-reveal');
      isLaunching = false;

      // Pixo follows up right after the one-time first-launch reveal!
      if (!state.tutorialDone) {
        bootTimers.push(setTimeout(() => {
          if (!state.tutorialDone) startPixoTour(false);
        }, 380));
      }
    }, 560));
  };

  // Expand the PLAY button seamlessly to fill the entire screen, then fade into live viewport!
  if (welcomePlayBtn && welcomePlayFlood) {
    const rect = welcomePlayBtn.getBoundingClientRect();
    welcomePlayFlood.classList.remove('expanding', 'fading');
    welcomePlayFlood.style.left = `${rect.left}px`;
    welcomePlayFlood.style.top = `${rect.top}px`;
    welcomePlayFlood.style.width = `${rect.width}px`;
    welcomePlayFlood.style.height = `${rect.height}px`;
    welcomePlayFlood.classList.add('active');

    void welcomePlayFlood.offsetWidth;

    welcomePlayFlood.classList.add('expanding');
    welcomePlayFlood.style.left = '0px';
    welcomePlayFlood.style.top = '0px';
    welcomePlayFlood.style.width = '100vw';
    welcomePlayFlood.style.height = '100vh';

    bootTimers.push(setTimeout(startViewportBuildReveal, 390));
  } else {
    startViewportBuildReveal();
  }
}

export function initWelcomeUI() {
  if (!welcomeOverlay) return;

  bindCubeToyInteractions();

  if (welcomePlayBtn) {
    welcomePlayBtn.addEventListener('pointerenter', () => {
      if (!welcomeOverlay.classList.contains('open') || isLaunching || cube.hasInteracted || cube.dragging) return;
      const now = performance.now();
      if (now - cube.lastPlayTeaseAt < 1600) return;
      cube.lastPlayTeaseAt = now;
      // Playful eager spin-hop & sparkle burst above the logo to catch the eye of players heading straight for Play
      cube.arrivalT = 0;
      cube.hopVel = Math.max(cube.hopVel, 15.5);
      cube.squashVel = Math.max(-3.6, cube.squashVel - 2.6);
      cube.angVelY = (Math.random() < 0.5 ? 1 : -1) * 5.8;
      cube.angVelX = -1.8;
      spawnSparks(6, 0.85, -1);
    });
    welcomePlayBtn.addEventListener('click', () => launchGame());
  }

  window.addEventListener('keydown', e => {
    if (!welcomeOverlay.classList.contains('open') || isLaunching) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      launchGame();
    }
  });
}
