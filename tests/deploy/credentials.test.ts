import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  credentialsFile,
  loadCredentials,
  parseCredentials,
} from '../../scripts/deployCredentials.ts';

const TOKEN_VALUE = 'fake-token-123';
const ACCOUNT_VALUE = 'fake-account-456';
const BOTH = `CLOUDFLARE_API_TOKEN=${TOKEN_VALUE}\nCLOUDFLARE_ACCOUNT_ID=${ACCOUNT_VALUE}\n`;

describe('parseCredentials', () => {
  it('reads both names, skipping blanks and comments', () => {
    expect(parseCredentials(`# deploy\n\n${BOTH}`)).toEqual({
      found: {
        CLOUDFLARE_API_TOKEN: TOKEN_VALUE,
        CLOUDFLARE_ACCOUNT_ID: ACCOUNT_VALUE,
      },
    });
  });

  it.each([
    ['an unknown name', 'OTHER=1', 'line 1'],
    ['no equals sign', 'CLOUDFLARE_API_TOKEN', 'line 1'],
    [
      'an empty value',
      '\nCLOUDFLARE_ACCOUNT_ID=',
      'line 2 (CLOUDFLARE_ACCOUNT_ID) is empty',
    ],
  ])('refuses %s, naming the line', (_, text, problem) => {
    const result = parseCredentials(text);
    expect('problem' in result && result.problem).toContain(problem);
  });

  it('never echoes a value in a problem', () => {
    const result = parseCredentials(
      `CLOUDFLARE_API_TOKEN=${TOKEN_VALUE}\nnot a line ${TOKEN_VALUE}`,
    );
    expect('problem' in result && result.problem).not.toContain(TOKEN_VALUE);
  });
});

describe('loadCredentials', () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'deploy-creds-'));
    file = join(dir, 'credentials');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function save(text: string, mode = 0o600): void {
    writeFileSync(file, text);
    chmodSync(file, mode);
  }

  it('uses the environment and never reads the file when both are set', () => {
    save('garbage', 0o644);
    expect(
      loadCredentials(
        { CLOUDFLARE_API_TOKEN: 'e1', CLOUDFLARE_ACCOUNT_ID: 'e2' },
        file,
      ),
    ).toEqual({
      credentials: { CLOUDFLARE_API_TOKEN: 'e1', CLOUDFLARE_ACCOUNT_ID: 'e2' },
    });
  });

  it('reads the file, with the environment winning per name', () => {
    save(BOTH);
    expect(loadCredentials({}, file)).toEqual({
      credentials: {
        CLOUDFLARE_API_TOKEN: TOKEN_VALUE,
        CLOUDFLARE_ACCOUNT_ID: ACCOUNT_VALUE,
      },
    });
    expect(loadCredentials({ CLOUDFLARE_ACCOUNT_ID: 'e2' }, file)).toEqual({
      credentials: {
        CLOUDFLARE_API_TOKEN: TOKEN_VALUE,
        CLOUDFLARE_ACCOUNT_ID: 'e2',
      },
    });
  });

  it.each([0o644, 0o640, 0o604])(
    'refuses a file others can read (mode %o)',
    (mode) => {
      save(BOTH, mode);
      const result = loadCredentials({}, file);
      expect('problem' in result && result.problem).toContain('chmod 600');
    },
  );

  it('says how to set up when there is no file', () => {
    const result = loadCredentials({}, file);
    expect('problem' in result && result.problem).toContain(
      'npm run deploy:setup',
    );
  });

  it('explains, rather than crashes, when the path is not a readable file', () => {
    const result = loadCredentials({}, join(dir, 'missing-dir-is-file'));
    expect('problem' in result).toBe(true);
    writeFileSync(join(dir, 'blocker'), '');
    const notDir = loadCredentials({}, join(dir, 'blocker', 'credentials'));
    expect('problem' in notDir && notDir.problem).toContain('ENOTDIR');
  });

  it('names what the file lacks', () => {
    save(`CLOUDFLARE_API_TOKEN=${TOKEN_VALUE}\n`);
    const result = loadCredentials({}, file);
    expect('problem' in result && result.problem).toContain(
      'lacks CLOUDFLARE_ACCOUNT_ID',
    );
  });
});

describe('credentialsFile', () => {
  it('lives under the config folder, outside any repo', () => {
    expect(credentialsFile({ HOME: '/h' })).toBe(
      '/h/.config/kardabra-deploy/credentials',
    );
    expect(credentialsFile({ HOME: '/h', XDG_CONFIG_HOME: '/x' })).toBe(
      '/x/kardabra-deploy/credentials',
    );
  });
});
