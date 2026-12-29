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

// --- 160x160 Pixel-Art Rasterizer State (generous 80px radius so max elastic stretch never clips) ---
const CW = 160;
const CH = 160;
const CX = 80;
const CY = 80;
const SHADOW_Y = 105.5;
const frontTierBuf = new Uint8Array(CW * CH);
const projPts = Array.from({ length: 8 }, () => [0, 0, 0]);
const faceFront = new Uint8Array(6);
const faceTier = new Uint8Array(6);
const scanXs = new Float32Array(8);
const STRETCH_NOTCHES = [0.20, 0.44, 0.68, 0.86];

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
  // 3D directional elastic stretch + asymmetric tip-tug + jello springs
  stretchX: 0,
  stretchY: 0,
  stretchVelX: 0,
  stretchVelY: 0,
  targetStretchX: 0,
  targetStretchY: 0,
  tension: 0,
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

function fillQuad(vIndices, r, g, b, alpha, recordTier) {
  let minY = CH;
  let maxY = -1;
  for (let i = 0; i < 4; i++) {
    const py = projPts[vIndices[i]][1];
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const yStart = Math.max(0, Math.ceil(minY - 0.5));
  const yEnd = Math.min(CH - 1, Math.floor(maxY - 0.5));
  for (let y = yStart; y <= yEnd; y++) {
    const sy = y + 0.5;
    let count = 0;
    for (let i = 0; i < 4; i++) {
      const a = projPts[vIndices[i]];
      const bPt = projPts[vIndices[(i + 1) & 3]];
      const ay = a[1], by = bPt[1];
      if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) {
        const t = (sy - ay) / (by - ay);
        scanXs[count++] = a[0] + t * (bPt[0] - a[0]);
      }
    }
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
      blendPixel(x, y, r, g, b, alpha);
      if (recordTier >= 0) {
        frontTierBuf[rowOff + x] = recordTier;
      }
    }
  }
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

  // Subtle idle float + bounded hop + elastic drag pull + taut high-tension micro-tremor
  const idleBob = cube.dragging ? 0 : Math.sin(cube.time * 2.15) * 1.25;
  const tremorAmp = cube.dragging && cube.tension > 0.68 ? (cube.tension - 0.68) * 1.35 : 0;
  const tremorX = tremorAmp > 0 ? Math.sin(cube.time * 74) * tremorAmp : 0;
  const tremorY = tremorAmp > 0 ? Math.cos(cube.time * 88) * tremorAmp : 0;
  const centerX = CX + cube.pullX + tremorX;
  const centerY = CY + cube.pullY - cube.hop + idleBob + tremorY;

  // Grounding pixel shadow responds dynamically to hop/bob height, elastic pull & stretch width
  const elev = Math.max(0, cube.hop - cube.pullY * 0.45 - idleBob);
  const shadowScale = clamp(1 - elev * 0.022, 0.54, 1.15);
  const shadowStretchW = clamp(1 + Math.abs(cube.stretchX) * 0.32 - cube.squash * 0.26, 0.72, 1.48);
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
  const sY = clamp(1 + cube.squash - spinSquash, 0.66, 1.42);
  const sXZ = 1 / Math.sqrt(sY);

  // 3D directional elastic stretch tensor along the screen pull/rebound vector (3D +Y is up -> negate screen Y)
  const stX = cube.stretchX;
  const stY = -cube.stretchY;
  const stMag = Math.hypot(stX, stY);
  const hasDirStretch = stMag > 0.001;
  const ux = hasDirStretch ? (stX / stMag) : 1;
  const uy = hasDirStretch ? (stY / stMag) : 0;
  const dirLen = 1 + clamp(stMag, 0, 0.74);
  const dirPinch = 1 / Math.sqrt(dirLen);
  const tipBoostPos = 1 + clamp(stMag * 0.24, 0, 0.16);
  const tipBoostNeg = 1 - clamp(stMag * 0.10, 0, 0.07);
  const shear = clamp(cube.shearX, -0.34, 0.34);

  // Project 8 vertices with gentle crisp perspective (preserves exact iconic favicon proportions at rest)
  const focal = 7.4;
  const camDist = 7.4;
  const scalePx = 14.2;
  for (let i = 0; i < 8; i++) {
    const rv = qRotateVec(renderQ, CUBE_VERTS[i]);
    let vx = rv[0] * sXZ;
    let vy = rv[1] * sY;
    let vz = rv[2] * sXZ;

    if (Math.abs(shear) > 0.0005) {
      vx += vy * shear;
    }

    if (hasDirStretch) {
      const along = vx * ux + vy * uy;
      const perpX = vx - along * ux;
      const perpY = vy - along * uy;
      const newAlong = along * dirLen * (along >= 0 ? tipBoostPos : tipBoostNeg);
      vx = ux * newAlong + perpX * dirPinch;
      vy = uy * newAlong + perpY * dirPinch;
      vz *= dirPinch;
    }

    const persp = focal / (camDist - vz);
    // Snap projected vertices to exact pixel centers so quad fills & Bresenham outlines align 100% cleanly
    projPts[i][0] = Math.round(centerX + vx * scalePx * persp) + 0.5;
    projPts[i][1] = Math.round(centerY - vy * scalePx * persp) + 0.5;
    projPts[i][2] = vz;
  }

  // Classify front vs back faces using exact projected 2D winding + compute lighting tiers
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

  // Pass 1: Translucent back-face glass interior shell
  for (let f = 0; f < 6; f++) {
    if (faceFront[f]) continue;
    const tier = Math.min(3, faceTier[f] + 1);
    const c = PAL_TIERS[tier];
    fillQuad(CUBE_FACES[f].v, c[0], c[1], c[2], 0.34, -1);
  }

  // Pass 2: Luminous translucent front faces (exact favicon palette)
  for (let f = 0; f < 6; f++) {
    if (!faceFront[f]) continue;
    const tier = faceTier[f];
    const c = PAL_TIERS[tier];
    fillQuad(CUBE_FACES[f].v, c[0], c[1], c[2], 0.86, tier);
  }

  // Pass 3: Interior back edges seen THROUGH the translucent orange glass!
  // Shaded dynamically one palette step darker than whichever front face they pass behind.
  for (let e = 0; e < 12; e++) {
    const edge = CUBE_EDGES[e];
    if (faceFront[edge[2]] || faceFront[edge[3]]) continue;
    const a = projPts[edge[0]];
    const b = projPts[edge[1]];
    drawLineBresenham(a[0], a[1], b[0], b[1], (px, py) => {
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
    const a = projPts[edge[0]];
    const b = projPts[edge[1]];
    drawLineBresenham(a[0], a[1] - 1, b[0], b[1] - 1, (px, py) => {
      if (px < 0 || px >= CW || py < 0 || py >= CH) return;
      if (frontTierBuf[py * CW + px] === 0) {
        blendPixel(px, py, SPEC_GLINT[0], SPEC_GLINT[1], SPEC_GLINT[2], 0.52);
      }
    });
  }

  // Pass 5: Razor-sharp 1px #000000 exterior silhouette & front edges (matches favicon)
  for (let e = 0; e < 12; e++) {
    const edge = CUBE_EDGES[e];
    if (!faceFront[edge[2]] && !faceFront[edge[3]]) continue;
    const a = projPts[edge[0]];
    const b = projPts[edge[1]];
    drawLineBresenham(a[0], a[1], b[0], b[1], (px, py) => {
      blendPixel(px, py, 0, 0, 0, 1);
    });
  }

  // Pass 6: Crisp playful pixel sparks when poked/spun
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

  // Elastic rubber-band tether & directional stretch springs
  if (cube.dragging) {
    const follow = 1 - Math.exp(-22 * dt);
    cube.pullX += (cube.targetPullX - cube.pullX) * follow;
    cube.pullY += (cube.targetPullY - cube.pullY) * follow;
    cube.stretchX += (cube.targetStretchX - cube.stretchX) * follow;
    cube.stretchY += (cube.targetStretchY - cube.stretchY) * follow;
    cube.pullVelX = 0;
    cube.pullVelY = 0;
    cube.stretchVelX = 0;
    cube.stretchVelY = 0;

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
    const prevPullX = cube.pullX;
    const prevPullY = cube.pullY;
    const kPull = 235;
    const dPull = 11.8;
    cube.pullVelX += (-kPull * cube.pullX - dPull * cube.pullVelX) * dt;
    cube.pullVelY += (-kPull * cube.pullY - dPull * cube.pullVelY) * dt;
    cube.pullX += cube.pullVelX * dt;
    cube.pullY += cube.pullVelY * dt;

    // Detect center-crossing snap recoil after a big elastic stretch -> soft rubbery rebound thud!
    if (cube.recoilArmed) {
      const prevProj = prevPullX * cube.recoilDirX + prevPullY * cube.recoilDirY;
      const curProj = cube.pullX * cube.recoilDirX + cube.pullY * cube.recoilDirY;
      if (prevProj > 0 && curProj <= 0) {
        cube.recoilArmed = false;
        const pan = clamp(cube.pullX / 18, -0.45, 0.45);
        SFX.playCubeBounce(clamp(cube.recoilStrength * 0.85, 0.25, 0.95), pan);
        cube.squashVel = clamp(cube.squashVel + (cube.recoilDirY * 3.8 - Math.abs(cube.recoilDirX) * 2.2), -7.2, 7.2);
        spawnSparks(4, 0.75, 0, -cube.recoilDirX * 0.6, -cube.recoilDirY * 0.6);
      }
    }

    const kStretch = 295;
    const dStretch = 9.8;
    cube.stretchVelX += (-kStretch * cube.stretchX - dStretch * cube.stretchVelX) * dt;
    cube.stretchVelY += (-kStretch * cube.stretchY - dStretch * cube.stretchVelY) * dt;
    cube.stretchX = clamp(cube.stretchX + cube.stretchVelX * dt, -0.78, 0.78);
    cube.stretchY = clamp(cube.stretchY + cube.stretchVelY * dt, -0.78, 0.78);
    cube.tension *= Math.exp(-12 * dt);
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

    // Nonlinear elastic rubber-band stretch along drag vector
    const rawOffX = e.clientX - cube.startX;
    const rawOffY = e.clientY - cube.startY;
    const rawDist = Math.hypot(rawOffX, rawOffY);
    const tension = rawDist > 2 ? Math.tanh(rawDist / 128) : 0;
    const dirX = rawDist > 0.001 ? (rawOffX / rawDist) : 0;
    const dirY = rawDist > 0.001 ? (rawOffY / rawDist) : 0;

    cube.tension = tension;
    cube.targetPullX = dirX * tension * 17.5;
    cube.targetPullY = dirY * tension * 16.0;
    cube.targetStretchX = dirX * tension * 0.64;
    cube.targetStretchY = dirY * tension * 0.64;

    // Trackball 3D spin (free spinning on short/circular drags, subtle torque as elastic tension builds)
    const spinGain = 0.017 * (1 - tension * 0.42);
    const rotY = dx * spinGain;
    const rotX = dy * spinGain;
    const torqueZ = (cube.grabOffNx * dy - cube.grabOffNy * dx) * 0.0045;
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
    cube.shearVelX = clamp(cube.shearVelX + clamp(dx * 0.045, -1.8, 1.8), -6.5, 6.5);

    // Progressive elastic stretch sound notches (rises organically in pitch as you pull farther!)
    const now = performance.now();
    const pan = clamp(cube.targetPullX / 18, -0.5, 0.5);
    let nextNotch = 0;
    for (let i = 0; i < STRETCH_NOTCHES.length; i++) {
      if (tension >= STRETCH_NOTCHES[i]) nextNotch = i + 1;
    }
    if (nextNotch > cube.stretchNotch && (now - cube.lastStretchSfxAt) > 105) {
      cube.stretchNotch = nextNotch;
      cube.lastStretchSfxAt = now;
      SFX.playCubeStretch(tension, pan);
      spawnSparks(2, 0.68, 0, dirX * 0.8, dirY * 0.8);
    } else if (nextNotch < cube.stretchNotch && tension < (STRETCH_NOTCHES[cube.stretchNotch - 1] - 0.10)) {
      cube.stretchNotch = nextNotch;
    }

    // Gentle tactile spin tick when orbiting briskly at low stretch tension
    if (tension < 0.34) {
      cube.spinSoundAccum += stepDist;
      if (cube.spinSoundAccum > 110 && (now - cube.lastSpinSfxAt) > 125) {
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
    if (hitTarget.releasePointerCapture && cube.pointerId != null) {
      try { hitTarget.releasePointerCapture(cube.pointerId); } catch (_) {}
    }
    cube.pointerId = null;
    welcomeCubeCanvas.classList.remove('grabbing');
    if (welcomeCubeWrap) welcomeCubeWrap.classList.remove('active-toy', 'grabbing');

    const pan = clamp(cube.pullX / 18, -0.5, 0.5);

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
      // Elastic rubber-band snap-back + fling!
      cube.angVelX = clamp(cube.angVelX, -18, 18);
      cube.angVelY = clamp(cube.angVelY, -18, 18);
      const flingSpeed = Math.hypot(cube.angVelX, cube.angVelY);
      const stMag = Math.hypot(cube.stretchX, cube.stretchY);
      const releaseTension = clamp(Math.max(cube.tension, stMag / 0.64), 0, 1);

      // Slingshot inward snap impulse so the cube overshoots through center & wobbles like jelly!
      const pullSnap = 6.2 + releaseTension * 5.2;
      cube.pullVelX = -cube.pullX * pullSnap;
      cube.pullVelY = -cube.pullY * pullSnap;

      const stretchSnap = 11.2 + releaseTension * 6.8;
      cube.stretchVelX = -cube.stretchX * stretchSnap;
      cube.stretchVelY = -cube.stretchY * stretchSnap;

      // Cross-axis jelly coupling & shear recoil
      cube.squashVel = clamp(
        cube.squashVel + (Math.abs(cube.stretchX) - Math.abs(cube.stretchY)) * 6.5 + (flingSpeed > 6 ? 2.2 : 0),
        -8.2,
        8.2
      );
      cube.shearVelX = clamp(cube.shearVelX - cube.stretchX * 5.4, -6.5, 6.5);

      const pullLen = Math.hypot(cube.pullX, cube.pullY);
      if (releaseTension > 0.34 && pullLen > 2) {
        cube.recoilArmed = true;
        cube.recoilStrength = releaseTension;
        cube.recoilDirX = cube.pullX / pullLen;
        cube.recoilDirY = cube.pullY / pullLen;
      } else {
        cube.recoilArmed = false;
      }

      if (releaseTension > 0.12 || flingSpeed > 4.2) {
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
  cube.tension = 0;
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
