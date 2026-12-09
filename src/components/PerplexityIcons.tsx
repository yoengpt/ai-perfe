import React, { useEffect, useId, useRef } from 'react';
import { BotAvatar } from 'bot-avatars';

type IconProps = { className?: string; strokeWidth?: number };

export type MascotState = 'idle' | 'working' | 'sleeping';

const MASCOT_POINTS = 96;
const TWO_PI = Math.PI * 2;
const MASCOT_INK = '#1d1233';

interface MascotShape {
  name: string;
  color: [number, number, number];
  points: [number, number][];
  eyes: [[number, number, number, number, number], [number, number, number, number, number]];
  mouth: [number, number, number, number];
}

function wrapAngleDiff(a: number, b: number): number {
  const diff = Math.abs(a - b) % TWO_PI;
  return diff > Math.PI ? TWO_PI - diff : diff;
}

function smoothRadial(radii: number[], k: number, iterations: number): number[] {
  for (let q = 0; q < iterations; q++) {
    const copy = radii.slice();
    for (let i = 0; i < MASCOT_POINTS; i++) {
      let sum = 0;
      for (let j = -k; j <= k; j++) {
        sum += copy[(i + j + MASCOT_POINTS) % MASCOT_POINTS];
      }
      radii[i] = sum / (2 * k + 1);
    }
  }
  return radii;
}

function centerPolygon(points: [number, number][]): [number, number][] {
  let minX = 1e9;
  let maxX = -1e9;
  let minY = 1e9;
  let maxY = -1e9;
  for (const pt of points) {
    if (pt[0] < minX) minX = pt[0];
    if (pt[0] > maxX) maxX = pt[0];
    if (pt[1] < minY) minY = pt[1];
    if (pt[1] > maxY) maxY = pt[1];
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return points.map((pt) => [pt[0] - cx, pt[1] - cy]);
}

function buildRadialShape(fn: (t: number) => number, smooth?: [number, number]): [number, number][] {
  const radii: number[] = [];
  for (let i = 0; i < MASCOT_POINTS; i++) {
    radii.push(fn((i / MASCOT_POINTS) * TWO_PI));
  }
  if (smooth) smoothRadial(radii, smooth[0], smooth[1]);
  return centerPolygon(
    radii.map((r, i) => {
      const t = (i / MASCOT_POINTS) * TWO_PI;
      return [r * Math.sin(t), -r * Math.cos(t)];
    }),
  );
}

function buildParametricShape(fn: (t: number) => [number, number]): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < MASCOT_POINTS; i++) {
    pts.push(fn((i / MASCOT_POINTS) * TWO_PI));
  }
  return centerPolygon(pts);
}

const HEART_SCALE = 6.2;

const MASCOT_SHAPES: MascotShape[] = [
  {
    name: 'Hati',
    color: [255, 79, 135],
    points: buildParametricShape((t) => {
      const s = Math.sin(t);
      return [
        HEART_SCALE * 16 * s * s * s,
        -HEART_SCALE * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)),
      ];
    }),
    eyes: [
      [-26, -8, 11, 14, 0],
      [26, -8, 11, 14, 0],
    ],
    mouth: [0, 24, 24, 9],
  },
  {
    name: 'Bintang',
    color: [255, 196, 0],
    points: buildRadialShape((t) => 68 + 36 * Math.cos(5 * t), [1, 2]),
    eyes: [
      [-20, 2, 9, 12, 0],
      [20, 2, 9, 12, 0],
    ],
    mouth: [0, 26, 18, 8],
  },
  {
    name: 'Kapsul',
    color: [138, 92, 255],
    points: buildRadialShape((t) => {
      const n = 3;
      const a = 64;
      const b = 116;
      return Math.pow(Math.pow(Math.abs(Math.sin(t)) / a, n) + Math.pow(Math.abs(Math.cos(t)) / b, n), -1 / n);
    }),
    eyes: [
      [-20, -34, 10, 14, 0],
      [20, -34, 10, 14, 0],
    ],
    mouth: [0, -6, 20, 8],
  },
  {
    name: 'Kucing',
    color: [20, 198, 198],
    points: buildRadialShape(
      (t) =>
        88 +
        36 * Math.exp(-Math.pow(wrapAngleDiff(t, 0.78) / 0.3, 2)) +
        36 * Math.exp(-Math.pow(wrapAngleDiff(t, -0.78) / 0.3, 2)),
      [1, 2],
    ),
    eyes: [
      [-30, 12, 12, 16, 0],
      [30, 12, 12, 16, 0],
    ],
    mouth: [0, 38, 20, 8],
  },
  {
    name: 'Permata',
    color: [58, 160, 255],
    points: buildRadialShape((t) => {
      const n = 1.25;
      const a = 84;
      const b = 116;
      return Math.pow(Math.pow(Math.abs(Math.sin(t)) / a, n) + Math.pow(Math.abs(Math.cos(t)) / b, n), -1 / n);
    }, [3, 3]),
    eyes: [
      [-18, -4, 9, 12, 0],
      [18, -4, 9, 12, 0],
    ],
    mouth: [0, 20, 16, 6],
  },
  {
    name: 'Bunga',
    color: [150, 215, 0],
    points: buildRadialShape((t) => 76 + 16 * Math.cos(6 * t)),
    eyes: [
      [-20, -4, 10, 13, 0],
      [20, -4, 10, 13, 0],
    ],
    mouth: [0, 20, 18, 9],
  },
];

function catmullRomPath(pts: [number, number][]): string {
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < MASCOT_POINTS; i++) {
    const a = pts[(i - 1 + MASCOT_POINTS) % MASCOT_POINTS];
    const b = pts[i];
    const c = pts[(i + 1) % MASCOT_POINTS];
    const e = pts[(i + 2) % MASCOT_POINTS];
    d += `C${(b[0] + (c[0] - a[0]) / 6).toFixed(1)} ${(b[1] + (c[1] - a[1]) / 6).toFixed(1)} ${(c[0] - (e[0] - b[0]) / 6).toFixed(1)} ${(c[1] - (e[1] - b[1]) / 6).toFixed(1)} ${c[0].toFixed(1)} ${c[1].toFixed(1)}`;
  }
  return `${d}Z`;
}

function easeBackOut(t: number): number {
  const c1 = 1.9;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

const STATIC_MASCOT_PATH = catmullRomPath(MASCOT_SHAPES[0].points);
const STATIC_MASCOT_COLOR = `rgb(${MASCOT_SHAPES[0].color.join(',')})`;

export function PerfelynixLogoMark({
  className = 'w-7 h-7',
  animated = true,
  state = 'idle',
  interactive = true,
}: {
  className?: string;
  animated?: boolean;
  state?: MascotState;
  interactive?: boolean;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const sqRef = useRef<SVGGElement | null>(null);
  const bodyRef = useRef<SVGPathElement | null>(null);
  const eye0Ref = useRef<SVGGElement | null>(null);
  const eye1Ref = useRef<SVGGElement | null>(null);
  const mouthRef = useRef<SVGPathElement | null>(null);

  const curShapeRef = useRef(0);
  const lastUserRef = useRef(0);
  const lastTapMsRef = useRef(0);
  const triggerMorphRef = useRef<((idx: number) => void) | null>(null);
  const stateRef = useRef<MascotState>(state);
  stateRef.current = state;

  const triggerUserMorph = () => {
    if (!interactive || !animated) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - lastTapMsRef.current < 250) return;
    lastTapMsRef.current = now;
    lastUserRef.current = Date.now();
    triggerMorphRef.current?.((curShapeRef.current + 1) % MASCOT_SHAPES.length);
  };

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!animated || prefersReduced) {
      triggerMorphRef.current = null;
      return;
    }

    const initial = MASCOT_SHAPES[curShapeRef.current];
    const curState = {
      points: initial.points.map((p): [number, number] => [p[0], p[1]]),
      color: [...initial.color] as [number, number, number],
      eyes: [
        [...initial.eyes[0]] as [number, number, number, number, number],
        [...initial.eyes[1]] as [number, number, number, number, number],
      ] as [[number, number, number, number, number], [number, number, number, number, number]],
      mouth: [...initial.mouth] as [number, number, number, number],
    };

    const look: [number, number] = [0, 0];
    let blink = stateRef.current === 'sleeping' ? 0.14 : 1;
    let sq: [number, number] = [1, 1];
    let morphToken = 0;
    let morphRafId = 0;
    let drawRafId = 0;
    let blinkOuterTimer: number | undefined;
    let blinkInnerTimer: number | undefined;
    let disposed = false;

    const draw = () => {
      if (disposed) return;
      const bodyEl = bodyRef.current;
      const mouthEl = mouthRef.current;
      const sqEl = sqRef.current;
      const e0El = eye0Ref.current;
      const e1El = eye1Ref.current;
      if (!bodyEl || !mouthEl || !sqEl || !e0El || !e1El) return;

      bodyEl.setAttribute('d', catmullRomPath(curState.points));
      bodyEl.setAttribute(
        'fill',
        `rgb(${Math.round(curState.color[0])},${Math.round(curState.color[1])},${Math.round(curState.color[2])})`,
      );

      const eyeEls = [e0El, e1El];
      for (let k = 0; k < 2; k++) {
        const e = curState.eyes[k];
        const g = eyeEls[k];
        const ellipse = g.children[0] as SVGEllipseElement | undefined;
        const circle = g.children[1] as SVGCircleElement | undefined;
        if (ellipse) {
          ellipse.setAttribute('rx', String(e[2]));
          ellipse.setAttribute('ry', String(e[3]));
        }
        if (circle) {
          circle.setAttribute('cx', String(e[2] * 0.35));
          circle.setAttribute('cy', String(-e[3] * 0.38));
          circle.setAttribute('r', String(e[2] * 0.3));
        }
        const effectiveBlink = stateRef.current === 'sleeping' ? 0.14 : blink;
        g.setAttribute(
          'transform',
          `translate(${(e[0] + look[0] * 9).toFixed(2)} ${(e[1] + look[1] * 8).toFixed(2)}) rotate(${e[4]}) scale(1 ${effectiveBlink})`,
        );
      }

      const m = curState.mouth;
      mouthEl.setAttribute('d', `M${(-m[2] / 2).toFixed(2)} 0Q0 ${(m[3] * 2).toFixed(2)} ${(m[2] / 2).toFixed(2)} 0`);
      mouthEl.setAttribute(
        'transform',
        `translate(${(m[0] + look[0] * 5).toFixed(2)} ${(m[1] + look[1] * 4).toFixed(2)})`,
      );
      sqEl.setAttribute('transform', `scale(${sq[0].toFixed(4)} ${sq[1].toFixed(4)})`);
    };

    const scheduleDraw = () => {
      if (disposed || drawRafId) return;
      drawRafId = window.requestAnimationFrame(() => {
        drawRafId = 0;
        draw();
      });
    };

    const go = (nextIdx: number) => {
      if (disposed) return;
      curShapeRef.current = nextIdx;
      const from = {
        points: curState.points.map((p): [number, number] => [p[0], p[1]]),
        color: [...curState.color] as [number, number, number],
        eyes: [
          [...curState.eyes[0]] as [number, number, number, number, number],
          [...curState.eyes[1]] as [number, number, number, number, number],
        ],
        mouth: [...curState.mouth] as [number, number, number, number],
      };
      const target = MASCOT_SHAPES[nextIdx];
      const t0 = performance.now();
      const durationMs = stateRef.current === 'working' ? 580 : 750;
      const myToken = ++morphToken;
      if (morphRafId) {
        window.cancelAnimationFrame(morphRafId);
        morphRafId = 0;
      }

      const step = (now: number) => {
        if (disposed || morphToken !== myToken) return;
        const p = Math.min(1, (now - t0) / durationMs);
        const k = easeBackOut(p);
        for (let j = 0; j < MASCOT_POINTS; j++) {
          curState.points[j][0] = from.points[j][0] + (target.points[j][0] - from.points[j][0]) * k;
          curState.points[j][1] = from.points[j][1] + (target.points[j][1] - from.points[j][1]) * k;
        }
        const kc = Math.max(0, Math.min(1, k));
        for (let j = 0; j < 3; j++) {
          curState.color[j] = Math.max(0, Math.min(255, from.color[j] + (target.color[j] - from.color[j]) * kc));
        }
        for (let a = 0; a < 2; a++) {
          for (let j = 0; j < 5; j++) {
            curState.eyes[a][j] = from.eyes[a][j] + (target.eyes[a][j] - from.eyes[a][j]) * k;
          }
        }
        for (let j = 0; j < 4; j++) {
          curState.mouth[j] = from.mouth[j] + (target.mouth[j] - from.mouth[j]) * k;
        }
        const s = 0.14 * Math.sin(p * Math.PI * 2.5) * (1 - p);
        sq = [1 + s, 1 - s];
        draw();
        if (p < 1) {
          morphRafId = window.requestAnimationFrame(step);
        } else {
          morphRafId = 0;
          sq = [1, 1];
          draw();
        }
      };
      step(t0);
    };

    triggerMorphRef.current = go;

    const handlePointerMove = (ev: PointerEvent) => {
      if (disposed || stateRef.current === 'sleeping') return;
      const svgEl = svgRef.current;
      if (!svgEl) return;
      const r = svgEl.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const halfW = window.innerWidth / 2 || 1;
      const halfH = window.innerHeight / 2 || 1;
      const dx = (ev.clientX - (r.left + r.width / 2)) / halfW;
      const dy = (ev.clientY - (r.top + r.height / 2)) / halfH;
      look[0] = Math.max(-1, Math.min(1, dx));
      look[1] = Math.max(-1, Math.min(1, dy));
      scheduleDraw();
    };

    const scheduleBlink = () => {
      if (disposed) return;
      blinkOuterTimer = window.setTimeout(() => {
        if (disposed) return;
        if (stateRef.current !== 'sleeping') {
          blink = 0.1;
          scheduleDraw();
          blinkInnerTimer = window.setTimeout(() => {
            if (disposed) return;
            blink = 1;
            scheduleDraw();
            scheduleBlink();
          }, 130);
        } else {
          scheduleBlink();
        }
      }, 2400 + Math.random() * 2600);
    };

    const cycleIntervalMs = state === 'working' ? 1600 : 2600;
    const autoCycleTimer =
      state === 'sleeping'
        ? undefined
        : window.setInterval(() => {
            if (disposed || stateRef.current === 'sleeping') return;
            if (Date.now() - lastUserRef.current > 3500) {
              go((curShapeRef.current + 1) % MASCOT_SHAPES.length);
            }
          }, cycleIntervalMs);

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    scheduleBlink();
    draw();

    return () => {
      disposed = true;
      triggerMorphRef.current = null;
      window.removeEventListener('pointermove', handlePointerMove);
      if (morphRafId) window.cancelAnimationFrame(morphRafId);
      if (drawRafId) window.cancelAnimationFrame(drawRafId);
      if (blinkOuterTimer !== undefined) window.clearTimeout(blinkOuterTimer);
      if (blinkInnerTimer !== undefined) window.clearTimeout(blinkInnerTimer);
      if (autoCycleTimer !== undefined) window.clearInterval(autoCycleTimer);
    };
  }, [animated, state]);

  const shape0 = MASCOT_SHAPES[0];

  return (
    <svg
      ref={svgRef}
      viewBox="-160 -160 320 320"
      xmlns="http://www.w3.org/2000/svg"
      role={interactive && animated ? 'button' : 'img'}
      tabIndex={interactive && animated ? 0 : undefined}
      aria-label="perfelyniX's"
      onPointerDown={interactive && animated ? triggerUserMorph : undefined}
      onClick={interactive && animated ? triggerUserMorph : undefined}
      onKeyDown={
        interactive && animated
          ? (ev) => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                triggerUserMorph();
              }
            }
          : undefined
      }
      className={`overflow-visible select-none ${interactive && animated ? 'cursor-pointer touch-manipulation focus:outline-none' : ''} ${className}`}
    >
      <g className={animated && state !== 'sleeping' ? 'animate-mascot-bob' : undefined}>
        <g ref={sqRef}>
          <path ref={bodyRef} d={STATIC_MASCOT_PATH} fill={STATIC_MASCOT_COLOR} />
          <g
            ref={eye0Ref}
            transform={`translate(${shape0.eyes[0][0]} ${shape0.eyes[0][1]}) scale(1 ${state === 'sleeping' ? 0.14 : 1})`}
          >
            <ellipse fill={MASCOT_INK} rx={shape0.eyes[0][2]} ry={shape0.eyes[0][3]} />
            <circle
              fill="#fff"
              cx={shape0.eyes[0][2] * 0.35}
              cy={-shape0.eyes[0][3] * 0.38}
              r={shape0.eyes[0][2] * 0.3}
            />
          </g>
          <g
            ref={eye1Ref}
            transform={`translate(${shape0.eyes[1][0]} ${shape0.eyes[1][1]}) scale(1 ${state === 'sleeping' ? 0.14 : 1})`}
          >
            <ellipse fill={MASCOT_INK} rx={shape0.eyes[1][2]} ry={shape0.eyes[1][3]} />
            <circle
              fill="#fff"
              cx={shape0.eyes[1][2] * 0.35}
              cy={-shape0.eyes[1][3] * 0.38}
              r={shape0.eyes[1][2] * 0.3}
            />
          </g>
          <path
            ref={mouthRef}
            d={`M${-shape0.mouth[2] / 2} 0Q0 ${shape0.mouth[3] * 2} ${shape0.mouth[2] / 2} 0`}
            transform={`translate(${shape0.mouth[0]} ${shape0.mouth[1]})`}
            fill="none"
            stroke={MASCOT_INK}
            strokeWidth={5}
            strokeLinecap="round"
          />
        </g>
      </g>
    </svg>
  );
}

export function PerfelynixLogoWord({
  className = 'w-7 h-7',
  animated = true,
  state = 'idle',
}: {
  className?: string;
  animated?: boolean;
  state?: MascotState;
}) {
  return (
    <span
      role="img"
      aria-label="perfelyniX's"
      className={`inline-flex items-center justify-center select-none leading-none text-current ${className}`}
    >
      <PerfelynixLogoMark className="w-7 h-7 shrink-0" animated={animated} state={state} interactive={false} />
    </span>
  );
}

export const PerplexityLogoMark = PerfelynixLogoMark;
export const PerplexityLogoWord = PerfelynixLogoWord;

/* Crisp computer mark for Computer Mode */
export function PplxIconComputerMark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" role="img" aria-label="perfelyniX's Computer" className={className}>
      <path d="M10.1997 9.3V11.1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13.7999 9.3V11.1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 19.1994H21" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path
        d="M17.3999 4.8H6.59993C5.60581 4.8 4.79993 5.60589 4.79993 6.6V13.8C4.79993 14.7941 5.60581 15.6 6.59993 15.6H17.3999C18.394 15.6 19.1999 14.7941 19.1999 13.8V6.6C19.1999 5.60589 18.394 4.8 17.3999 4.8Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* Exact pplx-icon-custom-computer from live Perplexity */
export function PplxIconComputer({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M9.875 7.813v2.124m4.25-2.124v2.124M1.375 20.5h21.25m-4.25-17H5.625A2.125 2.125 0 0 0 3.5 5.625v8.5c0 1.174.951 2.125 2.125 2.125h12.75a2.125 2.125 0 0 0 2.125-2.125v-8.5A2.125 2.125 0 0 0 18.375 3.5Z" />
    </svg>
  );
}

/* Exact pplx-icon-custom-perplexity-v2v */
export function VoiceWaveformIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path
        fillRule="evenodd"
        d="M0 12.6663C0 13.4018 0.59792 13.9997 1.33333 13.9997C2.06875 13.9997 2.66667 13.4018 2.66667 12.6663V11.333C2.66667 10.5975 2.06875 9.99967 1.33333 9.99967C0.59792 9.99967 0 10.5975 0 11.333V12.6663ZM6.66667 5.33301C7.40213 5.33301 8 5.93087 8 6.66634V17.333C8 18.0685 7.40213 18.6663 6.66667 18.6663C5.9312 18.6663 5.33333 18.0685 5.33333 17.333V6.66634C5.33333 5.93087 5.9312 5.33301 6.66667 5.33301ZM10.6667 21.333C10.6667 22.0685 11.2645 22.6663 12 22.6663C12.7355 22.6663 13.3333 22.0685 13.3333 21.333V2.66634C13.3333 1.93093 12.7355 1.33301 12 1.33301C11.2645 1.33301 10.6667 1.93093 10.6667 2.66634V21.333ZM17.3333 5.33301C18.0688 5.33301 18.6667 5.93087 18.6667 6.66634V17.333C18.6667 18.0685 18.0688 18.6663 17.3333 18.6663C16.5979 18.6663 16 18.0685 16 17.333V6.66634C16 5.93087 16.5979 5.33301 17.3333 5.33301ZM24 11.333C24 10.5975 23.4021 9.99967 22.6667 9.99967C21.9312 9.99967 21.3333 10.5975 21.3333 11.333V12.6663C21.3333 13.4018 21.9312 13.9997 22.6667 13.9997C23.4021 13.9997 24 13.4018 24 12.6663V11.333Z"
      />
    </svg>
  );
}

/* Exact pplx-icon-clock-bolt (Automations) */
export function PplxIconClockBolt({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M20.984 12.53a9 9 0 1 0 -7.552 8.355 M12 7v5l3 3 M19 16l-2 3h4l-2 3" />
    </svg>
  );
}

/* Exact pplx-icon-layout-collage (Artifacts) */
export function PplxIconLayoutCollage({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12 M10 4l4 16 M12 12l-8 2" />
    </svg>
  );
}

/* Exact pplx-icon-plug (Plugins) */
export function PplxIconPlug({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M9.785 6l8.215 8.215l-2.054 2.054a5.81 5.81 0 1 1 -8.215 -8.215l2.054 -2.054 M4 20l3.5 -3.5 M15 4l-3.5 3.5 M20 9l-3.5 3.5" />
    </svg>
  );
}

/* Exact pplx-icon-dots (More) */
export function PplxIconDots({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0 M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0 M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
    </svg>
  );
}

/* Exact pplx-icon-layout-sidebar */
export function PplxIconLayoutSidebar({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12 M9 4l0 16" />
    </svg>
  );
}

/* Exact pplx-icon-search */
export function PplxIconSearch({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0 M21 21l-6 -6" />
    </svg>
  );
}

/* Exact pplx-icon-plus & plus-large */
export function PplxIconPlus({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M12 5l0 14 M5 12l14 0" />
    </svg>
  );
}

export function PplxIconPlusLarge({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M12 3v18M3 12h18" />
    </svg>
  );
}

/* Exact pplx-icon-user-circle */
export function PplxIconUserCircle({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0 M9 10a3 3 0 1 0 6 0a3 3 0 1 0 -6 0 M6.168 18.849a4 4 0 0 1 3.832 -2.849h4a4 4 0 0 1 3.834 2.855" />
    </svg>
  );
}

/* Claude.ai Ghost Emblem for Incognito ("Chat samaran") */
export function IncognitoIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2.5C7.858 2.5 4.5 5.858 4.5 10v8.85c0 .93 1.078 1.445 1.802.861l1.79-1.444a1 1 0 0 1 1.257 0l1.973 1.592a1.1 1.1 0 0 0 1.356 0l1.973-1.592a1 1 0 0 1 1.257 0l1.79 1.444c.724.584 1.802.07 1.802-.86V10c0-4.142-3.358-7.5-7.5-7.5Zm-2.75 8a1.35 1.35 0 1 1 0-2.7 1.35 1.35 0 0 1 0 2.7Zm5.5 0a1.35 1.35 0 1 1 0-2.7 1.35 1.35 0 0 1 0 2.7Z"
      />
    </svg>
  );
}

/* Claude.ai terracotta starburst mark for Incognito stage */
export function ClaudeStarburstIcon({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={className}>
      <g stroke="#d97757" strokeWidth="2.4" strokeLinecap="round">
        <path d="M16 3.5V11" />
        <path d="M16 21V28.5" />
        <path d="M3.5 16H11" />
        <path d="M21 16H28.5" />
        <path d="M7.16 7.16L12.46 12.46" />
        <path d="M19.54 19.54L24.84 24.84" />
        <path d="M24.84 7.16L19.54 12.46" />
        <path d="M12.46 19.54L7.16 24.84" />
        <path d="M11.2 4.45L14.08 11.39" />
        <path d="M17.92 20.61L20.8 27.55" />
        <path d="M4.45 20.8L11.39 17.92" />
        <path d="M20.61 14.08L27.55 11.2" />
      </g>
    </svg>
  );
}

export function ProviderLogoIcon({
  provider,
  className = 'w-3.5 h-3.5',
}: {
  provider:
    | 'deepseek'
    | 'glm'
    | 'gemini'
    | 'minimax'
    | 'perfelynix'
    | 'bansos'
    | 'anthropic'
    | 'openai'
    | 'kimi'
    | 'qwen'
    | 'hermes';
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  if (provider === 'deepseek') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
        <path
          d="M21.2 6.8c-1.8.3-3.1 1.4-3.8 2.9-.8-.3-1.7.1-2.2.8-1.4-1.8-3.6-2.8-6.2-2.8-4.1 0-7 2.8-7 6.5 0 3.3 2.8 5.8 6.8 5.8 3.8 0 7-2.2 8.2-5.7.9.2 2.1-.1 3-.9.5-.4.6-1.1.2-1.6-.3-.4-.9-.5-1.4-.2-.4.2-.8.3-1.2.2.4-1.2 1.3-2.1 2.7-2.6.6-.2.9-.8.7-1.4-.2-.6-.8-1-1.4-.9Z"
          fill="#4D6BFE"
        />
        <circle cx="9.2" cy="13.9" r="1.45" fill="#FFFFFF" />
        <path
          d="M5.4 17.2c1.6 1 3.7 1.4 5.9.9"
          stroke="#FFFFFF"
          strokeOpacity="0.45"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (provider === 'glm') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
        <path
          d="M12 2.3 20.4 7.15v9.7L12 21.7 3.6 16.85v-9.7L12 2.3Z"
          fill="#4F46E5"
          fillOpacity="0.14"
          stroke="#4F46E5"
          strokeWidth="1.85"
          strokeLinejoin="round"
        />
        <path
          d="M7.8 8.6h8.4l-8 6.8h8.2"
          stroke="#4F46E5"
          strokeWidth="2.05"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (provider === 'gemini') {
    const gradId = `gemini-grad-${uid}`;
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
        <defs>
          <linearGradient id={gradId} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1C7DFB" />
            <stop offset="52%" stopColor="#6E7BF2" />
            <stop offset="100%" stopColor="#D96570" />
          </linearGradient>
        </defs>
        <path
          d="M12 2C12.55 7.52 16.48 11.45 22 12c-5.52.55-9.45 4.48-10 10-.55-5.52-4.48-9.45-10-10 5.52-.55 9.45-4.48 10-10Z"
          fill={`url(#${gradId})`}
        />
      </svg>
    );
  }
  if (provider === 'minimax') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
        <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="#FF5A36" fillOpacity="0.12" />
        <path
          d="M5.5 16.2V8.1l3.6 5.4L12 9.1l2.9 4.4 3.6-5.4v8.1"
          stroke="#EA580C"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (provider === 'anthropic') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
        <path
          d="M14.2 4.5h3.1L22 19.5h-3.1l-4.7-15ZM6.8 4.5H10l4.8 15h-3l-1-3.4H6l-1 3.4H2l4.8-15Zm3.3 9-1.7-5.6L6.7 13.5h3.4Z"
          fill="#C96442"
        />
      </svg>
    );
  }
  if (provider === 'openai') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
        <circle cx="12" cy="12" r="8.8" stroke="#10A37F" strokeWidth="1.9" />
        <path d="M12 3.4v17.2M4.5 7.7l15 8.6M19.5 7.7l-15 8.6" stroke="#10A37F" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (provider === 'kimi') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
        <rect x="3" y="3" width="18" height="18" rx="5" fill="#1F1E1C" />
        <path d="M8.5 7v10M15.5 7l-4.8 5 5 5" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (provider === 'qwen') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
        <circle cx="11.5" cy="11.5" r="7.5" stroke="#6366F1" strokeWidth="2" />
        <path d="M14.5 14.5 20 20" stroke="#6366F1" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (provider === 'hermes') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
        <path
          d="M4 16.5C4 11 8.5 6 16.5 4.5c-1 2.7-2.6 4.7-4.8 6.2 3-.6 5.6-.3 8.3.9-2.2 2.4-4.7 3.9-7.5 4.7l2.8 2.9H7.2L4 16.5Z"
          fill="#C96442"
        />
      </svg>
    );
  }
  if (provider === 'bansos') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
        <rect x="3" y="3" width="18" height="18" rx="5" fill="#0F766E" fillOpacity="0.14" stroke="#0F766E" strokeWidth="1.8" />
        <path d="M9 8.5h4.2a2.1 2.1 0 0 1 0 4.2H9V8.5Zm0 4.2h4.7a2.1 2.1 0 0 1 0 4.2H9v-4.2Z" stroke="#0F766E" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    );
  }
  return <PerfelynixLogoMark className={className} animated={false} />;
}

/* Kimi.ai style minimal left sidebar rail icon (zero burger lines) */
export function KimiSidebarRailIcon({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3.2" />
      <path d="M9.5 4.5v15" />
      <path d="M6.2 9.5h.8M6.2 13h.8" />
    </svg>
  );
}

/* Exact pplx-icon-folder */
export function PplxIconFolder({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2" />
    </svg>
  );
}

/* Exact pplx-icon-microphone */
export function PplxIconMicrophone({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M9 5a3 3 0 0 1 3 -3a3 3 0 0 1 3 3v5a3 3 0 0 1 -3 3a3 3 0 0 1 -3 -3l0 -5 M5 10a7 7 0 0 0 14 0 M8 21l8 0 M12 17l0 4" />
    </svg>
  );
}

/* Exact pplx-icon-chevron-down */
export function PplxIconChevronDown({ className = 'w-3.5 h-3.5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M6 9l6 6l6 -6" />
    </svg>
  );
}

/* Exact pplx-icon-x */
export function PplxIconX({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M18 6l-12 12 M6 6l12 12" />
    </svg>
  );
}

/* Exact Hub Vertical Icons from parsed-icons.json */
export function PplxIconCompass({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M8 16l2 -6l6 -2l-2 6l-6 2 M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0 M12 3l0 2 M12 19l0 2 M3 12l2 0 M19 12l2 0" />
    </svg>
  );
}

export function PplxIconTrendingUp({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M3 17l6 -6l4 4l8 -8 M14 7l7 0l0 7" />
    </svg>
  );
}

export function PplxIconHeart({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M19.5 12.572l-7.5 7.428l-7.5 -7.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.5 6.572" />
    </svg>
  );
}

export function PplxIconFlask({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M9 3l6 0 M10 9l4 0 M10 3v6l-4 11a.7 .7 0 0 0 .5 1h11a.7 .7 0 0 0 .5 -1l-4 -11v-6" />
    </svg>
  );
}

export function PplxIconScale({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M7 20l10 0 M6 6l6 -1l6 1 M12 3l0 17 M9 12l-3 -6l-3 6a3 3 0 0 0 6 0 M21 12l-3 -6l-3 6a3 3 0 0 0 6 0" />
    </svg>
  );
}

export function PplxIconGavel({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M13 10l7.383 7.418c.823 .82 .823 2.148 0 2.967a2.11 2.11 0 0 1 -2.976 0l-7.407 -7.385 M6 9l4 4 M13 10l-4 -4 M3 21h7 M6.793 15.793l-3.586 -3.586a1 1 0 0 1 0 -1.414l2.293 -2.293l.5 .5l3 -3l-.5 -.5l2.293 -2.293a1 1 0 0 1 1.414 0l3.586 3.586a1 1 0 0 1 0 1.414l-2.293 2.293l-.5 -.5l-3 3l.5 .5l-2.293 2.293a1 1 0 0 1 -1.414 0" />
    </svg>
  );
}

export function PplxIconGraph({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M18.76,8.44c-1.24-2.1-3.3-3.66-5.76-4.22 M2,13c0,4.98,4.02,9,9,9s9-4.02,9-9c0-.34,0-.66-.06-1 M2.6,10h15.4 M10,16h9.4 M6,16h-3.4 M8.64,17.9c.42,1.42,1.04,2.8,1.86,4.1 M9.66,5.5c-1.32,2.68-1.88,5.6-1.72,8.5 M12.34,5.5c2.58,5.24,2.3,11.48-.84,16.5 M6,16 a2,2 0 1,0 4,0 a2,2 0 1,0 -4,0Z M18,10 a2,2 0 1,0 4,0 a2,2 0 1,0 -4,0Z M9,4.22c-4,.9-7,4.5-7,8.78 M9,4 a2,2 0 1,0 4,0 a2,2 0 1,0 -4,0Z" />
    </svg>
  );
}

/* 3x3 effort dot grid seen next to "Light v" / "Select effort v" in Computer mode */
export function PplxIconEffortGrid({ level = 'light', className = 'w-3.5 h-3.5' }: { level?: 'light' | 'standard' | 'max'; className?: string }) {
  const activeCount = level === 'light' ? 3 : level === 'standard' ? 6 : 9;
  const dots: Array<[number, number]> = [
    [5, 19], [12, 19], [19, 19],
    [5, 12], [12, 12], [19, 12],
    [5, 5], [12, 5], [19, 5],
  ];
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      {dots.map(([cx, cy], idx) => (
        <circle
          key={`${cx}-${cy}`}
          cx={cx}
          cy={cy}
          r="2"
          opacity={idx < activeCount ? 1 : 0.25}
        />
      ))}
    </svg>
  );
}

export function GoogleGLogo({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M8.778 2.075a10.504 10.504 0 0 0 .719 20.07c1.76.453 3.603.473 5.371.057a9.5 9.5 0 0 0 4.3-2.234 9.54 9.54 0 0 0 2.656-4.36c.513-1.812.605-3.72.267-5.573h-9.88v4.098h5.722a4.93 4.93 0 0 1-2.102 3.24 6 6 0 0 1-2.312.913 6.9 6.9 0 0 1-2.507 0A6.2 6.2 0 0 1 8.68 17.27a6.52 6.52 0 0 1-2.407-3.224 6.36 6.36 0 0 1 0-4.088 6.5 6.5 0 0 1 1.524-2.475 6.17 6.17 0 0 1 6.217-1.624 5.7 5.7 0 0 1 2.264 1.328q.968-.963 1.932-1.93c.332-.347.694-.678 1.02-1.033a10.2 10.2 0 0 0-3.379-2.085 10.62 10.62 0 0 0-7.073-.063" />
    </svg>
  );
}

export function AppleLogo({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path
        fillRule="evenodd"
        d="M15.966 5.901c.144 0 .366.017.667.052.307.027.656.102 1.046.225.39.123.786.322 1.19.595.402.273.775.656 1.117 1.148-.034.02-.164.113-.39.277a5.377 5.377 0 0 0-.748.718c-.28.308-.527.7-.739 1.18-.205.47-.307 1.035-.307 1.691 0 .752.13 1.388.39 1.907.266.52.574.94.922 1.262.356.32.67.557.944.707.28.144.43.219.45.226a15.09 15.09 0 0 1-.153.461c-.096.273-.246.629-.451 1.066a9.353 9.353 0 0 1-.78 1.354 20.42 20.42 0 0 1-.912 1.2 4.325 4.325 0 0 1-1.015.933 2.14 2.14 0 0 1-1.23.369 2.84 2.84 0 0 1-.893-.123 5.877 5.877 0 0 1-.707-.287 5.593 5.593 0 0 0-.728-.277c-.267-.082-.598-.123-.995-.123-.52 0-.954.068-1.302.205a51.31 51.31 0 0 0-.974.42c-.308.137-.67.206-1.087.206-.636 0-1.197-.253-1.682-.76-.478-.505-.97-1.11-1.476-1.814-.39-.56-.746-1.207-1.067-1.938a13.276 13.276 0 0 1-.769-2.328c-.191-.82-.287-1.64-.287-2.46 0-1.313.25-2.417.749-3.313.499-.895 1.138-1.572 1.917-2.03.78-.458 1.59-.687 2.43-.687.445 0 .862.072 1.251.215.397.144.766.29 1.108.441.341.144.652.215.933.215.266 0 .58-.075.943-.225.362-.157.762-.315 1.2-.472a4.273 4.273 0 0 1 1.435-.236Zm-.717-1.66a4.134 4.134 0 0 1-1.293 1.035c-.512.273-.997.41-1.455.41-.096 0-.188-.01-.277-.03a3.556 3.556 0 0 1-.031-.144 2.259 2.259 0 0 1-.01-.226c0-.52.112-1.025.338-1.517.226-.493.485-.903.78-1.23.362-.432.82-.79 1.373-1.078.56-.287 1.098-.44 1.61-.461.02.116.03.25.03.4 0 .526-.098 1.039-.296 1.538a4.818 4.818 0 0 1-.77 1.302Z"
      />
    </svg>
  );
}

export function TeammatesClusterArt() {
  return (
    <div aria-hidden="true" className="relative flex w-14 h-11 shrink-0 items-center justify-center">
      <div className="absolute left-0 bottom-0.5 rounded-full bg-white/80 dark:bg-[#242320] p-0.5 shadow-xs">
        <BotAvatar type="flower" seed={11} size={22} shading="crisp" interactive={false} />
      </div>
      <div className="absolute right-0.5 top-0 rounded-full bg-white/80 dark:bg-[#242320] p-0.5 shadow-xs">
        <BotAvatar type="droid" seed={24} size={22} shading="crisp" interactive={false} />
      </div>
      <div className="relative z-10 mt-3 rounded-full bg-white dark:bg-[#2B2A27] p-0.5 shadow-sm ring-1 ring-black/5">
        <BotAvatar type="alien" state="working" seed={7} size={24} shading="crisp" interactive={false} />
      </div>
    </div>
  );
}
