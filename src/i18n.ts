// Every line the sea lion says, in Guaraní, English and Spanish.
// Alexis: the Guaraní lines are a first pass, please fix anything that sounds off.
import type { Lang, Mood } from './types';

export type Line = Record<Lang, string>;

const BUBBLES = {
  fed: { gn: 'Aguyje @{user}!', en: 'Thanks @{user}!', es: '¡Gracias @{user}!' },
  release: { gn: '{tag} osẽma!', en: 'Shipped {tag}!', es: '¡Salió {tag}!' },
  merged1: { gn: 'PR oike!', en: 'PR merged!', es: '¡Entró el PR!' },
  mergedN: { gn: '{n} PR oike!', en: '{n} PRs merged!', es: '¡Entraron {n} PRs!' },
  stars1: { gn: 'Mbyja pyahu!', en: 'A new star!', es: '¡Una estrella nueva!' },
  starsN: { gn: '+{n} mbyja!', en: '+{n} stars!', es: '¡+{n} estrellas!' },
  follower1: { gn: 'Irũ pyahu!', en: 'New friend!', es: '¡Nuevo amigo!' },
  followerN: { gn: '+{n} irũ pyahu!', en: '+{n} new friends!', es: '¡+{n} amigos nuevos!' },
  diving: { gn: 'Aike {repo}-pe', en: 'Deep in {repo}', es: 'Metido en {repo}' },
  active: { gn: "Amba'apo hína!", en: 'Busy day!', es: '¡Día movido!' },
  chill: { gn: "Ajepytu'u", en: "Just chillin'", es: 'Tranqui nomás' },
  sunbathing: { gn: 'Kuarahy porã...', en: 'Sunbathing...', es: 'Tomando sol...' },
  sleeping: { gn: 'Ake... zzz', en: 'Napping... zzz', es: 'Siestita... zzz' },
} satisfies Record<string, Line>;

const UI = {
  cta: { gn: 'Embou peteĩ pira', en: 'Click to toss a fish', es: 'Hacé clic y tirale un pez' },
  streak1: { gn: '1 ára', en: '1-day streak', es: 'Racha de 1 día' },
  streakN: { gn: '{n} ára', en: '{n}-day streak', es: 'Racha de {n} días' },
  fish1: { gn: '1 pira · @{user}', en: '1 fish · from @{user}', es: '1 pez · de @{user}' },
  fishN: { gn: '{n} pira · @{user}', en: '{n} fish · last from @{user}', es: '{n} peces · el último de @{user}' },
  colony1: { gn: 'rookery · 1 lobo marino', en: 'rookery · 1 sea lion', es: 'rookery · 1 lobo marino' },
  colonyN: { gn: 'rookery · {n} lobo marino', en: 'rookery · {n} sea lions', es: 'rookery · {n} lobos marinos' },
} satisfies Record<string, Line>;

type Vars = Record<string, string | number | undefined>;

export function cut(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`;
}

function fill(line: Line, vars: Vars): Line {
  const one = (template: string) => template.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ''));
  return { gn: one(line.gn), en: one(line.en), es: one(line.es) };
}

export function bubble(mood: Mood): Line {
  const vars: Vars = {
    user: mood.user ? cut(mood.user, 15) : '',
    n: mood.n,
    repo: mood.repo ? cut(mood.repo, 16) : '',
    tag: mood.tag ? cut(mood.tag, 12) : '',
  };
  const plural = (mood.n ?? 1) === 1 ? '1' : 'N';
  switch (mood.kind) {
    case 'merged':
      return fill(BUBBLES[`merged${plural}`], vars);
    case 'stars':
      return fill(BUBBLES[`stars${plural}`], vars);
    case 'follower':
      return fill(BUBBLES[`follower${plural}`], vars);
    default:
      return fill(BUBBLES[mood.kind], vars);
  }
}

export function ctaLine(): Line {
  return UI.cta;
}

export function streakLine(days: number): Line {
  return fill(days === 1 ? UI.streak1 : UI.streakN, { n: days });
}

export function fishLine(total: number, user: string): Line {
  return fill(total === 1 ? UI.fish1 : UI.fishN, { n: total, user: cut(user, 15) });
}

export function colonyLine(count: number): Line {
  return fill(count === 1 ? UI.colony1 : UI.colonyN, { n: count });
}

/** Comment left on a fish issue. Markdown, all three languages. */
export function fishComment(result: 'fed' | 'full', user: string, profileUrl: string): string {
  if (result === 'fed') {
    return [
      `🐟 **Caught it!** Thanks @${user}, the sea lion is happy.`,
      `🐟 **¡Lo atrapó!** Gracias @${user}, el lobo marino está feliz.`,
      `🐟 **Aguyje @${user}!** Lobo marino ovy'aiterei.`,
      '',
      `<sub>[See it on the profile](${profileUrl}) · made with rookery</sub>`,
    ].join('\n');
  }
  return [
    '🐟 Already had your fish today, come back tomorrow!',
    '🐟 Ya comió tu pez de hoy, ¡volvé mañana!',
    "🐟 Ko'ẽrõ eju jey!",
    '',
    `<sub>[See it on the profile](${profileUrl}) · made with rookery</sub>`,
  ].join('\n');
}
