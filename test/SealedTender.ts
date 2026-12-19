import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';

void describe('SealedTender', async function () {
  const connection = await network.create();
  const { fhevm, viem } = connection;

  async function deployTender() {
    const [buyer, bob, carol, dave, auditor] = await viem.getWalletClients();
    const block = await (await viem.getPublicClient()).getBlock({ blockTag: 'latest' });
    const tender = await viem.deployContract('SealedTender', ['Roof replacement, 3 blocks', block.timestamp + 120n]);
    return { tender, buyer, bob, carol, dave, auditor };
  }

  async function sealBid(tender: any, bidder: any, value: bigint) {
    const enc = await fhevm.helpers.encryptUint64({
      value,
      contractAddress: tender.address,
      userAddress: bidder.account.address,
    });
    return tender.write.submitBid([enc.externalEuint64, enc.inputProof], { account: bidder.account });
  }

  void it('picks the lowest sealed bid and reveals only the winner price', async function () {
    const { tender, buyer, bob, carol, dave } = await deployTender();

    const budget = await fhevm.helpers.encryptUint64({
      value: 1000n,
      contractAddress: tender.address,
      userAddress: buyer.account.address,
    });
    await tender.write.sealBudget([budget.externalEuint64, budget.inputProof], { account: buyer.account });

    await sealBid(tender, bob, 500n);
    await sealBid(tender, carol, 300n);
    await sealBid(tender, dave, 700n);

    assert.equal(await tender.read.bidderCount(), 3n);
    assert.equal(await tender.read.isOpen(), true);

    const testClient = await viem.getTestClient();
    await testClient.increaseTime({ seconds: 200 });
    await testClient.mine({ blocks: 1 });

    await tender.write.finalize();

    const winning = await fhevm.helpers.decryptUint64({
      euint64: await tender.read.winningBid(),
      contractAddress: tender.address,
      userAddress: buyer.account.address,
    });
    assert.equal(winning, 300n);

    const carolBid = await fhevm.helpers.decryptUint64({
      euint64: await tender.read.bidOf([carol.account.address]),
      contractAddress: tender.address,
      userAddress: carol.account.address,
    });
    assert.equal(carolBid, 300n);

    const bobBid = await fhevm.helpers.decryptUint64({
      euint64: await tender.read.bidOf([bob.account.address]),
      contractAddress: tender.address,
      userAddress: bob.account.address,
    });
    assert.equal(bobBid, 500n);

    await assert.rejects(async () => {
      await fhevm.helpers.decryptUint64({
        euint64: await tender.read.bidOf([carol.account.address]),
        contractAddress: tender.address,
        userAddress: bob.account.address,
      });
    });
  });

  void it('answers whether the winner is inside the sealed budget', async function () {
    const { tender, buyer, bob } = await deployTender();

    const budget = await fhevm.helpers.encryptUint64({
      value: 400n,
      contractAddress: tender.address,
      userAddress: buyer.account.address,
    });
    await tender.write.sealBudget([budget.externalEuint64, budget.inputProof], { account: buyer.account });

    await sealBid(tender, bob, 300n);

    const testClient = await viem.getTestClient();
    await testClient.increaseTime({ seconds: 200 });
    await testClient.mine({ blocks: 1 });
    await tender.write.finalize();

    const inside = await fhevm.helpers.decryptBool({
      ebool: await tender.read.withinBudget(),
      contractAddress: tender.address,
      userAddress: buyer.account.address,
    });
    assert.equal(inside, true);
  });

  void it('lets the buyer grant an auditor access to every bid after the fact', async function () {
    const { tender, buyer, bob, carol, auditor } = await deployTender();

    await sealBid(tender, bob, 900n);
    await sealBid(tender, carol, 800n);

    const testClient = await viem.getTestClient();
    await testClient.increaseTime({ seconds: 200 });
    await testClient.mine({ blocks: 1 });
    await tender.write.finalize();

    await assert.rejects(async () => {
      await fhevm.helpers.decryptUint64({
        euint64: await tender.read.bidOf([bob.account.address]),
        contractAddress: tender.address,
        userAddress: auditor.account.address,
      });
    });

    await tender.write.grantAuditor([auditor.account.address], { account: buyer.account });

    const bobBid = await fhevm.helpers.decryptUint64({
      euint64: await tender.read.bidOf([bob.account.address]),
      contractAddress: tender.address,
      userAddress: auditor.account.address,
    });
    assert.equal(bobBid, 900n);
  });

  void it('refuses bids from the buyer, double bids, and early finalisation', async function () {
    const { tender, buyer, bob } = await deployTender();

    await assert.rejects(async () => sealBid(tender, buyer, 100n));

    await sealBid(tender, bob, 100n);
    await assert.rejects(async () => sealBid(tender, bob, 50n));

    await assert.rejects(async () => tender.write.finalize());
  });
});
