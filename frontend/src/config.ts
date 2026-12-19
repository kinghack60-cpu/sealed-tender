// Network + FHEVM configuration for BNB Smart Chain Testnet (chain id 97).
// Contract addresses come from Zama's published testnet address list and the
// official SDK chain preset for BSC testnet.

export const CHAIN = {
  id: 97,
  name: 'BNB Smart Chain Testnet',
  rpcUrl: 'https://bsc-testnet.bnbchain.org',
  explorer: 'https://testnet.bscscan.com',
  currency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
} as const;

export const FHEVM = {
  verifyingContractAddressDecryption: '0x5D8BD78e2ea6bbE41f26dFe9fdaEAa349e077478',
  verifyingContractAddressInputVerification: '0x483b9dE06E4E4C7D35CCf5837A1668487406D955',
  kmsContractAddress: '0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB',
  inputVerifierContractAddress: '0xDd378841F0125656b97818d9d371e1027Df4c424',
  aclContractAddress: '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36',
  gatewayChainId: 10901,
  relayerUrl: 'https://relayer.testnet.zama.org',
  chainId: CHAIN.id,
} as const;

// Key used for the local draft of the tender address in this browser.
export const STORAGE_KEY = 'sealedtender.tender';

export const EXPLORER_TX = (hash: string) => `${CHAIN.explorer}/tx/${hash}`;
export const EXPLORER_ADDR = (addr: string) => `${CHAIN.explorer}/address/${addr}`;

export function shortAddr(a?: string | null): string {
  if (!a) return '';
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function shortHandle(h?: string | null): string {
  if (!h || h === '0x' || /^0x0{64}$/.test(h)) return 'empty';
  return `${h.slice(0, 10)}…${h.slice(-6)}`;
}
