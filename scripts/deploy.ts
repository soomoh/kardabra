/**
 * Uploads the three sites to Cloudflare Pages: `npm run deploy`.
 *
 * Refuses, before uploading anything, when the Cloudflare credentials are
 * missing or unsafe (see below), when the branch isn't main, when the
 * working tree has uncommitted or untracked files before or after the
 * checks (what ships must be a commit), or when any check fails:
 * format, lint, unit tests, browser tests, then the sites build and its
 * header check (scripts/sites.ts).
 *
 * Credentials come from the environment or a private file outside the repo
 * (scripts/deployCredentials.ts; `npm run deploy:setup` writes it once):
 *   CLOUDFLARE_API_TOKEN   an API token scoped to "Cloudflare Pages: Edit"
 *   CLOUDFLARE_ACCOUNT_ID  the account that owns the three Pages projects
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { CREDENTIALS, loadCredentials } from './deployCredentials.ts';
import { OUT, SITES } from './sites.ts';

function refuse(reason: string): never {
  console.error(`deploy: ${reason}\nNothing was uploaded.`);
  process.exit(1);
}

// Only wrangler gets the token: the checks run every dev dependency and
// plugin, none of which has any business reading it.
const checkEnv = { ...process.env };
for (const name of CREDENTIALS) delete checkEnv[name];

function run(command: string, args: string[]): void {
  execFileSync(command, args, { stdio: 'inherit', env: checkEnv });
}

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', env: checkEnv }).trim();
}

/** Refuses unless the tree is exactly the commit about to be labelled. */
function refuseIfDirty(when: string): void {
  const dirty = git('status', '--porcelain');
  if (dirty) {
    refuse(
      `the working tree has changes ${when}. Commit or stash them:\n${dirty}`,
    );
  }
}

const loaded = loadCredentials(process.env);
if ('problem' in loaded) refuse(loaded.problem);
const { credentials } = loaded;

// Every upload is a production deploy (`--branch main` below).
const branch = git('branch', '--show-current');
if (branch !== 'main') {
  refuse(`you are on "${branch || 'a detached HEAD'}"; deploy from main.`);
}
refuseIfDirty('before the checks');

for (const script of [
  'format:check',
  'lint',
  'test',
  'test:e2e',
  'build:sites',
]) {
  try {
    run('npm', ['run', script]);
  } catch {
    refuse(`npm run ${script} failed.`);
  }
}
// A check that rewrote a tracked file would ship something no commit holds.
refuseIfDirty('after the checks');

const commit = git('rev-parse', 'HEAD');

// One site at a time; each is its own Pages project, so a failure leaves
// the sites already uploaded live and the rest on their previous version.
for (const site of SITES) {
  console.log(`\nUploading ${site.domain} (Pages project ${site.project})`);
  try {
    execFileSync(
      'npm',
      [
        'exec',
        '--no-install',
        '--',
        'wrangler',
        'pages',
        'deploy',
        join(OUT, site.dir),
        '--project-name',
        site.project,
        '--branch',
        'main',
        '--commit-hash',
        commit,
        '--commit-dirty=false',
      ],
      {
        stdio: 'inherit',
        // Wrangler reports usage to Cloudflare unless told not to.
        env: {
          ...process.env,
          ...credentials,
          WRANGLER_SEND_METRICS: 'false',
        },
      },
    );
  } catch {
    console.error(
      `deploy: uploading ${site.domain} failed; the sites listed above it are live.`,
    );
    process.exit(1);
  }
}

console.log(`\nDeployed ${commit.slice(0, 7)} to every site.`);
