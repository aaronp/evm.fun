// The wallet page's end: answers protocol requests on a Link with a Wallet.
import { PROTOCOL, WalletError, parseRequest, type Grant, type GrantResult, type Request, type Wallet } from '@mychain/signer'
import { randomId, type Link } from './links'

/** Answers requests until the returned function is called. The grant's origin is the event's, never the message's. */
export function serveWallet(wallet: Wallet, link: Link, o: { origins?: string[] } = {}): () => void {
  const grants = new Map<string, { grant: Grant; origin: string }>()
  const held = (id: string, origin: string) => {
    const g = grants.get(id)
    if (!g || g.origin !== origin) throw new WalletError('revoked')
    return g.grant
  }

  async function answer(r: Request, origin: string): Promise<unknown> {
    switch (r.op) {
      case 'keys': return wallet.keys()
      case 'grant': {
        const grant = await wallet.grant({ ...r.request, origin })
        const id = randomId()
        grants.set(id, { grant, origin })
        return { grant: id, key: grant.key, scope: grant.scope, mode: grant.mode } satisfies GrantResult
      }
      case 'sign': return held(r.grant, origin).signer().sign(r.payload, r.purpose)
      case 'revoke': {
        // forgotten first: a sign arriving while the wallet revokes is already refused
        const g = held(r.grant, origin)
        grants.delete(r.grant)
        await g.revoke()
        return null
      }
      case 'generate':
        if (!wallet.generator) throw new WalletError('unavailable', 'this wallet does not generate keys')
        return wallet.generator.generate({ algorithm: r.algorithm })
      case 'import':
        if (!wallet.store) throw new WalletError('unavailable', 'this wallet does not import keys')
        return wallet.store.import()
    }
  }

  const off = link.onMessage(async (m, origin) => {
    // an opaque origin (a sandboxed or data: page) is no one in particular: never answer it
    if (origin === 'null' || (o.origins && !o.origins.includes(origin))) return
    const r = parseRequest(m)
    if (!r) return
    try {
      link.post({ v: PROTOCOL, id: r.id, ok: true, result: await answer(r, origin) })
    } catch (e) {
      // a passphrase prompt the user closed (passphraseProvider's Error('cancelled')) is a refusal, not a failure
      const w = e instanceof WalletError ? e : e instanceof Error && e.message === 'cancelled' ? new WalletError('denied', 'cancelled') : undefined
      link.post({ v: PROTOCOL, id: r.id, ok: false, code: w ? w.code : 'unavailable', message: w ? w.message : 'the wallet failed' })
    }
  })
  link.post({ v: PROTOCOL, op: 'ready' })
  return off
}
