// Prints the checks a change needs beyond CI's pnpm check, lint and test, from the files changed since main.
// Usage: pnpm checks:changed [base]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const read = (path: string) => readFileSync(path, 'utf8');

const batchCovered = [...(read('.agents/skills/verify-batch-concurrency/scripts/check.ts').match(/const covered = \[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((match) => match[1]!);
const ciDrives = [...read('.github/workflows/ci-cd.yml').matchAll(/^\s*drives: (.+)$/gm)].flatMap((match) => match[1]!.trim().split(/\s+/));

export type Rule = { when: RegExp | string[]; run: string; why: string };
export const rules: Rule[] = [
  { when: /^apps\/(dashboard|publication)\//, run: 'pnpm test:browser', why: 'panel or publication change' },
  { when: /^apps\/dashboard\/src\/(pages|components|layouts|styles)\//, run: `pnpm verify --jobs 3 ${ciDrives.join(' ')}`, why: 'panel UI or copy change' },
  { when: /^(apps\/mobile\/|apps\/publication\/src\/preview)/, run: 'pnpm verify:mobile', why: 'mobile app or preview route change (needs Xcode, Maestro, Java 17; CI does not run it)' },
  { when: /^(packages\/monitoring\/|apps\/dashboard\/src\/worker\.ts$)/, run: 'pnpm test:panel-monitoring', why: 'error monitoring or panel Worker entry change' },
  { when: batchCovered, run: 'node .agents/skills/verify-batch-concurrency/scripts/check.ts', why: 'batch command, receipts or schema change (TLA+ model, about 4 minutes)' },
  { when: /^(packages\/(contracts|client|rest)|apps\/cli|skills)\//, run: 'pnpm test:rest-cli && pnpm test:packages && pnpm test:rest-cli:browser', why: 'contract, client, REST or CLI change (CI runs the package and CLI browser proofs)' },
  { when: /^packages\/db\/migrations\//, run: 'echo "Migrate production before merge: docs/ci-cd.md#migrate-the-production-database-before-merge"', why: 'new migration; no check can do this, it needs production credentials' },
];

// Without an origin/main (a fresh clone, a worktree with no remote) the diff is the uncommitted work.
export function baseRef(mergeBase: () => string) {
  try { return mergeBase(); } catch { return 'HEAD'; }
}

export function checksFor(files: string[]) {
  return rules.filter(({ when }) => files.some((file) => Array.isArray(when) ? when.includes(file) : when.test(file)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const base = process.argv[2] ?? baseRef(() => execFileSync('git', ['merge-base', 'HEAD', 'origin/main'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim());
  const files = [...new Set([...git('diff', '--name-only', base).split('\n'), ...git('ls-files', '--others', '--exclude-standard').split('\n')].filter(Boolean))];
  const needed = checksFor(files);
  console.log(needed.length ? needed.map(({ run, why }) => `${run}    # ${why}`).join('\n') : 'Nothing beyond pnpm check, pnpm lint and pnpm test.');
}
