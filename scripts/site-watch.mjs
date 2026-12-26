// Checks that gruffarchive.art is healthy and says so only when something changes (a new problem, or a fix).
// Run: node scripts/site-watch.mjs
// Checks: the home page, the live price function, the catalog pool, the scheduled inventory on GitHub (its last run
// failed, or no run succeeded for over 13 hours), and that what the inventory brought is on the live site.
// State lives in .superpowers/watch-state.json (git-ignored).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const SITE = 'https://gruffarchive.art';
const REPO = 'gruffishere/gruff-archive';
const STATE = '.superpowers/watch-state.json';
const PUL = '0x29457b2b50d3da1ca6c356f82212f65d283c09e6';

const get = async (url, init) => {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 30_000);
  try {
    return await fetch(url, { ...init, signal: ctl.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
};

const problems = {};
const check = async (name, fn) => {
  try {
    const issue = await fn();
    if (issue) problems[name] = issue;
  } catch (err) {
    problems[name] = `unreachable (${err.name === 'AbortError' ? 'timed out' : err.message})`;
  }
};

let shownInventory = null; // the inventory time the live home page carries
await check('home page', async () => {
  const r = await get(`${SITE}/`);
  if (!r.ok) return `answered ${r.status}`;
  const html = await r.text();
  if (!html.includes('gruff')) return 'answered, but without the site in it';
  shownInventory = [...html.matchAll(/data-ago="([^"]+)"/g)].map((m) => m[1]).sort().at(-1) ?? null;
});
await check('live price', async () => {
  const r = await get(`${SITE}/api/listing?contract=${PUL}&id=1`);
  if (!r.ok) return `answered ${r.status}`;
  const j = await r.json();
  if (!('listing' in j)) return 'answered without a listing field';
});
await check('catalog pool', async () => {
  const r = await get(`${SITE}/catalog/pool.json`);
  if (!r.ok) return `answered ${r.status}`;
});
let lastGoodRun = null;
await check('scheduled inventory', async () => {
  const r = await get(`https://api.github.com/repos/${REPO}/actions/runs?per_page=10`, { headers: { accept: 'application/vnd.github+json' } });
  if (!r.ok) return null; // GitHub's own hiccup or rate limit: not a site problem
  const runs = (await r.json()).workflow_runs ?? [];
  const done = runs.filter((x) => x.status === 'completed');
  const last = done[0];
  lastGoodRun = done.find((x) => x.conclusion === 'success') ?? null;
  if (last && last.conclusion !== 'success') return `last run ${last.conclusion} (${last.created_at}): ${last.html_url}`;
  if (lastGoodRun && Date.now() - Date.parse(lastGoodRun.created_at) > 13 * 3600_000) return `no successful run since ${lastGoodRun.created_at}`;
});
// In December 2026 the inventory kept succeeding while Cloudflare failed to build it, so the site stood still for eleven
// days unnoticed. A build takes minutes: an hour after a good run, the live site must carry that run's inventory.
await check('published site', async () => {
  if (!shownInventory || !lastGoodRun) return null; // already reported above, or GitHub did not answer
  const waited = Date.now() - Date.parse(lastGoodRun.updated_at) > 3600_000;
  if (waited && Date.parse(shownInventory) < Date.parse(lastGoodRun.created_at)) return `still shows the inventory of ${shownInventory}, newer ones are not being published (look at the Cloudflare Pages build)`;
});

const prev = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : { problems: {} };
const lines = [];
for (const [name, issue] of Object.entries(problems)) if (prev.problems[name] !== issue) lines.push(`PROBLEM · ${name}: ${issue}`);
for (const name of Object.keys(prev.problems)) if (!problems[name]) lines.push(`FIXED · ${name} is fine again`);
mkdirSync('.superpowers', { recursive: true });
writeFileSync(STATE, JSON.stringify({ problems, at: new Date().toISOString() }, null, 2) + '\n');
console.log(lines.length ? lines.join('\n') : Object.keys(problems).length ? 'no change (known problems still open)' : 'site ok');
