// Tiny stand-ins for @actions/core and @actions/github, so the action has no runtime dependencies.
import { appendFileSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

/** Base URL for public files. Only tests change it. */
export function rawUrl(): string {
  return process.env.ROOKERY_RAW_URL ?? 'https://raw.githubusercontent.com';
}

export function input(name: string, fallback = ''): string {
  const value = process.env[`INPUT_${name.replace(/ /g, '_').toUpperCase()}`];
  return value === undefined || value.trim() === '' ? fallback : value.trim();
}

export function boolInput(name: string, fallback: boolean): boolean {
  const value = input(name).toLowerCase();
  if (!value) return fallback;
  return ['true', 'yes', 'on', '1'].includes(value);
}

export function intInput(name: string, fallback: number, min: number, max: number): number {
  const value = Number.parseInt(input(name), 10);
  if (Number.isNaN(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function escapeCommand(text: string): string {
  return text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

export const log = {
  info: (message: string) => console.log(message),
  warn: (message: string) => console.log(`::warning::${escapeCommand(message)}`),
  error: (message: string) => console.log(`::error::${escapeCommand(message)}`),
};

export function setOutput(name: string, value: string): void {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  const delimiter = `rookery_${randomBytes(6).toString('hex')}`;
  appendFileSync(file, `${name}<<${delimiter}\n${value}\n${delimiter}\n`);
}

export function summary(markdown: string): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) appendFileSync(file, `${markdown}\n`);
}

export interface Context {
  eventName: string;
  payload: any;
  owner: string;
  repo: string;
  apiUrl: string;
  graphqlUrl: string;
  serverUrl: string;
  workspace: string;
}

export function context(): Context {
  const [owner = '', repo = ''] = (process.env.GITHUB_REPOSITORY ?? '').split('/');
  let payload: any = {};
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath) {
    try {
      payload = JSON.parse(readFileSync(eventPath, 'utf8'));
    } catch {
      payload = {};
    }
  }
  return {
    eventName: process.env.GITHUB_EVENT_NAME ?? '',
    payload,
    owner,
    repo,
    apiUrl: process.env.GITHUB_API_URL ?? 'https://api.github.com',
    graphqlUrl: process.env.GITHUB_GRAPHQL_URL ?? 'https://api.github.com/graphql',
    serverUrl: process.env.GITHUB_SERVER_URL ?? 'https://github.com',
    workspace: process.env.GITHUB_WORKSPACE ?? process.cwd(),
  };
}
