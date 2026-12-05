// TikLive test harness — loads each game headless at 1080x1920, fails on ANY
// console error or page error, injects a scripted event sequence, asserts the
// game state actually changed, and screenshots the result.
// Usage: node tests/harness.mjs [game-slug ...]
//   no args  -> every folder under games/
//   one slug -> just that game (e.g. node tests/harness.mjs 001-team-clash)
let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  // Fallbacks for environments where Playwright is installed outside this
  // repository: PLAYWRIGHT_MODULE, then the maintainer's local tools folder.
  const candidates = [
    process.env.PLAYWRIGHT_MODULE,
    new URL('../../../Desktop/ricksclips-style/tools/node_modules/playwright/index.mjs', import.meta.url).href,
  ].filter(Boolean);
  let lastError;
  for (const candidate of candidates) {
    try {
      ({ chromium } = await import(candidate));
      break;
    } catch (e) {
      lastError = e;
    }
  }
  if (!chromium) {
    throw new Error('Playwright not found. Install it or set PLAYWRIGHT_MODULE. ' + (lastError?.message || ''));
  }
}
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GAMES_DIR = path.join(ROOT, 'games');
const SEQ_DIR = path.join(ROOT, 'tests', 'sequences');
const SHOT_DIR = path.join(ROOT, 'tests', 'screenshots');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(req.url.split('?')[0]);
      let filePath = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
      if (!filePath.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) filePath = path.join(filePath, 'index.html');
      fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function genericSequence() {
  // Fallback when a game ships no tests/sequences/<slug>.json.
  // Covers every event type; per-game files should be more specific.
  const v = (name) => ({ name, photoUrl: '' });
  return [
    { event: { type: 'join', viewer: v('Ava') }, delayMs: 200 },
    { event: { type: 'comment', viewer: v('Ava'), text: 'A' }, delayMs: 200 },
    { event: { type: 'comment', viewer: v('Liam'), text: 'B' }, delayMs: 200 },
    { event: { type: 'like', viewer: v('Maya'), count: 50 }, delayMs: 200 },
    { event: { type: 'gift', viewer: v('Noah'), coins: 10 }, delayMs: 300 },
    { event: { type: 'gift', viewer: v('Zoe'), coins: 199 }, delayMs: 300 },
    { event: { type: 'gift', viewer: v('Ethan'), coins: 999 }, delayMs: 300 },
    { event: { type: 'share', viewer: v('Luna') }, delayMs: 200 },
    { event: { type: 'follow', viewer: v('Omar') }, delayMs: 200 },
    { event: { type: 'comment', viewer: v('Ivy'), text: 'hello' }, delayMs: 200 },
  ];
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function testGame(browser, base, slug) {
  const dir = path.join(GAMES_DIR, slug);
  const result = { slug, pass: false, errors: [], detail: '' };
  if (!fs.existsSync(path.join(dir, 'index.html'))) {
    result.errors.push('missing index.html');
    return result;
  }
  const seqPath = path.join(SEQ_DIR, slug + '.json');
  let sequence = genericSequence();
  let seqSource = 'generic';
  if (fs.existsSync(seqPath)) {
    try { sequence = JSON.parse(fs.readFileSync(seqPath, 'utf8')); seqSource = 'per-game'; }
    catch (e) { result.errors.push('bad sequence json: ' + e.message); return result; }
  }

  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('favicon')) consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push('pageerror: ' + err.message));

  try {
    await page.goto(base + '/games/' + slug + '/', { waitUntil: 'load', timeout: 15000 });
    await sleep(1200);
    const boot = await page.evaluate(() => ({
      hasApi: !!window.__tiklive,
      gameId: window.__tiklive ? window.__tiklive.gameId : null,
      state: window.__tiklive ? window.__tiklive.state() : null,
    }));
    if (!boot.hasApi) { result.errors.push('window.__tiklive missing — engine not loaded or game not registered'); return result; }
    if (!boot.gameId) { result.errors.push('game did not register an id (TikLive.registerGame not called)'); return result; }
    const before = JSON.stringify(boot.state);

    await page.evaluate((seq) => window.__tiklive.runSequence(seq, 300), sequence);
    const totalDelay = sequence.reduce((s, it) => s + (it.delayMs != null ? it.delayMs : 300), 0);
    await sleep(totalDelay + 2500); // let like-buckets flush and animations settle

    const afterState = await page.evaluate(() => window.__tiklive.state());
    const after = JSON.stringify(afterState);
    if (before === after) result.errors.push('state did not change after event sequence (seq: ' + seqSource + ')');

    fs.mkdirSync(SHOT_DIR, { recursive: true });
    await page.screenshot({ path: path.join(SHOT_DIR, slug + '.png') });

    if (consoleErrors.length) result.errors.push(...consoleErrors.map((e) => 'console: ' + e));
    result.detail = 'seq=' + seqSource + ' events=' + sequence.length;
    result.pass = result.errors.length === 0;
  } catch (e) {
    result.errors.push('harness exception: ' + e.message);
  } finally {
    await page.close();
  }
  return result;
}

async function main() {
  const wanted = process.argv.slice(2);
  let slugs = wanted.length ? wanted : fs.readdirSync(GAMES_DIR).filter((d) => fs.statSync(path.join(GAMES_DIR, d)).isDirectory()).sort();
  if (!slugs.length) { console.log('No games found under games/.'); process.exit(1); }
  const { server, port } = await serve();
  const base = 'http://127.0.0.1:' + port;
  const browser = await chromium.launch({ headless: true });
  let pass = 0, fail = 0;
  for (const slug of slugs) {
    const r = await testGame(browser, base, slug);
    if (r.pass) { pass++; console.log('PASS ' + slug + ' (' + r.detail + ')'); }
    else {
      fail++;
      console.log('FAIL ' + slug + ' (' + r.detail + ')');
      r.errors.forEach((e) => console.log('     - ' + e));
    }
  }
  await browser.close();
  server.close();
  console.log('---');
  console.log('TOTAL ' + (pass + fail) + '  PASS ' + pass + '  FAIL ' + fail);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
