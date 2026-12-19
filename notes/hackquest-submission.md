# HackQuest submission answers (for Mohammed to paste; he submits)

Track: Zama — Confidential Onchain Finance
Deadline: January 15, 2027, 23:59 UTC

## Project name

SealedTender

## One-liner (112 characters)

Sealed-bid procurement on BNB Chain. Bids are encrypted, ranked on ciphertext, and losing
prices stay sealed.

## Description

SealedTender is sealed-bid procurement on BNB Smart Chain. A buyer opens a tender with a
deadline and can seal a budget cap. Suppliers submit prices that are encrypted in their own
browser. The contract finds the lowest bid by comparing ciphertexts, so no losing price is
ever revealed: not to rivals, not to the buyer, not to node operators.

Why it matters: onchain procurement today leaks every quote. If three vendors bid publicly,
each one sees the others' prices and the buyer sees everyone's floor, which turns the next
negotiation into an open book. Keeping it offchain brings back the trust problem. SealedTender
keeps the numbers private and the process verifiable.

How it works:
1. The buyer deploys a tender and seals a budget. The budget is encrypted client-side; the
   chain stores a ciphertext handle.
2. Each supplier encrypts their price in the browser with the Zama relayer SDK and submits
   the handle with a zero-knowledge proof of well-formedness.
3. For every bid the contract runs FHE.lt against the running minimum and FHE.select twice,
   once for the value and once for the index of whoever holds it. No branch leaks which bid
   was lower.
4. After the deadline anyone can finalize. The winner index becomes publicly decryptable, the
   winning price is granted to the buyer only, and FHE.le answers "was the winner inside the
   sealed budget?" as an encrypted boolean only the buyer can read.
5. The buyer can grant a named auditor access to every bid after the fact, which is what makes
   the process checkable without making it public.

What stays encrypted, and who can decrypt it:
- Each bid: the supplier who submitted it, plus the auditor if the buyer grants one. Never the
  buyer, never rivals.
- The winning price: the buyer, plus a granted auditor.
- The budget cap: the buyer only. Everyone learns one bit at the end, whether the winner was
  inside it.
- The winner's identity: public after finalize, by design.
- Losing prices: nobody, permanently. There is no admin key that opens them, including the
  deployer's.

What is built and tested:
- contracts/SealedTender.sol, deployed on BNB Smart Chain testnet (chain id 97).
- A Hardhat suite against the FHEVM mock, and a 13-check end-to-end run on live testnet that
  prints PASS/FAIL per claim: deploy, sealed budget, three encrypted bids, the chain storing a
  handle instead of a number, a supplier reading their own bid, a rival refused by the KMS, a
  public winner index, a buyer-only winning price, a losing supplier unable to read it, the
  budget bit, and an auditor refused before the grant and allowed after.
- A Vite and TypeScript frontend with the full buyer, supplier and auditor flows, and a demo
  video recorded from it with real transactions.

What is not there yet:
- No audit. The contract is testnet-only and unreviewed.
- Amounts are whole units in euint64; decimal money would need scaling at the edges.
- One tender per contract, no factory or registry yet.
- Tie-breaking is "first bid wins" because the comparison is strict.
- Award and payment are out of scope for this build: the contract ends at a verifiable winner
  and price.
- The buyer chooses who audits. That is a real trust decision, stated plainly rather than
  hidden.

## Tech stack

Solidity 0.8.27, Zama FHEVM (@fhevm/solidity), Hardhat 3, TypeScript, Vite,
@zama-fhe/relayer-sdk, BNB Smart Chain testnet (chain id 97).

## Links

- Codebase: https://github.com/kinghack60-cpu/sealed-tender
- App: https://kinghack60-cpu.github.io/sealed-tender/
- Video: https://kinghack60-cpu.github.io/sealed-tender/demo.mp4
- X post: <link to his post once it is up>
- Deployed tender used in the demo:
  https://testnet.bscscan.com/address/0xB2463CFAf5C592906F8F29BE64527898c75f5275

## Team

Mohammed Alsayed, solo.
