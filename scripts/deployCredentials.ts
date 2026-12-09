/**
 * Cloudflare credentials for `npm run deploy`. Each one comes from the
 * environment if set, otherwise from a private file outside the repo
 * (made by `npm run deploy:setup`), so the token can never be committed.
 */
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const CREDENTIALS = [
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
] as const;
type Name = (typeof CREDENTIALS)[number];
export type Credentials = Record<Name, string>;
type Env = Record<string, string | undefined>;

/** `$XDG_CONFIG_HOME/kardabra-deploy/credentials`, else under `~/.config`. */
export function credentialsFile(env: Env): string {
  const config = env.XDG_CONFIG_HOME || join(env.HOME || homedir(), '.config');
  return join(config, 'kardabra-deploy', 'credentials');
}

/**
 * Parses `NAME=value` lines (blank lines and `#` comments skipped).
 * Returns the credentials found, or a problem naming the line. Never
 * echoes a value: the file holds a secret.
 */
export function parseCredentials(
  text: string,
): { found: Partial<Credentials> } | { problem: string } {
  const found: Partial<Credentials> = {};
  const lines = text.split(/\r?\n/);
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    const name = at > 0 ? line.slice(0, at).trim() : '';
    const value = at > 0 ? line.slice(at + 1).trim() : '';
    if (!(CREDENTIALS as readonly string[]).includes(name)) {
      return {
        problem: `line ${index + 1} isn't NAME=value with NAME one of ${CREDENTIALS.join(', ')}`,
      };
    }
    if (!value) return { problem: `line ${index + 1} (${name}) is empty` };
    found[name as Name] = value;
  }
  return { found };
}

/**
 * The credentials, or a problem saying what to do. The file is read only
 * when the environment lacks one, and refused if others can read it.
 */
export function loadCredentials(
  env: Env,
  file = credentialsFile(env),
): { credentials: Credentials } | { problem: string } {
  const fromEnv: Partial<Credentials> = {};
  for (const name of CREDENTIALS) if (env[name]) fromEnv[name] = env[name];
  if (CREDENTIALS.every((name) => fromEnv[name])) {
    return { credentials: fromEnv as Credentials };
  }

  let text: string;
  try {
    // Group or other bits set: someone else on the machine could read it.
    if (statSync(file).mode & 0o077) {
      return {
        problem: `${file} can be read by other users. Run: chmod 600 ${file}`,
      };
    }
    text = readFileSync(file, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') {
      return {
        problem: `can't read ${file} (${code ?? 'unknown error'}). Check it is your own file, or run npm run deploy:setup again.`,
      };
    }
    return {
      problem: `no Cloudflare credentials. Run npm run deploy:setup once (it writes ${file}), or export ${CREDENTIALS.join(' and ')}.`,
    };
  }

  const parsed = parseCredentials(text);
  if ('problem' in parsed) return { problem: `${file}: ${parsed.problem}` };
  const merged = { ...parsed.found, ...fromEnv };
  const missing = CREDENTIALS.filter((name) => !merged[name]);
  if (missing.length) {
    return {
      problem: `${file} lacks ${missing.join(' and ')}. Run npm run deploy:setup again.`,
    };
  }
  return { credentials: merged as Credentials };
}
