// A trivial in-memory wallet: one random key, answering grants as told, generating and importing random keys. For the conformance suite's own test and others' tests.
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'
import type { Harness } from './conformance'
import { inScope } from './scope'
import { signPayload } from './session'
import { WalletError, type Grant, type KeyInfo } from './types'

export function memoryWallet(o: { mode?: Grant['mode'] } = {}): Harness {
  const held: { account: PrivateKeyAccount; key: KeyInfo }[] = []
  const add = (label: string) => {
    const account = privateKeyToAccount(generatePrivateKey())
    const key: KeyInfo = { address: account.address, label }
    held.push({ account, key })
    return key
  }
  const first = add('memory')
  let next: 'approve' | 'deny' = 'approve'
  let importUi: 'ok' | 'cancel' = 'ok'
  return {
    held: first.address,
    answer: a => { next = a },
    importUi: a => { importUi = a },
    wallet: {
      keys: async () => held.map(h => h.key),
      generator: {
        algorithms: ['secp256k1'],
        async generate({ algorithm }) {
          if (!this.algorithms.includes(algorithm)) throw new WalletError('unavailable')
          return add('memory')
        },
      },
      store: {
        // The secret "typed on the import screen" is a fresh random key.
        async import() {
          if (importUi === 'cancel') throw new WalletError('denied')
          return add('memory')
        },
      },
      async grant(r) {
        const h = held.find(h => r.keys.some(k => k.toLowerCase() === h.key.address.toLowerCase()))
        if (!h) throw new WalletError('not-found')
        if (next === 'deny') throw new WalletError('denied')
        const { purpose: _p, keys: _k, origin: _o, ...scope } = r
        const { account, key } = h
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
              return signPayload(account, p)
            },
          }),
        }
      },
    },
  }
}
