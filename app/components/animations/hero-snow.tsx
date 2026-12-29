import type { CSSProperties } from "react";
import { cn } from "~/components/ui/cn";

/**
 * بارش برف در پس‌زمینهٔ هیرو. Snow crystals fall for as long as the hero is
 * mounted, while the drift along the bottom edge fills up for the first 40
 * seconds and then stays capped. The whole scene is plain DOM + CSS
 * animations, so it paints with the server-rendered hero and does not wait
 * for hydration on a slow connection.
 */

const FLAKE_COUNT = 56;

type FlakeSpec = {
  variant: number;
  reverse: boolean;
  style: CSSProperties;
};

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function buildFlakes(): FlakeSpec[] {
  const random = seededRandom(20261229);
  const flakes: FlakeSpec[] = [];
  for (let index = 0; index < FLAKE_COUNT; index += 1) {
    const size = 5 + Math.pow(random(), 1.5) * 9;
    const duration = 8 + random() * 10;
    const delay = -random() * duration;
    const sway = 5 + random() * 16;
    const swayDuration = 2.6 + random() * 3;
    const swayDelay = -random() * swayDuration;
    const spinDuration = 5 + random() * 10;
    const opacity = 0.45 + random() * 0.5;
    const x = random() * 100;
    flakes.push({
      variant: Math.floor(random() * 3),
      reverse: random() > 0.5,
      style: {
        "--x": `${x.toFixed(2)}%`,
        "--size": `${size.toFixed(2)}px`,
        "--dur": `${duration.toFixed(2)}s`,
        "--delay": `${delay.toFixed(2)}s`,
        "--sway": `${sway.toFixed(2)}px`,
        "--sway-dur": `${swayDuration.toFixed(2)}s`,
        "--sway-delay": `${swayDelay.toFixed(2)}s`,
        "--spin-dur": `${spinDuration.toFixed(2)}s`,
        "--opacity": opacity.toFixed(2),
      } as CSSProperties,
    });
  }
  return flakes;
}

const FLAKES = buildFlakes();

const PILE_SAMPLES = 48;

function buildPileClipPath(): string {
  const points: string[] = ["0% 100%"];
  for (let index = 0; index <= PILE_SAMPLES; index += 1) {
    const u = index / PILE_SAMPLES;
    const wave =
      0.64 +
      0.2 * Math.sin(u * Math.PI * 3.1 + 0.4) +
      0.1 * Math.sin(u * Math.PI * 7.3 + 1.9) +
      0.06 * Math.sin(u * Math.PI * 13.7 + 0.2);
    const edge = Math.min(1, Math.min(u, 1 - u) / 0.06);
    const height = Math.min(Math.max(wave, 0.24), 1) * (0.55 + 0.45 * edge);
    points.push(
      `${(u * 100).toFixed(2)}% ${((1 - height) * 100).toFixed(2)}%`,
    );
  }
  points.push("100% 100%");
  return `polygon(${points.join(", ")})`;
}

const PILE_CLIP_PATH = buildPileClipPath();

export function HeroSnow({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-hero-snow=""
      className={cn("hero-snow", className)}
    >
      {FLAKES.map((flake, index) => (
        <span key={index} className="hero-snow-flake" style={flake.style}>
          <span className="hero-snow-sway">
            <span
              className={cn(
                "hero-snow-crystal",
                `hero-snow-crystal--${flake.variant}`,
                flake.reverse && "hero-snow-crystal--reverse",
              )}
            />
          </span>
        </span>
      ))}
      <div
        className="hero-snow-pile"
        style={{ clipPath: PILE_CLIP_PATH }}
      />
    </div>
  );
}
