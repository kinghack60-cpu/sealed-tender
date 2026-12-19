import { readFileSync } from 'node:fs';

/** deployer.txt holds "address 0x…" and "pk 0x…" lines; accept either shape. */
export function deployerKey() {
  const path = new URL('../deployer.txt', import.meta.url).pathname;
  const raw = readFileSync(path, 'utf8');
  const m = raw.match(/0x[0-9a-fA-F]{64}/);
  if (!m) throw new Error('no private key found in deployer.txt');
  return m[0];
}
