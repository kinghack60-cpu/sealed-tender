// Records the demo video by driving the real app in a headless browser.
// Every action is a real transaction on BSC testnet.
//
//   node scripts/record-demo.mjs            (needs tBNB in the deployer wallet)
//
// Writes docs/video/segment-*.webm, then scripts/stitch.sh turns them into docs/demo.mp4.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { ethers } from 'ethers';
import { chromium } from 'playwright';
import { deployerKey } from './lib-keys.mjs';

const RPC = 'https://bsc-testnet.bnbchain.org';
const OUT = new URL('../docs/video/', import.meta.url).pathname;
const KEYS = new URL('../demo-keys.json', import.meta.url).pathname;

mkdirSync(OUT, { recursive: true });
// Segments are only removed by hand, so a partial run can be resumed with ONLY=…

const provider = new ethers.JsonRpcProvider(RPC, 97);
const buyer = new ethers.Wallet(deployerKey(), provider);

let keys;
try {
  keys = JSON.parse(readFileSync(KEYS, 'utf8'));
} catch {
  keys = {
    supplierA: ethers.Wallet.createRandom().privateKey,
    supplierB: ethers.Wallet.createRandom().privateKey,
    supplierC: ethers.Wallet.createRandom().privateKey,
    auditor: ethers.Wallet.createRandom().privateKey,
  };
  writeFileSync(KEYS, JSON.stringify(keys, null, 2));
}

const actors = {
  buyer: { pk: buyer.privateKey, addr: buyer.address },
  supplierA: { pk: keys.supplierA, addr: new ethers.Wallet(keys.supplierA).address },
  supplierB: { pk: keys.supplierB, addr: new ethers.Wallet(keys.supplierB).address },
  supplierC: { pk: keys.supplierC, addr: new ethers.Wallet(keys.supplierC).address },
  auditor: { pk: keys.auditor, addr: new ethers.Wallet(keys.auditor).address },
};

const APP = process.env.APP_URL || 'http://127.0.0.1:4173/';

// Each participant needs a little tBNB for gas; top up only when short.
for (const [name, actor] of Object.entries(actors)) {
  if (name === 'buyer') continue;
  const bal = await provider.getBalance(actor.addr);
  if (bal < ethers.parseEther('0.002')) {
    await (await buyer.sendTransaction({ to: actor.addr, value: ethers.parseEther('0.004') })).wait();
    console.log(`funded ${name}`);
  }
}
const STATE = new URL('../demo-state.json', import.meta.url).pathname;
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (n) => !ONLY || ONLY.includes(String(n));
let state = {};
try {
  state = JSON.parse(readFileSync(STATE, 'utf8'));
} catch {
  state = {};
}

/* ------------------------------------------------------------------ plumbing */

const server = spawn('npx', ['vite', 'preview', '--port', '4173'], {
  cwd: new URL('../frontend/', import.meta.url).pathname,
  stdio: 'ignore',
  detached: false,
});
await new Promise((r) => setTimeout(r, 4000));

const browser = await chromium.launch();

async function scene(name, fn) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 820 },
    recordVideo: { dir: OUT, size: { width: 1280, height: 820 } },
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[${name}] page error: ${e.message}`));
  const video = page.video();
  try {
    await fn(page);
  } catch (e) {
    const ui = await page.evaluate(() => document.getElementById('log')?.textContent || '').catch(() => '');
    const status = await page.evaluate(() => document.getElementById('s-status')?.textContent || '').catch(() => '');
    console.log(`[${name}] failed. status="${status}" log="${ui.slice(-600)}"`);
    throw e;
  } finally {
    await ctx.close();
    const path = OUT + `${name}.webm`;
    await video?.saveAs(path);
    console.log('saved', path);
  }
}

async function caption(page, text) {
  await page.evaluate((t) => {
    let el = document.getElementById('__cap');
    if (!el) {
      el = document.createElement('div');
      el.id = '__cap';
      el.style.cssText = [
        'position:fixed', 'left:0', 'right:0', 'bottom:0', 'z-index:9999',
        'background:rgba(8,10,14,.92)', 'color:#e8ecf3', 'padding:16px 24px',
        'font:15px/1.4 -apple-system,Segoe UI,sans-serif', 'border-top:1px solid #232a35',
        'text-align:center', 'letter-spacing:.01em',
      ].join(';');
      document.body.appendChild(el);
    }
    el.textContent = t;
  }, text);
  await page.waitForTimeout(900);
}

async function signIn(page, actor) {
  await page.fill('#pk', actor.pk);
  await page.click('#pk-btn');
  await page.waitForSelector('#wallet-chip:not(.hidden)', { timeout: 60_000 });
  await waitLog(page, 'Encryption ready', 90_000);
  await page.waitForTimeout(800);
}

async function waitLog(page, needle, timeout = 180_000) {
  await page.waitForFunction(
    (n) => (document.getElementById('log')?.textContent || '').includes(n),
    needle,
    { timeout },
  );
}

/* --------------------------------------------------------------------- scenes */

// 1. buyer opens the tender and seals a budget
let tenderAddr = state.tenderAddr || '';
if (want(1)) await scene('segment-1', async (page) => {
  await page.goto(APP, { waitUntil: 'networkidle' });
  await caption(page, 'Three vendors. One contract. Nobody sees anybody\u2019s price.');
  await page.click('#connect-btn');
  await page.waitForSelector('#localkey:not(.hidden)', { timeout: 15_000 });
  await signIn(page, actors.buyer);
  await caption(page, 'Buyer: seal a budget cap. It is encrypted in the browser, before it is sent.');

  await page.fill('#t-title', 'Server refresh, Q1');
  const dl = new Date(Date.now() + 420 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  await page.fill(
    '#t-deadline',
    `${dl.getFullYear()}-${pad(dl.getMonth() + 1)}-${pad(dl.getDate())}T${pad(dl.getHours())}:${pad(dl.getMinutes())}`,
  );
  await page.fill('#t-budget', '1000');
  await page.click('#create-btn');
  await waitLog(page, 'Budget sealed', 240_000);
  await page.waitForTimeout(1200);
  await caption(page, 'The chain stores a 32-byte handle, not the number.');
  await page.waitForTimeout(1800);
  tenderAddr = (await page.textContent('#footer-tender')) || '';
  if (!ethers.isAddress(tenderAddr)) throw new Error('no tender address on screen');
  writeFileSync(STATE, JSON.stringify({ tenderAddr }, null, 2));
  console.log('tender', tenderAddr);
});

const link = `${APP}?tender=${tenderAddr}`;

// 2-4. suppliers bid
const bids = [
  ['segment-2', 'supplierA', '500', 'Supplier A encrypts 500 in the browser.'],
  ['segment-3', 'supplierB', '300', 'Supplier B bids 300. A never sees it, and neither does the buyer.'],
  ['segment-4', 'supplierC', '700', 'Supplier C bids 700. Three sealed prices, none of them readable onchain.'],
];

for (const [name, who, amount, cap] of bids) {
  if (!want(name.replace('segment-', ''))) continue;
  await scene(name, async (page) => {
    await page.goto(link, { waitUntil: 'networkidle' });
    await page.click('#connect-btn');
    await page.waitForSelector('#localkey:not(.hidden)', { timeout: 15_000 });
    await signIn(page, actors[who]);
    await caption(page, cap);
    await page.fill('#bid-amount', amount);
    await page.click('#bid-btn');
    await waitLog(page, 'Bid submitted', 240_000);
    await page.waitForTimeout(1500);
    if (who !== 'supplierA') return;
    await caption(page, 'Only the bidder can decrypt their own bid.');
    await page.click('#mybid-btn');
    await page.waitForFunction(
      () => /cUSDT/.test(document.getElementById('mybid-out')?.textContent || ''),
      { timeout: 120_000 },
    );
    await page.waitForTimeout(2500);
  });
}

// 5. buyer finalizes, reveals, and opens the book to an auditor
if (want(5)) await scene('segment-5', async (page) => {
  await page.goto(link, { waitUntil: 'networkidle' });
  await page.click('#connect-btn');
  await page.waitForSelector('#localkey:not(.hidden)', { timeout: 15_000 });
  await signIn(page, actors.buyer);

  const alreadyFinal = ((await page.textContent('#s-status')) || '').includes('Finalized');
  if (!alreadyFinal) {
    await caption(page, 'Waiting for the deadline. The contract already knows the lowest bid.');
    await page.waitForFunction(
      () => (document.getElementById('s-status')?.textContent || '').includes('awaiting'),
      null,
      { timeout: 420_000 },
    );
    await page.waitForTimeout(3000);
    await page.click('#finalize-btn');
    await waitLog(page, 'Tender finalized', 180_000);
  }
  await caption(page, 'The winner index is public. The price is readable by the buyer only.');
  await page.click('#reveal-btn');
  await page.waitForFunction(
    () => /Winner/.test(document.getElementById('reveal-out')?.textContent || ''),
    null,
    { timeout: 180_000 },
  );
  await page.waitForTimeout(3500);

  await caption(page, 'The buyer can open the book to a named auditor.');
  await page.fill('#auditor-addr', actors.auditor.addr);
  await page.click('#audit-btn');
  await waitLog(page, 'can now decrypt all bids', 180_000);
  await page.waitForTimeout(2000);
});

// 6. auditor view
if (want(6)) await scene('segment-6', async (page) => {
  await page.goto(link, { waitUntil: 'networkidle' });
  await page.click('#connect-btn');
  await page.waitForSelector('#localkey:not(.hidden)', { timeout: 15_000 });
  await signIn(page, actors.auditor);
  await caption(page, 'The auditor sees every sealed bid. Nobody else ever will.');
  await page.click('#audit-reveal-btn');
  await page.waitForFunction(
    () => (document.getElementById('audit-out')?.textContent || '').includes('cUSDT'),
    null,
    { timeout: 180_000 },
  );
  await page.waitForTimeout(4000);
});

await browser.close();
server.kill('SIGTERM');
if (!tenderAddr) throw new Error('no tender address available for later scenes');
console.log('tender address:', tenderAddr);
