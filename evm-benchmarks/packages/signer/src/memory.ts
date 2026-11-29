// A trivial in-memory wallet: one random key, answering grants as told. For the conformance suite's own test and others' tests.
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import type { Harness } from './conformance'
import { inScope } from './scope'
import { WalletError, type Grant, type KeyInfo } from './types'

export function memoryWallet(o: { mode?: Grant['mode'] } = {}): Harness {
  const account = privateKeyToAccount(generatePrivateKey())
  const key: KeyInfo = { address: account.address, label: 'memory' }
  let next: 'approve' | 'deny' = 'approve'
  return {
    held: key.address,
    answer: a => { next = a },
    wallet: {
      keys: async () => [key],
      async grant(r) {
        if (!r.keys.some(k => k.toLowerCase() === key.address.toLowerCase())) throw new WalletError('not-found')
        if (next === 'deny') throw new WalletError('denied')
        const { purpose: _p, keys: _k, origin: _o, ...scope } = r
        const mode = o.mode ?? 'wallet'
        let revoked = false
        return {
          key, scope, mode,
          revoke: async () => { revoked = true },
          signer: () => ({
            key,
            async sign(p) {
              if (revoked) throw new WalletError('revoked')
              if (!inScope(scope, mode, p)) throw new WalletError('out-of-scope')
              return account.signTypedData(p.typedData as never)
            },
          }),
        }
      },
    },
  }
}
