"use client";

import { useEffect, useRef } from "react";
import { cn } from "~/components/ui/cn";

/**
 * بارش برف در پس‌زمینهٔ هیرو. Snow falls for as long as the hero is mounted,
 * while the drift along the bottom edge fills up for the first 40 seconds and
 * then stays capped — flakes keep landing on it, but it never grows past the
 * limit. Every flake is a small six-armed snow crystal drawn from a cached
 * sprite, slowly spinning as it falls.
 */

/** After this much visible time the bottom drift stops growing. */
export const SNOW_ACCUMULATION_MS = 40_000;

/** Tallest the drift may ever get, as a share of the hero height. */
const MAX_PILE_RATIO = 0.1;
const MAX_PILE_PX = 52;
const MIN_PILE_PX = 20;
const PILE_COLUMNS = 96;
const MAX_DPR = 2;
const SPRITE_SIZE = 64;
const SPRITE_ARM = 28;
const SPRITE_VARIANTS = 3;

type Flake = {
  x: number;
  y: number;
  radius: number;
  speed: number;
  sway: number;
  swaySpeed: number;
  phase: number;
  alpha: number;
  rotation: number;
  spin: number;
  variant: number;
};

type SnowScene = {
  width: number;
  height: number;
  flakes: Flake[];
  profile: Float32Array;
  pileMax: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Draws one six-armed snow crystal, centred on the sprite canvas. */
function drawCrystal(
  ctx: CanvasRenderingContext2D,
  variant: number,
): void {
  const c = SPRITE_SIZE / 2;
  const r = SPRITE_ARM;
  ctx.strokeStyle = "#ffffff";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = variant === 2 ? 2.2 : 2.6;

  for (let arm = 0; arm < 6; arm += 1) {
    const angle = (arm * Math.PI) / 3;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const tip = variant === 1 ? r * 0.86 : r;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.lineTo(c + dx * tip, c + dy * tip);
    ctx.stroke();

    // Side branches on each arm, like a real dendritic crystal.
    const branchPoints =
      variant === 0
        ? [
            { at: 0.48, len: 0.3 },
            { at: 0.74, len: 0.2 },
          ]
        : variant === 1
          ? [{ at: 0.58, len: 0.32 }]
          : [
              { at: 0.42, len: 0.24 },
              { at: 0.66, len: 0.26 },
            ];
    for (const branch of branchPoints) {
      const bx = c + dx * tip * branch.at;
      const by = c + dy * tip * branch.at;
      const len = tip * branch.len;
      for (const side of [-1, 1]) {
        const branchAngle = angle + side * (Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(
          bx + Math.cos(branchAngle) * len,
          by + Math.sin(branchAngle) * len,
        );
        ctx.stroke();
      }
    }
  }

  // A tiny bright core keeps small flakes readable at hero scale.
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(c, c, variant === 2 ? 2.4 : 2.8, 0, Math.PI * 2);
  ctx.fill();
}

function buildCrystalSprites(): HTMLCanvasElement[] {
  const sprites: HTMLCanvasElement[] = [];
  for (let variant = 0; variant < SPRITE_VARIANTS; variant += 1) {
    const sprite = document.createElement("canvas");
    sprite.width = SPRITE_SIZE;
    sprite.height = SPRITE_SIZE;
    const ctx = sprite.getContext("2d");
    if (!ctx) continue;
    drawCrystal(ctx, variant);
    sprites.push(sprite);
  }
  return sprites;
}

/** Smooth, deterministic mound profile in the 0..1 range across the width. */
function buildPileProfile(): Float32Array {
  const profile = new Float32Array(PILE_COLUMNS);
  for (let i = 0; i < PILE_COLUMNS; i += 1) {
    const u = i / (PILE_COLUMNS - 1);
    const wave =
      0.64 +
      0.2 * Math.sin(u * Math.PI * 3.1 + 0.4) +
      0.1 * Math.sin(u * Math.PI * 7.3 + 1.9) +
      0.06 * Math.sin(u * Math.PI * 13.7 + 0.2);
    // Ease the ends down a little so the rounded hero corners stay clean.
    const edge = Math.min(1, Math.min(u, 1 - u) / 0.06);
    profile[i] = clamp(wave, 0.24, 1) * (0.55 + 0.45 * edge);
  }
  return profile;
}

function buildScene(width: number, height: number): SnowScene {
  const count = clamp(Math.round((width * height) / 6_500), 40, 140);
  const flakes: Flake[] = [];
  for (let i = 0; i < count; i += 1) {
    const radius = 2.2 + Math.pow(Math.random(), 1.5) * 4.2;
    flakes.push({
      x: Math.random() * width,
      y: Math.random() * height,
      radius,
      speed: 15 + radius * 6.5 + Math.random() * 14,
      sway: 5 + Math.random() * 16,
      swaySpeed: 0.35 + Math.random() * 0.75,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.45 + Math.random() * 0.5,
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.9,
      variant: Math.floor(Math.random() * SPRITE_VARIANTS),
    });
  }
  const pileMax = clamp(
    height * MAX_PILE_RATIO,
    Math.min(MIN_PILE_PX, height * 0.2),
    MAX_PILE_PX,
  );
  return { width, height, flakes, profile: buildPileProfile(), pileMax };
}

function pileHeightAt(scene: SnowScene, x: number, growth: number): number {
  const { width, profile, pileMax } = scene;
  if (width <= 0 || growth <= 0) return 0;
  const position = clamp(x / width, 0, 1) * (profile.length - 1);
  const index = Math.floor(position);
  const next = Math.min(index + 1, profile.length - 1);
  const fraction = position - index;
  const height =
    profile[index] * (1 - fraction) + profile[next] * fraction;
  return height * pileMax * growth;
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  scene: SnowScene,
  sprites: HTMLCanvasElement[],
  elapsedMs: number,
  deltaSeconds: number,
  staticFrame: boolean,
): void {
  const { width, height, flakes } = scene;
  // Linear growth keeps the drift building at a calm, constant pace and
  // freezes it exactly at the cap when the 40 seconds are up.
  const growth = staticFrame
    ? 1
    : clamp(elapsedMs / SNOW_ACCUMULATION_MS, 0, 1);
  const time = elapsedMs / 1000;

  ctx.clearRect(0, 0, width, height);

  // Drift along the bottom edge: grows until the cap, then holds.
  ctx.beginPath();
  ctx.moveTo(0, height);
  const step = 4;
  for (let x = 0; x <= width + step; x += step) {
    const px = Math.min(x, width);
    ctx.lineTo(px, height - pileHeightAt(scene, px, growth));
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  const pileFill = ctx.createLinearGradient(0, height - scene.pileMax, 0, height);
  pileFill.addColorStop(0, "rgba(255,255,255,0.94)");
  pileFill.addColorStop(1, "rgba(214,230,255,0.72)");
  ctx.fillStyle = pileFill;
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Falling crystals. They keep coming forever and vanish into the drift.
  for (const flake of flakes) {
    if (!staticFrame) {
      flake.y += flake.speed * deltaSeconds;
      flake.rotation += flake.spin * deltaSeconds;
    }
    const surface = height - pileHeightAt(scene, flake.x, growth);
    if (!staticFrame && flake.y + flake.radius >= surface) {
      flake.y = -flake.radius * 2 - Math.random() * 18;
      flake.x = Math.random() * width;
    }
    const sway = staticFrame
      ? 0
      : Math.sin(time * flake.swaySpeed + flake.phase) * flake.sway;
    const x = ((flake.x + sway) % width + width) % width;
    const sprite = sprites[flake.variant];
    if (!sprite) continue;
    const size = flake.radius * 2.4;
    ctx.save();
    ctx.translate(x, flake.y);
    ctx.rotate(flake.rotation);
    ctx.globalAlpha = flake.alpha;
    ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

export function HeroSnow({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const sprites = buildCrystalSprites();
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    let scene: SnowScene | null = null;
    let frameId = 0;
    let lastFrame = 0;
    let inView = true;
    const startedAt = performance.now();

    const draw = (now: number) => {
      frameId = 0;
      if (!scene) return;
      const delta = lastFrame ? Math.min((now - lastFrame) / 1000, 0.05) : 0;
      lastFrame = now;
      drawFrame(ctx, scene, sprites, now - startedAt, delta, false);
      if (shouldRun()) frameId = window.requestAnimationFrame(draw);
    };

    const shouldRun = () => inView && !document.hidden && !reduceMotion;

    const sync = () => {
      if (reduceMotion) {
        if (scene) drawFrame(ctx, scene, sprites, SNOW_ACCUMULATION_MS, 0, true);
        return;
      }
      if (shouldRun()) {
        if (!frameId) {
          lastFrame = 0;
          frameId = window.requestAnimationFrame(draw);
        }
      } else if (frameId) {
        window.cancelAnimationFrame(frameId);
        frameId = 0;
      }
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(0, rect.width);
      const height = Math.max(0, rect.height);
      if (width === 0 || height === 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scene = buildScene(width, height);
      if (reduceMotion) {
        drawFrame(ctx, scene, sprites, SNOW_ACCUMULATION_MS, 0, true);
      } else if (!frameId) {
        lastFrame = 0;
        frameId = window.requestAnimationFrame(draw);
      }
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        inView = entries.some((entry) => entry.isIntersecting);
        sync();
      },
      { threshold: 0 },
    );
    intersectionObserver.observe(canvas);

    const onVisibilityChange = () => sync();
    document.addEventListener("visibilitychange", onVisibilityChange);

    resize();

    return () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-hero-snow=""
      className={cn(
        "pointer-events-none absolute inset-0 h-full w-full",
        className,
      )}
    />
  );
}
