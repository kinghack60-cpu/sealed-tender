import { createInstance } from '@zama-fhe/relayer-sdk/node';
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
const t0 = Date.now();
const inst = await createInstance({ ...FHEVM, network: 'https://bsc-testnet.bnbchain.org' });
console.log('instance ready in', Date.now() - t0, 'ms');
const input = inst.createEncryptedInput('0xA1bd25bA7A7073d5c52cB7B0D5420B27286C1227', '0xA1bd25bA7A7073d5c52cB7B0D5420B27286C1227');
input.add64(1000n);
const out = await input.encrypt();
console.log('handles', out.handles.length, 'handle bytes', out.handles[0].length, 'proof bytes', out.inputProof.length);
console.log('handle', Buffer.from(out.handles[0]).toString('hex').slice(0, 24) + '…');
