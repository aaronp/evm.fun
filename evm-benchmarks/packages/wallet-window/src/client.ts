// A Wallet whose answers come from another origin's window over a Link.
import { PROTOCOL, WalletError, parseReply, type Grant, type GrantResult, type KeyInfo, type Request, type Wallet } from '@mychain/signer'
import { randomId, type Link } from './links'

type Body = Request extends infer R ? R extends unknown ? Omit<R, 'v' | 'id'> : never : never

/** Opens the link on first use, reuses it while open, reopens it once closed. No deadline: consent may take minutes. */
export function windowWallet(open: () => Promise<Link>): Wallet {
  let link: Promise<Link> | undefined
  let opened: Link | undefined
  const current = () => {
    if (!link || opened?.closed()) {
      opened = undefined
      link = open().then(l => (opened = l), e => { link = undefined; throw e })
    }
    return link
  }

  async function call<T>(body: Body): Promise<T> {
    const l = await current()
    const id = randomId()
    return new Promise<T>((resolve, reject) => {
      const done = (f: () => void) => { off(); clearInterval(t); f() }
      const off = l.onMessage(m => {
        const r = parseReply(m)
        if (!r || !('id' in r) || r.id !== id) return
        done(() => r.ok ? resolve(r.result as T) : reject(new WalletError(r.code, r.message)))
      })
      const t = setInterval(() => { if (l.closed()) done(() => reject(new WalletError('unavailable', 'the wallet window closed'))) }, 250)
      l.post({ v: PROTOCOL, id, ...body })
    })
  }

  return {
    keys: () => call<KeyInfo[]>({ op: 'keys' }),
    async grant(r) {
      const { origin: _o, ...request } = r // the serving end sets origin from the browser event
      const g = await call<GrantResult>({ op: 'grant', request })
      const grant: Grant = {
        key: g.key, scope: g.scope, mode: g.mode,
        signer: () => ({ key: g.key, sign: (payload, purpose) => call<`0x${string}`>({ op: 'sign', grant: g.grant, payload, purpose }) }),
        revoke: () => call<unknown>({ op: 'revoke', grant: g.grant }).then(() => {}),
      }
      return grant
    },
  }
}
