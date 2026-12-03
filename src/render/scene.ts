import { bubble, colonyLine, ctaLine, cut, fishLine, type Line, streakLine } from '../i18n';
import { type Fur, LANGS, type LangSetting, type Mood, type MoodKind } from '../types';
import { furPalette, INK, SEA, SKY } from './palette';
import { drawSprite, hash, type Palette, seeded, type Sprite } from './pixel';
import * as P from './props';
import { type Pose, SEA_LION } from './sealion';
import { esc, textWidth } from './text';

export interface Neighbor {
  login: string;
  fur: Fur;
  mood: MoodKind;
}

export interface SceneInput {
  login: string;
  mood: Mood;
  fur: Fur;
  lang: LangSetting;
  streak: number;
  fish: { enabled: boolean; total: number; last?: string };
  colony: { count: number; neighbors: Neighbor[] } | null;
}

// Scene size in art pixels. Every art pixel is drawn 4 screen pixels wide.
const W = 192;
const H = 80;
const SCALE = 4;
const WATER = 54; // surface line
const GROUND = 49; // top of the main rock, where the sea lion sits
const SEAL_X = 28; // left edge of the main sea lion
const COLONY_GROUND = 51;
const FONT = `ui-monospace,SFMono-Regular,Menlo,Consolas,'DejaVu Sans Mono','Liberation Mono',monospace`;
const LANG_CYCLE = 9; // seconds for Guaraní, English and Spanish together

const NIGHT_SKY = ['#0d1a35', '#122243', '#182b52', '#1f3561', '#283f6f'];
const NIGHT_SEA = { foam: '#9fb8d6', crest: '#5d7fa8', top: '#21466f', mid: '#1a3a5f', deep: '#14304f', abyss: '#0f2640' };

const fmt = (n: number) => +n.toFixed(2);

/** Collects CSS while the scene is drawn and gives out short shared class names. */
class Css {
  private frames = new Map<string, string>();
  private classes = new Map<string, string>();

  keyframes(body: string): string {
    let name = this.frames.get(body);
    if (!name) {
      name = `k${this.frames.size}`;
      this.frames.set(body, name);
    }
    return name;
  }

  cls(rule: string): string {
    let name = this.classes.get(rule);
    if (!name) {
      name = `c${this.classes.size}`;
      this.classes.set(rule, name);
    }
    return name;
  }

  toString(): string {
    const frames = [...this.frames].map(([body, name]) => `@keyframes ${name}{${body}}`).join('');
    const classes = [...this.classes].map(([rule, name]) => `.${name}{${rule}}`).join('');
    return frames + classes;
  }
}

/** Keyframes that show something only during the given percent ranges. */
function visibleDuring(ranges: [number, number][]): string {
  const out: string[] = [];
  let cursor = 0;
  for (const [a, b] of ranges) {
    if (a > cursor) out.push(`${fmt(cursor)}%{opacity:0}`, `${fmt(a - 0.01)}%{opacity:0}`);
    out.push(`${fmt(a)}%{opacity:1}`, `${fmt(b)}%{opacity:1}`);
    cursor = b + 0.01;
  }
  if (cursor < 100) out.push(`${fmt(cursor)}%{opacity:0}`, '100%{opacity:0}');
  return out.join('');
}

function frames(css: Css, content: string, ranges: [number, number][], seconds: number, neighbor = false): string {
  const name = css.keyframes(visibleDuring(ranges));
  const visibleAtStart = ranges[0]?.[0] === 0 ? 1 : 0;
  const delay = neighbor ? ';animation-delay:var(--d,0s)' : '';
  return `<g class="${css.cls(`opacity:${visibleAtStart};animation:${name} ${seconds}s linear infinite${delay}`)}">${content}</g>`;
}

function motion(css: Css, content: string, body: string, seconds: number, extra = ''): string {
  const name = css.keyframes(body);
  return `<g class="${css.cls(`animation:${name} ${seconds}s linear infinite${extra}`)}">${content}</g>`;
}

/** Wraps one language's version of a text so the three take turns. */
function langTurn(css: Css, content: string, index: number, count: number): string {
  if (count === 1) return content;
  const seg = 100 / count;
  const fade = 2;
  const a = index * seg;
  const b = (index + 1) * seg;
  const body =
    index === 0
      ? `0%{opacity:1}${fmt(b - fade)}%{opacity:1}${fmt(b)}%{opacity:0}${fmt(100 - fade)}%{opacity:0}100%{opacity:1}`
      : `0%{opacity:0}${fmt(a - fade)}%{opacity:0}${fmt(a)}%{opacity:1}${fmt(b - fade)}%{opacity:1}${fmt(b)}%{opacity:0}${b < 100 ? '100%{opacity:0}' : ''}`;
  const name = css.keyframes(body);
  return `<g class="${css.cls(`opacity:${index === 0 ? 1 : 0};animation:${name} ${LANG_CYCLE}s linear infinite`)}">${content}</g>`;
}

function langs(setting: LangSetting) {
  return setting === 'all' ? [...LANGS] : [setting];
}

function seal(name: Pose, pal: Palette, x: number, ground: number, flip = false): string {
  const sprite = SEA_LION[name];
  return drawSprite(sprite, pal, x, ground - sprite.h, flip);
}

/** A text line with a dark outline so it reads on sky and water. */
function label(css: Css, text: string, x: number, y: number, anchor: 'start' | 'middle' | 'end', size = 3.2): string {
  const cls = css.cls(`font:700 ${size}px ${FONT};fill:#fff;paint-order:stroke;stroke:${INK};stroke-width:.9px;stroke-linejoin:round`);
  return `<text x="${fmt(x)}" y="${fmt(y)}" text-anchor="${anchor}" class="${cls}">${esc(text)}</text>`;
}

function cyclingLabel(css: Css, line: Line, setting: LangSetting, x: number, y: number, anchor: 'start' | 'middle' | 'end'): string {
  const list = langs(setting);
  return list.map((lang, i) => langTurn(css, label(css, line[lang], x, y, anchor), i, list.length)).join('');
}

interface BubbleSpot {
  x: number;
  bottom: number;
  tail: boolean;
  dots?: [number, number][];
}

function boxPath(x: number, y: number, w: number, h: number): string {
  return `M${x} ${y - 1}h${w}v1h1v${h}h-1v1h-${w}v-1h-1v-${h}h1z`;
}

function speech(css: Css, line: Line, setting: LangSetting, spot: BubbleSpot): string {
  const size = 4;
  const h = 9;
  const list = langs(setting);
  const text = css.cls(`font:700 ${size}px ${FONT};fill:#1d2733`);
  return list
    .map((lang, i) => {
      const w = Math.ceil(textWidth(line[lang], size)) + 6;
      const x = Math.min(spot.x, W - w - 3);
      const y = spot.bottom - h;
      let svg = `<path fill="rgba(16,39,61,.28)" d="${boxPath(x + 1, y + 1, w, h)}"/>`;
      svg += `<path fill="${INK}" d="${boxPath(x, y, w, h)}"/><path fill="#fff" d="M${x} ${y}h${w}v${h}h-${w}z"/>`;
      if (spot.tail) {
        const tail: Sprite = { w: 6, h: 4, rows: ['.oWWWo', 'oWWWo.', 'oWWo..', 'oo....'] };
        svg += drawSprite(tail, { o: INK, W: '#fff' }, spot.x + 1, spot.bottom);
      }
      for (const [dx, dy] of spot.dots ?? []) {
        svg += `<path fill="${INK}" d="M${dx} ${dy - 1}h2v1h1v2h-1v1h-2v-1h-1v-2h1z"/><path fill="#fff" d="M${dx} ${dy}h2v2h-2z"/>`;
      }
      svg += `<text x="${x + 3}" y="${fmt(y + 6.3)}" class="${text}">${esc(line[lang])}</text>`;
      return langTurn(css, svg, i, list.length);
    })
    .join('');
}

function sky(css: Css, night: boolean, seed: number): string {
  const colors = night ? NIGHT_SKY : SKY;
  const bands = [0, 10, 20, 31, 42, WATER];
  let svg = '';
  for (let i = 0; i < colors.length; i++) {
    svg += `<path fill="${colors[i]}" d="M0 ${bands[i]}h${W}v${bands[i + 1] - bands[i]}h-${W}z"/>`;
    if (i > 0) {
      // dithered seam between bands
      let d = '';
      for (let x = i % 2; x < W; x += 2) d += `M${x} ${bands[i]}h1v1h-1z`;
      svg += `<path fill="${colors[i - 1]}" d="${d}"/>`;
    }
  }
  if (night) {
    const rand = seeded(seed);
    for (let i = 0; i < 26; i++) {
      const x = Math.floor(rand() * W);
      const y = Math.floor(rand() * 44);
      if (x < 76 && y < 11) continue; // keep the call to action readable
      const star = `<path fill="#fdf6d8" d="M${x} ${y}h1v1h-1z"/>`;
      const delay = fmt(rand() * 3);
      svg += i % 3 === 0 ? motion(css, star, '0%,100%{opacity:1}50%{opacity:.2}', 3, `;animation-delay:-${delay}s`) : star;
    }
    svg += drawSprite(P.moon(5), P.MOON_PAL, 160, 8);
  } else {
    svg += drawSprite(P.sun(5), P.SUN_PAL, 160, 6);
    svg += motion(css, drawSprite(P.CLOUD, P.CLOUD_PAL, 0, 16), `0%{transform:translateX(-24px)}100%{transform:translateX(${W + 4}px)}`, 80, ';animation-delay:-30s');
    svg += motion(css, drawSprite(P.CLOUD, P.CLOUD_PAL, 0, 30), `0%{transform:translateX(-24px)}100%{transform:translateX(${W + 4}px)}`, 110, ';animation-delay:-85s');
  }
  return svg;
}

function seaBack(css: Css, night: boolean): string {
  const s = night ? NIGHT_SEA : SEA;
  let svg = `<path fill="${s.top}" d="M0 ${WATER}h${W}v4h-${W}z"/>`;
  svg += `<path fill="${s.mid}" d="M0 ${WATER + 4}h${W}v7h-${W}z"/>`;
  svg += `<path fill="${s.deep}" d="M0 ${WATER + 11}h${W}v8h-${W}z"/>`;
  svg += `<path fill="${s.abyss}" d="M0 ${WATER + 19}h${W}v${H - WATER - 19}h-${W}z"/>`;
  // moving crests on the surface
  let foam = '';
  let crest = '';
  for (let x = -12; x < W + 12; x += 12) {
    foam += `M${x} ${WATER}h4v1h-4z`;
    crest += `M${x + 6} ${WATER + 1}h3v1h-3z`;
  }
  svg += motion(css, `<path fill="${s.foam}" d="${foam}"/><path fill="${s.crest}" d="${crest}"/>`, '0%{transform:translateX(0)}100%{transform:translateX(-12px)}', 3);
  return svg;
}

function seaFront(css: Css, night: boolean): string {
  const s = night ? NIGHT_SEA : SEA;
  let svg = `<path fill="${s.mid}" opacity=".5" d="M0 ${WATER + 3}h${W}v${H - WATER - 3}h-${W}z"/>`;
  let lines = '';
  for (let x = -16; x < W + 16; x += 16) {
    lines += `M${x} ${WATER + 8}h5v1h-5z M${x + 9} ${WATER + 15}h4v1h-4z M${x + 3} ${WATER + 22}h3v1h-3z`;
  }
  svg += motion(css, `<path fill="${s.crest}" opacity=".45" d="${lines}"/>`, '0%{transform:translateX(-16px)}100%{transform:translateX(0)}', 7);
  return svg;
}

interface Stage {
  back: string; // before the front water layer
  front: string; // after the front water layer
  over: string; // after the speech bubble
  spot: BubbleSpot;
}

function arcKeyframes(): string {
  // Leap out of the water, through the hoop and back in.
  const stops: string[] = ['0%{transform:translate(-20px,26px) rotate(-55deg);opacity:0}'];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = -20 + 40 * t;
    const y = 26 - 104 * t * (1 - t);
    const angle = Math.max(-55, Math.min(55, (Math.atan2(-104 * (1 - 2 * t), 40) * 180) / Math.PI));
    const pct = 6 + 66 * t;
    stops.push(`${fmt(pct)}%{transform:translate(${fmt(x)}px,${fmt(y)}px) rotate(${fmt(angle)}deg);opacity:1}`);
  }
  stops.push('72.5%{opacity:0}100%{transform:translate(20px,26px) rotate(55deg);opacity:0}');
  return stops.join('');
}

function mainStage(css: Css, mood: Mood, pal: Palette): Stage {
  const sitY = GROUND;
  const head: BubbleSpot = { x: 58, bottom: 21, tail: true };
  const low: BubbleSpot = { x: 58, bottom: 37, tail: true };
  const twinkle = '0%,100%{opacity:0}40%,60%{opacity:1}';
  switch (mood.kind) {
    case 'fed': {
      const ups = frames(css, seal('up', pal, SEAL_X, sitY), [[0, 34], [46, 52], [58, 64]], 4);
      const open = frames(css, seal('upOpen', pal, SEAL_X, sitY), [[34, 46], [52, 58], [64, 70]], 4);
      const sit = frames(css, seal('sit', pal, SEAL_X, sitY), [[70, 100]], 4);
      // the fish drops in from above and tumbles nose first into the open mouth
      const fishPath =
        '0%{transform:translate(-24px,-44px) rotate(-30deg);opacity:1}12%{transform:translate(-16px,-38px) rotate(-45deg)}' +
        '24%{transform:translate(-9px,-26px) rotate(-60deg)}32%{transform:translate(-3px,-11px) rotate(-80deg)}' +
        '37%{transform:translate(0,0) rotate(-90deg);opacity:1}37.5%{opacity:0}100%{transform:translate(0,0) rotate(-90deg);opacity:0}';
      const fish = motion(css, drawSprite(P.FISH, P.FISH_PAL, 48, 17), fishPath, 4, ';transform-box:fill-box;transform-origin:center');
      const heart = motion(
        css,
        drawSprite(P.HEART, P.HEART_PAL, 41, 15),
        '0%,72%{opacity:0;transform:translateY(0)}75%{opacity:1}92%{opacity:1;transform:translateY(-4px)}96%,100%{opacity:0;transform:translateY(-5px)}',
        4,
      );
      return { back: ups + open + sit + heart, front: '', over: fish, spot: head };
    }
    case 'release': {
      const hoop = P.hoop(9, 19);
      const hx = 87;
      const hy = 24;
      const leaper = motion(css, drawSprite(SEA_LION.swim1, pal, 75, 27), arcKeyframes(), 3, ';transform-box:fill-box;transform-origin:center');
      const backHalf = drawSprite({ w: 5, h: hoop.h, rows: hoop.rows.map((r) => r.slice(0, 5)) }, P.HOOP_PAL, hx, hy);
      const frontHalf = drawSprite({ w: 4, h: hoop.h, rows: hoop.rows.map((r) => r.slice(5)) }, P.HOOP_PAL, hx + 5, hy);
      const splashIn = motion(css, drawSprite(P.SPLASH, P.SPLASH_PAL, 66, 51), visibleDuring([[4, 14]]), 3);
      const splashOut = motion(css, drawSprite(P.SPLASH, P.SPLASH_PAL, 103, 51), visibleDuring([[70, 82]]), 3);
      const sparkles =
        motion(css, drawSprite(P.SPARKLE, P.SPARKLE_PAL, 80, 18), twinkle, 1.5) +
        motion(css, drawSprite(P.SPARKLE, P.SPARKLE_PAL, 98, 22), twinkle, 1.5, ';animation-delay:-.7s');
      return { back: backHalf + leaper + frontHalf + sparkles, front: splashIn + splashOut, over: '', spot: { x: 18, bottom: 40, tail: false } };
    }
    case 'merged': {
      const body = seal('up', pal, SEAL_X, sitY);
      const ball = motion(
        css,
        drawSprite(P.BALL, P.BALL_PAL, 49, 17),
        '0%{transform:translateY(0);animation-timing-function:ease-out}50%{transform:translateY(-7px);animation-timing-function:ease-in}100%{transform:translateY(0)}',
        0.9,
      );
      return { back: body + ball, front: '', over: '', spot: head };
    }
    case 'stars': {
      const sit = frames(css, seal('sit', pal, SEAL_X, sitY), [[0, 25], [50, 75]], 1.2);
      const clap = frames(css, seal('clap', pal, SEAL_X, sitY), [[25, 50], [75, 100]], 1.2);
      const sparkles = [
        [33, 17, 0],
        [47, 11, 0.5],
        [62, 26, 1],
      ]
        .map(([x, y, d]) => motion(css, drawSprite(P.SPARKLE, P.SPARKLE_PAL, x, y), twinkle, 1.5, `;animation-delay:-${d}s`))
        .join('');
      return { back: sit + clap + sparkles, front: '', over: '', spot: head };
    }
    case 'follower': {
      const up = frames(css, seal('up', pal, SEAL_X, sitY), [[0, 8], [16, 24], [32, 100]], 2.4);
      const open = frames(css, seal('upOpen', pal, SEAL_X, sitY), [[8, 16], [24, 32]], 2.4);
      const bark = frames(css, drawSprite(P.BARK, P.BARK_PAL, 56, 22), [[8, 16], [24, 32]], 2.4);
      return { back: up + open + bark, front: '', over: '', spot: head };
    }
    case 'diving': {
      const depth = Math.round((mood.depth ?? 0.5) * 8);
      const y = WATER + 5 + depth;
      const swim =
        frames(css, drawSprite(SEA_LION.swim1, pal, 40, y), [[0, 50]], 0.8) + frames(css, drawSprite(SEA_LION.swim2, pal, 40, y), [[50, 100]], 0.8);
      const flip = motion(css, swim, '0%,49.9%{transform:scaleX(1)}50%,100%{transform:scaleX(-1)}', 12, ';transform-box:fill-box;transform-origin:center');
      const air = [0, 0.8, 1.6]
        .map((d, i) =>
          motion(
            css,
            `<path fill="#d4f0ff" d="M${54 + i * 2} ${y - 2}h2v2h-2z"/>`,
            '0%{transform:translateY(0);opacity:.9}100%{transform:translateY(-12px);opacity:0}',
            2.4,
            `;animation-delay:-${d}s`,
          ),
        )
        .join('');
      const path = motion(css, flip + air, '0%{transform:translateX(0)}50%{transform:translateX(64px)}100%{transform:translateX(0)}', 12, ';animation-timing-function:ease-in-out');
      return { back: path, front: '', over: '', spot: { x: 18, bottom: 40, tail: false, dots: [[50, 44], [55, 48]] } };
    }
    case 'sunbathing': {
      const shades = drawSprite(P.SHADES, P.SHADES_PAL, SEAL_X - 1 + 21, sitY - 12 + 6);
      const a = frames(css, seal('lie', pal, SEAL_X - 1, sitY) + shades, [[0, 50]], 4);
      const b = frames(css, seal('lie2', pal, SEAL_X - 1, sitY) + shades, [[50, 100]], 4);
      return { back: a + b, front: '', over: '', spot: low };
    }
    case 'sleeping': {
      const a = frames(css, seal('sleep1', pal, SEAL_X - 1, sitY), [[0, 50]], 4);
      const b = frames(css, seal('sleep2', pal, SEAL_X - 1, sitY), [[50, 100]], 4);
      const zs = [0, 1, 2]
        .map((i) =>
          motion(
            css,
            label(css, 'z', 49 - i, 40, 'middle', 3 + i),
            '0%{transform:translate(0,0);opacity:0}15%{opacity:1}100%{transform:translate(-5px,-11px);opacity:0}',
            3,
            `;animation-delay:-${i}s`,
          ),
        )
        .join('');
      return { back: a + b + zs, front: '', over: '', spot: low };
    }
    case 'active': {
      const sit = frames(css, seal('sit', pal, SEAL_X, sitY), [[0, 35], [55, 90]], 3.2);
      const up = frames(css, seal('up', pal, SEAL_X, sitY), [[35, 55]], 3.2);
      const blink = frames(css, seal('blink', pal, SEAL_X, sitY), [[90, 100]], 3.2);
      return { back: sit + up + blink, front: '', over: '', spot: head };
    }
    case 'chill':
    default: {
      const sit = frames(css, seal('sit', pal, SEAL_X, sitY), [[0, 93]], 4.5);
      const blink = frames(css, seal('blink', pal, SEAL_X, sitY), [[93, 100]], 4.5);
      return { back: sit + blink, front: '', over: '', spot: head };
    }
  }
}

function neighbor(css: Css, n: Neighbor, cx: number): string {
  const pal = furPalette(n.fur);
  const delay = -((hash(n.login) % 4000) / 1000);
  const scale = 0.75;
  let inner = '';
  let x = cx - 10.5;
  let y = COLONY_GROUND - 18;
  if (n.mood === 'sleeping' || n.mood === 'sunbathing') {
    const shades = n.mood === 'sunbathing' ? drawSprite(P.SHADES, P.SHADES_PAL, 21, 6) : '';
    const [a, b] = n.mood === 'sleeping' ? (['sleep1', 'sleep2'] as const) : (['lie', 'lie2'] as const);
    inner = frames(css, drawSprite(SEA_LION[a], pal) + shades, [[0, 50]], 4, true) + frames(css, drawSprite(SEA_LION[b], pal) + shades, [[50, 100]], 4, true);
    x = cx - 11;
    y = WATER - 9;
  } else if (n.mood === 'diving') {
    inner = motion(css, drawSprite(SEA_LION.swim1, pal), '0%,100%{transform:translateY(0)}50%{transform:translateY(1px)}', 2.6, ';animation-delay:var(--d,0s)');
    x = cx - 12;
    y = WATER - 4;
  } else {
    inner = frames(css, drawSprite(SEA_LION.sit, pal), [[0, 93]], 4.5, true) + frames(css, drawSprite(SEA_LION.blink, pal), [[93, 100]], 4.5, true);
  }
  return `<g transform="translate(${fmt(Math.round(x * 4) / 4)} ${y}) scale(${scale})" style="--d:${fmt(delay)}s">${inner}</g>`;
}

export function renderScene(input: SceneInput): string {
  const css = new Css();
  const seed = hash(input.login);
  const night = input.mood.kind === 'sleeping';
  const pal = furPalette(input.fur);
  const stage = mainStage(css, input.mood, pal);

  const parts: string[] = [];
  parts.push(sky(css, night, seed));
  parts.push(seaBack(css, night));

  // rocks
  parts.push(drawSprite(P.rock(56, 17, seed), P.ROCK_PAL, 15, GROUND - 1));
  parts.push(drawSprite(P.rock(82, 15, seed + 7, 0.72), P.ROCK_PAL, 108, COLONY_GROUND - 1));

  // colony
  const neighbors = input.colony?.neighbors ?? [];
  const slots = neighbors.map((_, i) => Math.round(neighbors.length === 1 ? 148 : 117 + (i * 62) / (neighbors.length - 1)));
  // sitters at the back, loungers at the water's edge, swimmers in front
  const layer = (m: MoodKind) => (m === 'diving' ? 2 : m === 'sleeping' || m === 'sunbathing' ? 1 : 0);
  for (const depth of [0, 1, 2]) {
    neighbors.forEach((n, i) => {
      if (layer(n.mood) === depth) parts.push(neighbor(css, n, slots[i]));
    });
  }

  // streak buoy
  const buoy = drawSprite({ ...P.BUOY, rows: P.BUOY.rows.map((r, i) => (i === 0 ? '.......' : r)) }, P.BUOY_PAL, 5, 44);
  const light = input.streak >= 7 ? motion(css, '<path fill="#ffe27a" d="M8 44h1v1h-1z"/>', '0%,100%{opacity:1}50%{opacity:.15}', 1.6) : '';
  parts.push(motion(css, buoy + light, '0%,100%{transform:translateY(0)}50%{transform:translateY(1px)}', 3));

  parts.push(stage.back);
  parts.push(seaFront(css, night));
  if (night) parts.push(`<path fill="#08122a" opacity=".32" d="M0 30h${W}v${H - 30}h-${W}z"/>`);
  parts.push(stage.front);
  parts.push(speech(css, bubble(input.mood), input.lang, stage.spot));
  parts.push(stage.over);

  // texts
  if (input.fish.enabled) parts.push(cyclingLabel(css, ctaLine(), input.lang, 3, 7, 'start'));
  const lines: Line[] = [];
  if (input.streak > 0) lines.push(streakLine(input.streak));
  if (input.fish.enabled && input.fish.total > 0 && input.fish.last) lines.push(fishLine(input.fish.total, input.fish.last));
  lines.forEach((line, i) => parts.push(cyclingLabel(css, line, input.lang, 3, H - 4 - (lines.length - 1 - i) * 6, 'start')));
  neighbors.forEach((n, i) => parts.push(label(css, `@${cut(n.login, 12)}`, slots[i], 64 + (i % 2) * 6, 'middle', 3)));
  if (input.colony) parts.push(cyclingLabel(css, colonyLine(input.colony.count), input.lang, W - 3, H - 4, 'end'));

  const title = `${input.login}'s sea lion is ${input.mood.kind}`;
  const style = `${css}@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W * SCALE}" height="${H * SCALE}" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges" role="img" aria-label="${esc(title)}">` +
    `<title>${esc(title)}</title><style>${style}</style>${parts.join('')}</svg>\n`
  );
}
