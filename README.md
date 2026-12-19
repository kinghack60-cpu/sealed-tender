# SealedTender

Sealed-bid procurement on BNB Chain. Suppliers submit encrypted prices, the contract
picks the lowest one by comparing ciphertexts, and losing prices are never revealed to
anyone, including the buyer.

Built for the BNB Chain Privacy Hackathon, Zama track (FHEVM).

## The problem

Procurement is broken by transparency. If a buyer asks three vendors for a price and the
quotes land on a public chain, every vendor can see what the others charged, the buyer can
see what everyone's floor is, and the next round of negotiations starts from full
information. Off-chain procurement keeps the numbers private but brings back the thing
blockchains exist to remove: you have to trust the buyer's spreadsheet.

SealedTender keeps both properties. Prices are sealed when they are submitted, the ranking
is computed on the sealed values, and the result is provable to whoever the buyer names as
auditor.

## How it works

1. **Buyer opens a tender.** Title and deadline go onchain. The buyer can also seal a
   maximum budget. The budget is encrypted in the buyer's browser and stored as a ciphertext
   handle; the contract uses it at the end to answer "was the winner inside budget?" without
   anyone learning the cap.
2. **Suppliers bid.** Each supplier encrypts their price client-side with the FHEVM relayer
   SDK and calls `submitBid(handle, proof)`. The contract receives a ciphertext and a zero
   knowledge proof that the ciphertext is well formed. It never sees a number.
3. **The contract ranks on ciphertext.** For each new bid the contract runs
   `FHE.lt(bid, lowest)` and then `FHE.select` twice: once to carry the running minimum
   forward, once to carry the index of whoever holds it. No branch leaks which bid was lower,
   and no decryption happens.
4. **Finalize.** After the deadline anyone can call `finalize()`. The winner index is marked
   publicly decryptable, so the result is verifiable by anyone. The winning price is granted
   to the buyer only. If a budget was sealed, `FHE.le(winningBid, budget)` produces an
   encrypted boolean that only the buyer can read.
5. **Audit after the fact.** The buyer can grant a named auditor read access to every bid,
   which is what makes the process checkable without making it public.

## What is private, what is public

| Value | Who can read it |
| --- | --- |
| Each supplier's bid | That supplier, and the auditor if the buyer grants one. Never the buyer, never rivals. |
| The winning price | The buyer, and the auditor if granted. |
| The winner's identity | Everyone, after finalize (publicly decryptable index). |
| The budget cap | The buyer only. Everyone learns one bit at the end: whether the winner was inside it. |
| Losing prices | Nobody, permanently. |

Losing bids stay sealed onchain forever. There is no admin key that opens them, including
the deployer's.

## Contracts

`contracts/SealedTender.sol` is a single contract per tender, so each tender's state and
access-control grants are isolated.

- `sealBudget(externalEuint64, bytes)` buyer only, once
- `submitBid(externalEuint64, bytes)` any address except the buyer, once each, before the deadline
- `finalize()` after the deadline, needs at least one bid
- `grantAuditor(address)` buyer only, after finalize
- views: `bidderCount`, `bidderAt`, `bidOf`, `hasBid`, `isOpen`, plus the public results

Errors are explicit: `TenderClosed`, `TenderStillOpen`, `AlreadyFinalized`, `NotBuyer`,
`BuyerCannotBid`, `AlreadyBid`, `NoBids`, `DeadlineInPast`.

## Tests

`test/SealedTender.ts` runs against the FHEVM mock that ships with the Hardhat plugin:

```
npm install
npx hardhat test
```

The suite proves the properties the demo relies on: the lowest of 500 / 300 / 700 is 300, the
buyer can decrypt the winning price, a supplier can decrypt their own bid, a rival's
decryption of another bid is refused by the ACL, the budget check comes back true, an
auditor is refused before the grant and allowed after it, and the buyer cannot bid on their
own tender or bid twice.

## Frontend

`frontend/` is a Vite + TypeScript app. It talks to BSC testnet (chain id 97) and uses
`@zama-fhe/relayer-sdk` for client-side encryption and for the two decryption paths
(user-scoped via the KMS with an EIP-712 signature, and public for the final index).

```
cd frontend
npm install
npm run dev
```

Connect an injected wallet on BSC testnet, or paste a testnet private key in the "use test
key" field for a local demo. The tender address is kept in the URL (`?tender=0x…`), so a
supplier link is just the tender link.

## Live app

The app is published straight from this repository: `npm run build` in `frontend/` writes the
static site to `docs/`, and GitHub Pages serves that folder from `main`. Relative asset paths
and a `.nojekyll` file are part of the build, so it works under a project subpath without any
hosting account.

## Demo video

`docs/demo.mp4` is a screen recording of the real app: a buyer opens a tender with a sealed
budget, three suppliers bid encrypted prices, the tender is finalized, the buyer reads the
winning price, and a granted auditor opens the whole book. Every action in it is a live
transaction on BSC testnet.

It is produced by `scripts/record-demo.mjs` (Playwright drives the app, one browser context
per participant) and `scripts/stitch.sh` (ffmpeg joins the segments).

## End-to-end check on testnet

`scripts/e2e-bsc.mjs` runs the whole flow against the live relayer and prints one PASS/FAIL
line per claim: deploy, seal a budget, three encrypted bids, finalize, public winner index,
buyer-only winning price, a refused rival decryption, the budget bit, and the auditor path.

```
PK=0x… node scripts/e2e-bsc.mjs
```

## Repository layout

```
contracts/SealedTender.sol   the tender contract
test/SealedTender.ts         Hardhat suite against the FHEVM mock
frontend/                    Vite + TypeScript app (builds into docs/)
docs/                        the published app and the demo video
scripts/e2e-bsc.mjs          live end-to-end proof on BSC testnet
scripts/record-demo.mjs      records the demo video
notes/                       drafts that are not part of the app
```

## Network

- BSC testnet, chain id 97
- FHEVM host contracts and the Zama testnet relayer (`https://relayer.testnet.zama.org`)
- Addresses are pinned in `frontend/src/config.ts`

## Limits and next steps

- Bids are `euint64`, so amounts are whole units up to 2^64-1. Decimal amounts would be
  handled by scaling at the edges.
- One tender per contract keeps the access-control story simple; a factory plus a registry
  would let one deployment host many tenders.
- Tie-breaking is "first bid wins", because `FHE.lt` is strict. A second encrypted comparison
  would give deterministic tie handling if a buyer wants it.
- Award and payment are out of scope for this build: the contract ends at a verifiable
  winner and price.
