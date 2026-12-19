// End-to-end proof on BNB Chain testnet: deploy a tender, seal a budget, submit
// three encrypted bids, finalize, and check exactly who can decrypt what.
//
//   PK=0x... node scripts/e2e-bsc.mjs
//
// Prints a PASS/FAIL line per claim. Requires a funded deployer key (tBNB).

import { readFileSync } from 'node:fs';
import { ethers } from 'ethers';
import { createInstance } from '@zama-fhe/relayer-sdk/node';

const RPC = 'https://bsc-testnet.bnbchain.org';
const FHEVM = {
  verifyingContractAddressDecryption: '0x5D8BD78e2ea6bbE41f26dFe9fdaEAa349e077478',
  verifyingContractAddressInputVerification: '0x483b9dE06E4E4C7D35CCf5837A1668487406D955',
  kmsContractAddress: '0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB',
  inputVerifierContractAddress: '0xDd378841F0125656b97818d9d371e1027Df4c424',
  aclContractAddress: '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36',
  gatewayChainId: 10901,
  relayerUrl: 'https://relayer.testnet.zama.org',
  chainId: 97,
};

const artifact = JSON.parse(
  readFileSync(new URL('../artifacts/contracts/SealedTender.sol/SealedTender.json', import.meta.url), 'utf8'),
);
const abi = artifact.abi;
const bytecode = artifact.bytecode;

const provider = new ethers.JsonRpcProvider(RPC, 97);
const pk = process.env.PK;
if (!pk) throw new Error('Set PK to a funded BSC testnet private key.');

const buyer = new ethers.Wallet(pk, provider);
const supplierA = ethers.Wallet.createRandom().connect(provider);
const supplierB = ethers.Wallet.createRandom().connect(provider);
const supplierC = ethers.Wallet.createRandom().connect(provider);
const auditor = ethers.Wallet.createRandom().connect(provider);

const pick = (map, handle) => {
  const key = Object.keys(map).find((k) => k.toLowerCase() === handle.toLowerCase());
  return key === undefined ? undefined : map[key];
};

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const instance = await createInstance({ ...FHEVM, network: RPC });
console.log('relayer ready');

async function encrypt(contract, user, value) {
  const input = instance.createEncryptedInput(contract, user);
  input.add64(BigInt(value));
  const { handles, inputProof } = await input.encrypt();
  return { handle: ethers.hexlify(handles[0]), proof: ethers.hexlify(inputProof) };
}

async function decryptAs(signer, contract, handles) {
  const user = await signer.getAddress();
  const kp = instance.generateKeypair();
  const start = Math.floor(Date.now() / 1000);
  const eip712 = instance.createEIP712(kp.publicKey, [contract], start, 1);
  const sig = await signer.signTypedData(
    eip712.domain,
    { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
    eip712.message,
  );
  return instance.userDecrypt(
    handles.map((h) => ({ handle: h, contractAddress: contract })),
    kp.privateKey,
    kp.publicKey,
    sig.replace(/^0x/, ''),
    [contract],
    user,
    start,
    1,
  );
}

// 0. fund the test participants
const fund = ethers.parseEther('0.004');
for (const w of [supplierA, supplierB, supplierC, auditor]) {
  await (await buyer.sendTransaction({ to: w.address, value: fund })).wait();
}
console.log('participants funded');

// 1. deploy
const deadline = BigInt(Math.floor(Date.now() / 1000) + 120);
const factory = new ethers.ContractFactory(abi, bytecode, buyer);
const tender = await factory.deploy('Demo tender: server refresh', deadline);
await tender.waitForDeployment();
const addr = await tender.getAddress();
console.log('tender deployed at', addr);
check('tender deployed', ethers.isAddress(addr), addr);

// 2. buyer seals a budget of 1000 (encrypted client-side)
const budget = await encrypt(addr, buyer.address, 1000);
await (await tender.sealBudget(budget.handle, budget.proof)).wait();
check('budget sealed as ciphertext', true, budget.handle.slice(0, 12) + '…');

// 3. three suppliers submit sealed bids: 500, 300, 700
const bids = [
  [supplierA, 500],
  [supplierB, 300],
  [supplierC, 700],
];
for (const [w, value] of bids) {
  const enc = await encrypt(addr, w.address, value);
  const t = await tender.connect(w).submitBid(enc.handle, enc.proof);
  await t.wait();
  console.log(`bid ${value} submitted by ${w.address.slice(0, 8)}… (handle ${enc.handle.slice(0, 12)}…)`);
}
check('three bids accepted', (await tender.bidderCount()) === 3n);

// 4. the chain stores only handles
const stored = await tender.bidOf(supplierB.address);
check('onchain bid is a ciphertext handle, not a number', /^0x[0-9a-f]{64}$/i.test(stored), stored.slice(0, 12) + '…');

// 5. a supplier can read their own bid
const own = await decryptAs(supplierA, addr, [await tender.bidOf(supplierA.address)]);
check('supplier decrypts own bid', pick(own, await tender.bidOf(supplierA.address)) === 500n);

// 6. a rival cannot read someone else's bid
let rivalBlocked = false;
try {
  await decryptAs(supplierA, addr, [await tender.bidOf(supplierC.address)]);
} catch (e) {
  rivalBlocked = true;
  console.log('   rival refusal:', String(e.message).slice(0, 120));
}
check('rival is refused access to another bid', rivalBlocked);

// 7. finalize after the deadline
console.log('waiting for the deadline…');
await new Promise((r) => setTimeout(r, 125_000));
await (await tender.finalize()).wait();
check('tender finalized', await tender.finalized());

// 8. the winner index is public, the price is not
const idxHandle = await tender.winnerIndex();
const pub = await instance.publicDecrypt([idxHandle]);
const idx = Number(pick(pub.clearValues, idxHandle));
check('winner index is publicly decryptable', idx === 1, `winner #${idx} = ${await tender.bidderAt(idx)}`);

const priceHandle = await tender.winningBid();
const buyerView = await decryptAs(buyer, addr, [priceHandle]);
check('buyer decrypts the winning price', pick(buyerView, priceHandle) === 300n, String(pick(buyerView, priceHandle)));

let supplierSeesPrice = true;
try {
  const v = await decryptAs(supplierA, addr, [priceHandle]);
  supplierSeesPrice = pick(v, priceHandle) !== undefined;
} catch {
  supplierSeesPrice = false;
}
check('losing supplier cannot read the winning price', !supplierSeesPrice);

// 9. budget check
const budgetHandle = await tender.withinBudget();
const budgetView = await decryptAs(buyer, addr, [budgetHandle]);
check('buyer learns the winner was inside budget', pick(budgetView, budgetHandle) === true);

// 10. auditor path
let auditorBlockedBefore = false;
try {
  await decryptAs(auditor, addr, [await tender.bidOf(supplierA.address)]);
} catch {
  auditorBlockedBefore = true;
}
check('auditor refused before the grant', auditorBlockedBefore);

await (await tender.grantAuditor(auditor.address)).wait();
const all = [];
for (const w of [supplierA, supplierB, supplierC]) all.push(await tender.bidOf(w.address));
const audited = await decryptAs(auditor, addr, all);
const values = all.map((h) => pick(audited, h)).sort((a, b) => Number(a - b));
check('granted auditor reads every bid', values.join(',') === '300,500,700', values.join(','));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
console.log('tender address:', addr);
if (failed.length) {
  console.log('failed:', failed.map((f) => f.name).join('; '));
  process.exit(1);
}
