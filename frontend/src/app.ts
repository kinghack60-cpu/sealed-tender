import { ethers } from 'ethers';
import { ABI, BYTECODE } from './artifact';
import { CHAIN, EXPLORER_ADDR, EXPLORER_TX, STORAGE_KEY, shortAddr, shortHandle } from './config';
import { decryptAsUser, decryptPublic, encryptU64, getInstance } from './fhe';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const abi = ABI as unknown as ethers.InterfaceAbi;

type Meta = {
  buyer: string;
  title: string;
  deadline: bigint;
  finalized: boolean;
  count: number;
};

let signer: ethers.Signer | null = null;
let address = '';
let instance: Awaited<ReturnType<typeof getInstance>> | null = null;
let instancePromise: Promise<Awaited<ReturnType<typeof getInstance>>> | null = null;

/** Wait for the relayer client; actions can be clicked before it finishes booting. */
async function ensureInstance() {
  if (instance) return instance;
  if (!instancePromise) throw new Error('Connect a wallet first.');
  instance = await instancePromise;
  return instance;
}
let tender: ethers.Contract | null = null;
let tenderAddr = '';
let meta: Meta = { buyer: '', title: '', deadline: 0n, finalized: false, count: 0 };

/* ------------------------------------------------------------------ ui bits */

function log(msg: string, cls: 'work' | 'ok' | 'err' = 'work') {
  const box = $('log');
  box.classList.remove('hidden');
  const line = document.createElement('div');
  line.className = `line ${cls}`;
  const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  line.textContent = `${t}  ${msg}`;
  box.appendChild(line);
  box.scrollTop = box.scrollHeight;
}

async function busy(btn: HTMLButtonElement, fn: () => Promise<void>) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Working…';
  try {
    await fn();
  } catch (e: unknown) {
    const msg = (e as { shortMessage?: string; message?: string }).shortMessage
      ?? (e as Error).message
      ?? String(e);
    log(msg, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

/* --------------------------------------------------------------- wallet side */

async function ensureChain(eth: any) {
  const hexId = '0x' + CHAIN.id.toString(16);
  try {
    await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hexId }] });
  } catch (e: any) {
    if (e?.code === 4902 || e?.data?.originalError?.code === 4902) {
      await eth.request({
        method: 'wallet_addEthereumChain',
        params: [{
          chainId: hexId,
          chainName: CHAIN.name,
          nativeCurrency: CHAIN.currency,
          rpcUrls: [CHAIN.rpcUrl],
          blockExplorerUrls: [CHAIN.explorer],
        }],
      });
    } else {
      throw e;
    }
  }
}

async function connectInjected() {
  const eth = (window as any).ethereum;
  if (!eth) {
    $('localkey').classList.remove('hidden');
    log('No browser wallet found. Use a test key below, or install a wallet.', 'err');
    return;
  }
  const provider = new ethers.BrowserProvider(eth);
  await provider.send('eth_requestAccounts', []);
  await ensureChain(eth);
  signer = await provider.getSigner();
  await onConnected(eth);
}

async function connectLocal(pk: string) {
  const provider = new ethers.JsonRpcProvider(CHAIN.rpcUrl, CHAIN.id);
  const wallet = new ethers.Wallet(pk.trim().startsWith('0x') ? pk.trim() : `0x${pk.trim()}`, provider);
  signer = wallet;
  await onConnected(CHAIN.rpcUrl);
  $('localkey').classList.add('hidden');
}

async function onConnected(network: unknown) {
  address = await signer!.getAddress();
  $('wallet-chip').textContent = shortAddr(address);
  $('wallet-chip').classList.remove('hidden');
  $('connect-btn').textContent = 'Connected';
  log(`Wallet ${shortAddr(address)} on ${CHAIN.name}`, 'ok');
  instancePromise = getInstance(network);
  instance = await instancePromise;
  log('Encryption ready.', 'ok');
  await loadTender(tenderAddr || new URLSearchParams(location.search).get('tender') || localStorage.getItem(STORAGE_KEY) || '');
}

/* -------------------------------------------------------------- tender state */

async function loadTender(addr: string) {
  if (!addr || !ethers.isAddress(addr)) {
    if (addr) log('That does not look like an address.', 'err');
    return;
  }
  tenderAddr = ethers.getAddress(addr);
  localStorage.setItem(STORAGE_KEY, tenderAddr);
  tender = new ethers.Contract(tenderAddr, abi, signer ?? new ethers.JsonRpcProvider(CHAIN.rpcUrl, CHAIN.id));
  $('tender-card').classList.remove('hidden');
  $('chain-card').classList.remove('hidden');
  $('tender-addr').innerHTML = `<a href="${EXPLORER_ADDR(tenderAddr)}" target="_blank" rel="noreferrer">${shortAddr(tenderAddr)}</a>`;
  $('footer-tender').textContent = tenderAddr;
  const url = new URL(location.href);
  url.searchParams.set('tender', tenderAddr);
  history.replaceState(null, '', url.toString());
  await refresh();
}

async function refresh() {
  if (!tender) return;
  const [title, buyer, deadline, count, finalized] = await Promise.all([
    tender.title(),
    tender.buyer(),
    tender.deadline(),
    tender.bidderCount(),
    tender.finalized(),
  ]);
  meta = { title, buyer, deadline: BigInt(deadline), finalized, count: Number(count) };

  $('s-title').textContent = title || '—';
  $('s-buyer').textContent = shortAddr(buyer);
  $('s-deadline').textContent = new Date(Number(meta.deadline) * 1000).toLocaleString();
  $('s-bids').textContent = String(meta.count);

  const now = Math.floor(Date.now() / 1000);
  const open = !finalized && Number(meta.deadline) >= now;
  const status = finalized ? 'Finalized' : open ? 'Open for bids' : 'Closed, awaiting finalize';
  $('s-status').textContent = status;
  $('s-status').style.color = finalized ? 'var(--ok)' : open ? 'var(--accent)' : 'var(--warn)';

  const isBuyer = address && buyer.toLowerCase() === address.toLowerCase();
  $('buyer-block').classList.toggle('hidden', !isBuyer);
  $('supplier-block').classList.toggle('hidden', !!isBuyer);
  ($('bid-btn') as HTMLButtonElement).disabled = !open;
  ($('finalize-btn') as HTMLButtonElement).disabled = open || finalized;
  ($('reveal-btn') as HTMLButtonElement).disabled = !finalized;
  ($('audit-btn') as HTMLButtonElement).disabled = !finalized;
  ($('mybid-btn') as HTMLButtonElement).disabled = !address;

  await paintChain();
}

async function paintChain() {
  const rows = $('chain-rows');
  rows.innerHTML = '';
  if (!tender) return;
  for (let i = 0; i < meta.count; i++) {
    const bidder: string = await tender.bidderAt(i);
    const handle: string = await tender.bidOf(bidder);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${i}</td>
      <td class="mono">${shortAddr(bidder)}</td>
      <td class="mono sealed">${shortHandle(handle)}</td>`;
    rows.appendChild(tr);
  }
}

/* ------------------------------------------------------------------- actions */

async function createTender() {
  if (!signer) throw new Error('Connect a wallet first.');
  const title = ($('t-title') as HTMLInputElement).value.trim() || 'Untitled tender';
  const deadlineStr = ($('t-deadline') as HTMLInputElement).value;
  if (!deadlineStr) throw new Error('Pick a deadline.');
  const deadline = BigInt(Math.floor(new Date(deadlineStr).getTime() / 1000));
  if (deadline <= BigInt(Math.floor(Date.now() / 1000))) throw new Error('Deadline must be in the future.');
  const budgetRaw = ($('t-budget') as HTMLInputElement).value.trim();

  log('Deploying tender contract…');
  const factory = new ethers.ContractFactory(abi, BYTECODE, signer);
  const deployed = await factory.deploy(title, deadline);
  const tx = deployed.deploymentTransaction();
  await deployed.waitForDeployment();
  const addr = await deployed.getAddress();
  log(`Tender deployed at ${addr}`, 'ok');
  if (tx) log(`tx ${EXPLORER_TX(tx.hash)}`);

  await loadTender(addr);

  if (budgetRaw) {
    const value = BigInt(budgetRaw.replace(/[^0-9]/g, ''));
    if (value <= 0n) throw new Error('Budget must be a positive whole number.');
    log('Encrypting the budget in this browser…');
    const inst = await ensureInstance();
    const enc = await encryptU64(inst, addr, address, value);
    log(`Ciphertext handle ${shortHandle(enc.handle)} produced locally`, 'ok');
    const c = new ethers.Contract(addr, abi, signer);
    const t = await c.sealBudget(enc.handle, enc.inputProof);
    log('Sealing budget onchain…');
    await t.wait();
    log('Budget sealed. Nobody can read it, not even the buyer’s counterparties.', 'ok');
    await refresh();
  }
}

async function submitBid() {
  if (!tender || !signer) throw new Error('Connect a wallet first.');
  const raw = ($('bid-amount') as HTMLInputElement).value.trim();
  const value = BigInt(raw.replace(/[^0-9]/g, ''));
  if (value <= 0n) throw new Error('Enter a bid amount.');
  log('Encrypting your bid in this browser…');
  const inst = await ensureInstance();
  const enc = await encryptU64(inst, tenderAddr, address, value);
  log(`Ciphertext handle ${shortHandle(enc.handle)} produced locally`, 'ok');
  const t = await tender.submitBid(enc.handle, enc.inputProof);
  log('Submitting sealed bid…');
  await t.wait();
  log('Bid submitted. Only you can decrypt it.', 'ok');
  ($('bid-amount') as HTMLInputElement).value = '';
  await refresh();
}

async function finalize() {
  if (!tender) throw new Error('No tender loaded.');
  const t = await tender.finalize();
  log('Finalizing… the winner index becomes publicly decryptable, the price stays sealed.', 'work');
  await t.wait();
  log('Tender finalized.', 'ok');
  await refresh();
}

async function revealWinner() {
  if (!tender) throw new Error('No tender loaded.');
  const out = $('reveal-out');
  out.textContent = 'Asking the KMS for the public winner index…';
  const idxHandle: string = await tender.winnerIndex();
  const inst = await ensureInstance();
  const clear = await decryptPublic(inst, [idxHandle]);
  const idx = Number(clear[idxHandle] as bigint);
  const winner: string = await tender.bidderAt(idx);

  const priceHandle: string = await tender.winningBid();
  let price = 'not readable by you';
  try {
    const d = await decryptAsUser(inst, signer!, tenderAddr, [priceHandle]);
    price = `${(d[priceHandle] as bigint).toString()} cUSDT`;
  } catch {
    /* not the buyer, or not granted */
  }

  let budgetLine = '';
  const budgetHandle: string = await tender.withinBudget();
  if (!/^0x0{64}$/.test(budgetHandle) && budgetHandle !== '0x') {
    try {
      const d = await decryptAsUser(inst, signer!, tenderAddr, [budgetHandle]);
      const inside = d[budgetHandle] as boolean;
      budgetLine = inside ? ' Inside the sealed budget.' : ' Over the sealed budget.';
    } catch {
      /* ignore */
    }
  }

  out.innerHTML = `Winner <span class="big">#${idx}</span> <span class="mono">${shortAddr(winner)}</span><br/>Winning price: <span class="big">${price}</span>.${budgetLine}`;
  log(`Winner #${idx} ${shortAddr(winner)} — price ${price}`, 'ok');
}

async function revealMyBid() {
  if (!tender) throw new Error('No tender loaded.');
  const handle: string = await tender.bidOf(address);
  if (handle === '0x' || /^0x0{64}$/.test(handle)) {
    $('mybid-out').textContent = 'You have not bid on this tender.';
    return;
  }
  $('mybid-out').textContent = 'Decrypting your bid…';
  const inst = await ensureInstance();
  const d = await decryptAsUser(inst, signer!, tenderAddr, [handle]);
  $('mybid-out').textContent = `${(d[handle] as bigint).toString()} cUSDT`;
  log('Your bid decrypted for your wallet only.', 'ok');
}

async function grantAuditor() {
  if (!tender) throw new Error('No tender loaded.');
  const addr = ($('auditor-addr') as HTMLInputElement).value.trim();
  if (!ethers.isAddress(addr)) throw new Error('Enter a valid auditor address.');
  const t = await tender.grantAuditor(ethers.getAddress(addr));
  log('Granting the auditor access to every sealed bid…');
  await t.wait();
  log(`Auditor ${shortAddr(addr)} can now decrypt all bids. Nobody else can.`, 'ok');
}

async function revealAll() {
  if (!tender) throw new Error('No tender loaded.');
  const out = $('audit-out');
  out.textContent = 'Decrypting the sealed book…';
  const handles: string[] = [];
  const rows: string[] = [];
  for (let i = 0; i < meta.count; i++) {
    const bidder: string = await tender.bidderAt(i);
    const h: string = await tender.bidOf(bidder);
    handles.push(h);
    rows.push(bidder);
  }
  const inst = await ensureInstance();
  const d = await decryptAsUser(inst, signer!, tenderAddr, handles);
  out.innerHTML = `<ul>${rows
    .map((b, i) => `<li>#${i} ${shortAddr(b)} → ${(d[handles[i]] as bigint).toString()} cUSDT</li>`)
    .join('')}</ul>`;
  log('Audit view decrypted for the granted auditor.', 'ok');
}

/* --------------------------------------------------------------------- wiring */

function init() {
  const d = new Date(Date.now() + 10 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  ($('t-deadline') as HTMLInputElement).value =
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

  $('connect-btn').addEventListener('click', () =>
    busy($('connect-btn') as HTMLButtonElement, async () => {
      if (signer) return;
      await connectInjected();
    }),
  );

  $('pk-btn').addEventListener('click', () =>
    busy($('pk-btn') as HTMLButtonElement, async () => {
      const pk = ($('pk') as HTMLInputElement).value;
      if (!pk) throw new Error('Paste a private key.');
      await connectLocal(pk);
      ($('pk') as HTMLInputElement).value = '';
    }),
  );

  $('create-btn').addEventListener('click', () =>
    busy($('create-btn') as HTMLButtonElement, createTender),
  );
  $('bid-btn').addEventListener('click', () =>
    busy($('bid-btn') as HTMLButtonElement, submitBid),
  );
  $('finalize-btn').addEventListener('click', () =>
    busy($('finalize-btn') as HTMLButtonElement, finalize),
  );
  $('reveal-btn').addEventListener('click', () =>
    busy($('reveal-btn') as HTMLButtonElement, revealWinner),
  );
  $('mybid-btn').addEventListener('click', () =>
    busy($('mybid-btn') as HTMLButtonElement, revealMyBid),
  );
  $('audit-btn').addEventListener('click', () =>
    busy($('audit-btn') as HTMLButtonElement, grantAuditor),
  );
  $('copy-link').addEventListener('click', async () => {
    if (!tenderAddr) return;
    const link = new URL(location.href);
    link.searchParams.set('tender', tenderAddr);
    try {
      await navigator.clipboard.writeText(link.toString());
      ($('copy-link') as HTMLButtonElement).textContent = 'Copied';
      setTimeout(() => (($('copy-link') as HTMLButtonElement).textContent = 'Copy supplier link'), 1600);
    } catch {
      log(link.toString(), 'ok');
    }
  });

  $('audit-reveal-btn').addEventListener('click', () =>
    busy($('audit-reveal-btn') as HTMLButtonElement, revealAll),
  );

  const pre = new URLSearchParams(location.search).get('tender');
  if (pre) void loadTender(pre);

  // Keep the tender state fresh: the deadline passing is the only thing that
  // changes without a transaction, and suppliers need to see it.
  setInterval(() => {
    if (tender) void refresh().catch(() => {});
  }, 15_000);
}

init();
