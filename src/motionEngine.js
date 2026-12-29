import { defaultMotionOpts, sanitizeMotionOpts, sanitizeSoundOpts, TILE } from './constants.js';
import { clamp } from './utils.js';

/* =========================================================================
   UNIFIED 2-FRAME + CUSTOM EFFECT (CEL 3) MOTION ENGINE
   Shared by Create Editor Live Preview, local player, and same-area remote peers.
   ========================================================================= */

export function resolveMotionSoundPayload(rawOpts, getSpriteByIdFn = null) {
  const opts = rawOpts && rawOpts.v === 2 ? rawOpts : sanitizeMotionOpts(rawOpts);
  const snd = String((opts && opts.sound) || '').trim();
  if (!snd) return null;
  if (snd.startsWith('custom:')) {
    const id = snd.slice(7).trim();
    const sp = (id && typeof getSpriteByIdFn === 'function') ? getSpriteByIdFn(id) : null;
    if (sp && sp.type === 'SOUND' && sp.soundOpts) {
      return { kind: 'custom', soundId: sp.id, soundOpts: sanitizeSoundOpts(sp.soundOpts) };
    }
    if (opts.soundSnap && typeof opts.soundSnap === 'object') {
      return { kind: 'custom', soundId: id, soundOpts: sanitizeSoundOpts(opts.soundSnap) };
    }
    return null;
  }
  if (snd.startsWith('builtin:')) {
    const name = snd.slice(8).trim();
    return name ? { kind: 'builtin', soundName: name } : null;
  }
  return null;
}

export function hasCanvasPixels(canvas) {
  if (!canvas || !canvas.width || !canvas.height) return false;
  if (typeof canvas._hasNonZeroAlpha === 'boolean') return canvas._hasNonZeroAlpha;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 4) {
        canvas._hasNonZeroAlpha = true;
        return true;
      }
    }
    canvas._hasNonZeroAlpha = false;
    return false;
  } catch (_) {
    return true;
  }
}

export function getMotionFrameDuration(mOpts) {
  const spd = (mOpts && mOpts.frameSpeed) || 'NORMAL';
  if (spd === 'QUICK') return 0.14;
  if (spd === 'LONG') return 0.60;
  return 0.30;
}

export function getMotionPlayDuration(mOpts, hasTwoFrames = true) {
  const opts = mOpts && mOpts.v === 2 ? mOpts : sanitizeMotionOpts(mOpts);
  const mode = opts.motionTime || 'NORMAL';
  if (mode === 'HOLD') return Infinity;

  const frameDur = getMotionFrameDuration(opts);
  const singlePass = hasTwoFrames ? frameDur * 2 : frameDur;
  if (mode === 'ONCE') {
    return Math.max(0.24, singlePass);
  }
  if (mode === 'SHORT') {
    return opts.stops
      ? Math.max(singlePass, 0.85)
      : Math.max(singlePass, 1.0);
  }
  if (mode === 'LONG') {
    return opts.stops
      ? Math.max(frameDur + 2.4, singlePass * 2)
      : Math.max(frameDur * 6, 3.2);
  }
  // NORMAL (default): plays cleanly then automatically returns to the player's body
  if (opts.stops) {
    return Math.max(singlePass, frameDur + Math.max(0.9, frameDur * 2.5));
  }
  return Math.max(frameDur * 4, 1.8);
}

export function getMotionSpokenDuration(mOpts, hasTwoFrames = true) {
  const opts = mOpts && mOpts.v === 2 ? mOpts : sanitizeMotionOpts(mOpts);
  if (opts.motionTime && opts.motionTime !== 'HOLD') {
    return getMotionPlayDuration(opts, hasTwoFrames);
  }
  const spd = (opts && opts.frameSpeed) || 'NORMAL';
  if (spd === 'QUICK') return 1.15;
  if (spd === 'LONG') return 3.2;
  return 2.0;
}

export function getMotionEffectCanvas(sp) {
  if (!sp || !sp._canvases || sp._canvases.length < 3) return null;
  const mOpts = sp.motionOpts || defaultMotionOpts();
  if (mOpts.fxInvisible) return null;
  const c = sp._canvases[2];
  return (c && hasCanvasPixels(c)) ? c : null;
}

/* Evaluates the 2 pose frames (Cel 0 & Cel 1) with timing, STOPS, SOFTLY APPEARS, and clean return to body */
export function resolveMotionFrameState(f1Canvas, f2Canvas, size, elapsed, rawOpts, totalDur = Infinity) {
  const opts = rawOpts && rawOpts.v === 2 ? rawOpts : sanitizeMotionOpts(rawOpts);
  const t = Math.max(0, Number(elapsed) || 0);
  if (Number.isFinite(totalDur) && totalDur > 0 && t >= totalDur) return null;

  const frameDur = getMotionFrameDuration(opts);
  const hasF1 = Boolean(f1Canvas && hasCanvasPixels(f1Canvas));
  const hasF2 = Boolean(f2Canvas && hasCanvasPixels(f2Canvas));
  const primary = hasF1 ? f1Canvas : (hasF2 ? f2Canvas : null);
  if (!primary) return null;

  const rawSoft = opts.frameSpeed === 'QUICK' ? 0.18 : (opts.frameSpeed === 'LONG' ? 0.45 : 0.30);
  const softDur = Number.isFinite(totalDur) ? Math.min(rawSoft, totalDur * 0.28) : rawSoft;
  let overallAlpha = 1;
  if (opts.softlyAppears && softDur > 0.01) {
    const pIn = clamp(t / softDur, 0, 1);
    overallAlpha = pIn * pIn * (3 - 2 * pIn);
    if (Number.isFinite(totalDur) && totalDur > softDur * 1.2) {
      const rem = totalDur - t;
      if (rem < softDur) {
        const pOut = clamp(rem / softDur, 0, 1);
        overallAlpha *= pOut * pOut * (3 - 2 * pOut);
      }
    }
  }

  if (!hasF1 || !hasF2) {
    return {
      canvasA: primary,
      alphaA: overallAlpha,
      canvasB: null,
      alphaB: 0,
      overallAlpha,
      frameIdx: hasF1 ? 0 : 1,
      size: size || TILE,
      replacesBody: opts.replacesBody !== false
    };
  }

  // Two active pose frames: Frame 1 (0) and Frame 2 (1)
  if (opts.stops) {
    if (opts.softlyAppears) {
      const xfadeSpan = Math.min(0.28, frameDur * 0.55);
      const mix = clamp((t - (frameDur - xfadeSpan * 0.5)) / Math.max(0.05, xfadeSpan), 0, 1);
      if (mix <= 0.001) {
        return { canvasA: f1Canvas, alphaA: overallAlpha, canvasB: null, alphaB: 0, overallAlpha, frameIdx: 0, size: size || TILE, replacesBody: opts.replacesBody !== false };
      }
      if (mix >= 0.999) {
        return { canvasA: f2Canvas, alphaA: overallAlpha, canvasB: null, alphaB: 0, overallAlpha, frameIdx: 1, size: size || TILE, replacesBody: opts.replacesBody !== false };
      }
      return {
        canvasA: f1Canvas,
        alphaA: overallAlpha * (1 - mix),
        canvasB: f2Canvas,
        alphaB: overallAlpha * mix,
        overallAlpha,
        frameIdx: mix >= 0.5 ? 1 : 0,
        size: size || TILE,
        replacesBody: opts.replacesBody !== false
      };
    }
    const onF2 = t >= frameDur;
    return {
      canvasA: onF2 ? f2Canvas : f1Canvas,
      alphaA: overallAlpha,
      canvasB: null,
      alphaB: 0,
      overallAlpha,
      frameIdx: onF2 ? 1 : 0,
      size: size || TILE,
      replacesBody: opts.replacesBody !== false
    };
  }

  // Looping between Frame 1 and Frame 2
  const cyclePos = (t / frameDur) % 2;
  if (opts.softlyAppears) {
    const mix = 0.5 - 0.5 * Math.cos(cyclePos * Math.PI); // 0 -> 1 -> 0 smooth wave
    return {
      canvasA: f1Canvas,
      alphaA: overallAlpha * (1 - mix),
      canvasB: f2Canvas,
      alphaB: overallAlpha * mix,
      overallAlpha,
      frameIdx: mix >= 0.5 ? 1 : 0,
      size: size || TILE,
      replacesBody: opts.replacesBody !== false
    };
  }

  const onF2 = cyclePos >= 1;
  return {
    canvasA: onF2 ? f2Canvas : f1Canvas,
    alphaA: overallAlpha,
    canvasB: null,
    alphaB: 0,
    overallAlpha,
    frameIdx: onF2 ? 1 : 0,
    size: size || TILE,
    replacesBody: opts.replacesBody !== false
  };
}

export function resolveSpriteMotionFrameState(mSp, elapsed, totalDur = Infinity) {
  if (!mSp || !mSp._canvases || mSp._canvases.length === 0) return null;
  const f1 = mSp._canvases[0] || null;
  const f2 = mSp._canvases.length > 1 ? mSp._canvases[1] : null;
  return resolveMotionFrameState(f1, f2, mSp.size || TILE, elapsed, mSp.motionOpts, totalDur);
}

/* =========================================================================
   CUSTOM EFFECT (CEL 3) PARTICLE PHYSICS & RENDERING
   ========================================================================= */
const MAX_MOTION_EFFECTS = 96;

function getEffectSpeedMul(fxSpeed) {
  if (fxSpeed === 'SLOW') return 0.48;
  if (fxSpeed === 'FAST') return 1.92;
  return 1.0;
}

function getEffectLifeRange(fxLifetime) {
  if (fxLifetime === 'VERY BRIEF') return [0.26, 0.42];
  if (fxLifetime === 'BRIEF') return [0.54, 0.78];
  return [1.15, 1.55];
}

function getBaseDirectionAngle(fxDir, dir) {
  if (fxDir === 'FORWARD') return dir >= 0 ? -0.06 : Math.PI + 0.06;
  if (fxDir === 'BACKWARD') return dir >= 0 ? Math.PI + 0.06 : -0.06;
  if (fxDir === 'DIAGONAL') return dir >= 0 ? -Math.PI * 0.25 : -Math.PI * 0.75;
  if (fxDir === 'DOWNWARD') return Math.PI * 0.5;
  return -Math.PI * 0.5; // UPWARD
}

export function spawnMotionEffectsInto(list, effectCanvas, drawSize, rawOpts, cx, footY, facing = 1, opts = null) {
  if (!Array.isArray(list) || !effectCanvas) return 0;
  const mOpts = rawOpts && rawOpts.v === 2 ? rawOpts : sanitizeMotionOpts(rawOpts);
  if (mOpts.fxInvisible) return 0;

  const dir = facing < 0 ? -1 : 1;
  const scale = (opts && Number.isFinite(opts.scale)) ? opts.scale : 1;
  const maxCap = (opts && Number.isFinite(opts.maxCount)) ? opts.maxCount : MAX_MOTION_EFFECTS;
  const burstBatch = Boolean(opts && opts.batch);

  const style = mOpts.fxStyle || 'RISE';
  const fxDir = mOpts.fxDir || 'UPWARD';
  const spdMul = getEffectSpeedMul(mOpts.fxSpeed);
  const [lifeMin, lifeMax] = getEffectLifeRange(mOpts.fxLifetime);
  const amount = mOpts.fxAmount || 'NORMAL';

  let count = 1;
  if (amount === 'SINGULAR') {
    count = 1;
  } else if (burstBatch || mOpts.fxAtOnce || style === 'BURSTS' || style === 'BRISTLES') {
    count = amount === 'MORE' ? 8 : 4;
  } else {
    count = amount === 'MORE' ? 2 : 1;
  }

  const baseAng = getBaseDirectionAngle(fxDir, dir);
  const dim = (drawSize || 29) * scale;
  const bodyCy = footY - dim * 0.5;
  const radialFull = (style === 'BURSTS' || style === 'BRISTLES') && fxDir === 'UPWARD';

  let spawned = 0;
  for (let i = 0; i < count; i++) {
    if (list.length >= maxCap) list.shift();

    let ang = baseAng;
    let speed = 34 * spdMul * scale;
    let sx = cx;
    let sy = bodyCy;
    let grav = 0;
    let drag = 0.6;

    if (style === 'BURSTS') {
      if (radialFull) {
        ang = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.42;
      } else {
        const fan = count > 1 ? ((i / (count - 1)) - 0.5) * 1.15 : 0;
        ang = baseAng + fan + (Math.random() - 0.5) * 0.25;
      }
      speed = (52 + Math.random() * 26) * spdMul * scale;
      drag = mOpts.fxLightweight ? 2.4 : 1.5;
      grav = mOpts.fxLightweight ? -14 * scale : (fxDir === 'DOWNWARD' ? 68 * scale : 24 * scale);
    } else if (style === 'FLOWS') {
      ang = baseAng + (Math.random() - 0.5) * 0.28;
      speed = (46 + Math.random() * 14) * spdMul * scale;
      drag = mOpts.fxLightweight ? 0.5 : 0.25;
      grav = mOpts.fxLightweight ? -10 * scale : 0;
    } else if (style === 'BRISTLES') {
      if (radialFull) {
        ang = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.35;
      } else {
        ang = baseAng + (Math.random() - 0.5) * 1.35;
      }
      const edgeR = dim * 0.28;
      sx += Math.cos(ang) * edgeR;
      sy += Math.sin(ang) * edgeR * 0.85;
      speed = (24 + Math.random() * 14) * spdMul * scale;
      drag = 3.2; // darts outward like bristling aura then settles!
      grav = mOpts.fxLightweight ? -12 * scale : 0;
    } else {
      // RISE (default gentle floating effect)
      ang = baseAng + (Math.random() - 0.5) * (amount === 'SINGULAR' && !mOpts.fxRandomPos ? 0.04 : 0.34);
      speed = (22 + Math.random() * 12) * spdMul * scale;
      drag = mOpts.fxLightweight ? 1.1 : 0.45;
      grav = mOpts.fxLightweight ? -18 * scale : (fxDir === 'DOWNWARD' ? 42 * scale : 0);
    }

    if (mOpts.fxRandomPos) {
      sx += (Math.random() - 0.5) * dim * 0.95;
      sy += (Math.random() - 0.5) * dim * 0.85;
    } else if (style === 'FLOWS' && count > 1) {
      sx += (Math.random() - 0.5) * dim * 0.24;
      sy += (Math.random() - 0.5) * dim * 0.24;
    }

    const vx = Math.cos(ang) * speed;
    const vy = Math.sin(ang) * speed;
    const maxLife = lifeMin + Math.random() * (lifeMax - lifeMin);
    const omega = mOpts.fxRotates
      ? ((Math.random() < 0.5 ? -1 : 1) * (3.2 + Math.random() * 3.0) * (0.65 + 0.45 * spdMul))
      : 0;

    // Perpendicular unit vector for ZIG ZAG oscillation
    const perpX = -Math.sin(ang);
    const perpY = Math.cos(ang);

    list.push({
      canvas: effectCanvas,
      size: dim,
      x: sx,
      y: sy,
      vx,
      vy,
      grav,
      drag,
      age: 0,
      maxLife,
      rot: 0,
      omega,
      flipX: !mOpts.fxNonFlipping && dir < 0,
      bright: Boolean(mOpts.fxBright),
      behind: Boolean(mOpts.fxBehindBody),
      fadeIn: Boolean(mOpts.fxFadeIn),
      lightweight: Boolean(mOpts.fxLightweight),
      zigZag: Boolean(mOpts.fxZigZag),
      zigPhase: Math.random() * Math.PI * 2,
      zigFreq: (10 + Math.random() * 4) * (0.75 + 0.3 * spdMul),
      zigAmp: (4.5 + Math.random() * 2.5) * scale,
      perpX,
      perpY,
      swayPhase: Math.random() * Math.PI * 2,
      scale
    });
    spawned++;
  }
  return spawned;
}

export function stepMotionEffectList(list, dt) {
  if (!Array.isArray(list) || list.length === 0) return;
  const stepDt = clamp(Number(dt) || 0, 0, 0.08);
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    p.age += stepDt;
    if (p.age >= p.maxLife) {
      list.splice(i, 1);
      continue;
    }
    const damp = Math.exp(-p.drag * stepDt);
    p.vx *= damp;
    p.vy = p.vy * damp + p.grav * stepDt;
    if (p.lightweight) {
      p.x += Math.sin(p.age * 4.2 + p.swayPhase) * 9 * (p.scale || 1) * stepDt;
    }
    p.x += p.vx * stepDt;
    p.y += p.vy * stepDt;
    p.rot += p.omega * stepDt;
  }
}

export function drawMotionEffectList(ctx, list, behindOnly) {
  if (!ctx || !Array.isArray(list) || list.length === 0) return;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (!p || !p.canvas) continue;
    if (Boolean(p.behind) !== Boolean(behindOnly)) continue;

    const u = clamp(p.age / Math.max(0.05, p.maxLife), 0, 1);
    let alpha = 1;
    if (p.fadeIn && u < 0.28) {
      alpha *= u / 0.28;
    }
    if (u > 0.65) {
      alpha *= clamp((1 - u) / 0.35, 0, 1);
    }
    if (alpha <= 0.01) continue;

    let drawX = p.x;
    let drawY = p.y;
    if (p.zigZag) {
      // Crisp triangular/sine zig-zag perpendicular to travel vector
      const tri = Math.asin(Math.sin(p.age * p.zigFreq + p.zigPhase)) * (2 / Math.PI);
      drawX += p.perpX * tri * p.zigAmp;
      drawY += p.perpY * tri * p.zigAmp;
    }

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    if (p.bright) ctx.globalCompositeOperation = 'lighter';
    ctx.translate(drawX, drawY);
    if (Math.abs(p.rot) > 0.002) ctx.rotate(p.rot);
    if (p.flipX) ctx.scale(-1, 1);
    ctx.drawImage(p.canvas, -p.size * 0.5, -p.size * 0.5, p.size, p.size);
    ctx.restore();
  }
  ctx.restore();
}

/* Stateful periodic emitter helper for local player, remote peers, and Create preview */
export function tickMotionEmitter(emitter, effectCanvas, drawSize, rawOpts, list, cx, footY, facing, dt, elapsed, opts = null) {
  if (!emitter || !effectCanvas || !Array.isArray(list)) return;
  const mOpts = rawOpts && rawOpts.v === 2 ? rawOpts : sanitizeMotionOpts(rawOpts);
  if (mOpts.fxInvisible) return;

  const frameDur = getMotionFrameDuration(mOpts);
  const startDelay = mOpts.fxDelayedStart ? frameDur : 0;
  if (elapsed < startDelay) return;

  const style = mOpts.fxStyle || 'RISE';
  const amount = mOpts.fxAmount || 'NORMAL';
  const spdMul = getEffectSpeedMul(mOpts.fxSpeed);

  // Determine cadence between emissions
  let interval = 0.34;
  if (style === 'BURSTS') {
    interval = amount === 'MORE' ? 0.85 : (amount === 'SINGULAR' ? 1.1 : 1.05);
  } else if (style === 'FLOWS') {
    interval = amount === 'MORE' ? 0.11 : (amount === 'SINGULAR' ? 0.55 : 0.22);
  } else if (style === 'BRISTLES') {
    interval = amount === 'MORE' ? 0.45 : (amount === 'SINGULAR' ? 0.85 : 0.65);
  } else {
    // RISE
    interval = amount === 'MORE' ? 0.16 : (amount === 'SINGULAR' ? 0.85 : 0.34);
  }
  if (mOpts.fxAtOnce && (style === 'FLOWS' || style === 'RISE')) {
    interval *= 2.2;
  }
  if (spdMul > 1.2) interval *= 0.78;
  else if (spdMul < 0.7) interval *= 1.32;

  // Initial emission once delay has elapsed
  if (!emitter.started) {
    emitter.started = true;
    emitter.fxTick = 0;
    spawnMotionEffectsInto(list, effectCanvas, drawSize, mOpts, cx, footY, facing, {
      ...(opts || {}),
      batch: Boolean(mOpts.fxAtOnce || style === 'BURSTS' || style === 'BRISTLES')
    });
    return;
  }

  // If STOPS + (SINGULAR or AT ONCE or BURSTS), emit once cleanly instead of repeating forever
  if (mOpts.stops && (amount === 'SINGULAR' || mOpts.fxAtOnce || style === 'BURSTS')) {
    return;
  }

  emitter.fxTick = (emitter.fxTick || 0) + dt;
  if (emitter.fxTick >= interval) {
    emitter.fxTick -= interval;
    spawnMotionEffectsInto(list, effectCanvas, drawSize, mOpts, cx, footY, facing, {
      ...(opts || {}),
      batch: Boolean(mOpts.fxAtOnce || style === 'BURSTS' || style === 'BRISTLES')
    });
  }
}
