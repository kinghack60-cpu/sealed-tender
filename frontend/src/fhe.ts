// Thin wrapper over the Zama relayer SDK: client-side encryption of bid values
// and the two decryption paths the tender needs (user-scoped and public).
import { createInstance, initSDK } from '@zama-fhe/relayer-sdk/web';
import type { FhevmInstance } from '@zama-fhe/relayer-sdk/web';
import { ethers, type Signer } from 'ethers';
import { FHEVM } from './config';

let instancePromise: Promise<FhevmInstance> | null = null;

export function getInstance(network: unknown): Promise<FhevmInstance> {
  if (!instancePromise) {
    instancePromise = (async () => {
      // Loads the TFHE and KMS wasm modules; without it the SDK cannot fetch keys.
      await initSDK();
      return createInstance({
        ...FHEVM,
        // `network` accepts an EIP-1193 provider (injected wallet) or an RPC URL.
        network: network as never,
      });
    })();
  }
  return instancePromise;
}

export type Encrypted = { handle: string; inputProof: string };

/** Encrypt a uint64 for `contract` on behalf of `user`, entirely in the browser. */
export async function encryptU64(
  instance: FhevmInstance,
  contract: string,
  user: string,
  value: bigint,
): Promise<Encrypted> {
  const input = instance.createEncryptedInput(contract, user);
  input.add64(value);
  const out = await input.encrypt();
  return {
    handle: toHex(out.handles[0]),
    inputProof: toHex(out.inputProof),
  };
}

/** Decrypt handles the caller is allowed to read (ACL-checked by the KMS). */
export async function decryptAsUser(
  instance: FhevmInstance,
  signer: Signer,
  contract: string,
  handles: string[],
): Promise<Record<string, bigint | boolean | string>> {
  const user = await signer.getAddress();
  const keypair = instance.generateKeypair();
  const startTime = Math.floor(Date.now() / 1000);
  const durationDays = 1;
  const eip712 = instance.createEIP712(keypair.publicKey, [contract], startTime, durationDays);

  const types = {
    UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification,
  } as unknown as Record<string, ethers.TypedDataField[]>;
  const signature = await signer.signTypedData(eip712.domain, types, eip712.message);

  const pairs = handles.map((handle) => ({ handle, contractAddress: contract }));
  const res = await instance.userDecrypt(
    pairs,
    keypair.privateKey,
    keypair.publicKey,
    signature.replace(/^0x/, ''),
    [contract],
    user,
    startTime,
    durationDays,
  );
  return res as Record<string, bigint | boolean | string>;
}

/** Decrypt handles the contract has marked publicly decryptable. */
export async function decryptPublic(
  instance: FhevmInstance,
  handles: string[],
): Promise<Record<string, bigint | boolean | string>> {
  const res = await instance.publicDecrypt(handles);
  return res.clearValues as Record<string, bigint | boolean | string>;
}

function toHex(bytes: Uint8Array): string {
  let s = '0x';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}
