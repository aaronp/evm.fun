import { randomBytes } from './crypto'
import type { KeyPersistence, Unlocked, UnlockOptions, UnlockProvider, UnlockRef } from './types'

const NO_PRF = "This browser's passkey can't protect keys (no PRF support)."
const base64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const AGAIN = 'Passkey created — choose Create key again to finish.'
// ponytail: every NotAllowedError (timeout, deleted credential, no gesture) reads as cancelled; a deleted passkey needs site data cleared (t-192)
const cancelled = (e: unknown) => {
  throw (e as DOMException | null)?.name === 'NotAllowedError' ? new Error('cancelled') : e
}

/** One passkey per browser (meta "passkey-id"), created on first use; the secret is its PRF of meta "passkey-prf-salt". */
export function passkeyProvider(o: {
  persistence: KeyPersistence
  credentials?: CredentialsContainer
  rp?: { id?: string; name: string }
}): UnlockProvider {
  const { persistence } = o
  const rp = o.rp ?? { name: 'Chain workspace' }
  let ref: UnlockRef = { mechanism: 'passkey-prf', credentialId: '' }
  let init: Promise<Uint8Array> | undefined
  // Set by the create() call: its PRF result (or null without one), taken by the first withUnlocked() after it.
  let fresh: Uint8Array | null | undefined
  const credentials = () => {
    const c = o.credentials ?? globalThis.navigator?.credentials
    if (!c) throw new Error(NO_PRF)
    return c
  }

  const prfFirst = (c: PublicKeyCredential) => {
    const first = (c.getClientExtensionResults() as { prf?: { results?: { first?: BufferSource } } }).prf?.results?.first
    // A view, not a copy: zeroing it wipes the browser's result too.
    return first && (ArrayBuffer.isView(first) ? new Uint8Array(first.buffer, first.byteOffset, first.byteLength) : new Uint8Array(first))
  }
  const salt = () => persistence.ensureMeta('passkey-prf-salt', () => randomBytes(32))

  // PRF read from create() where supported (Safari 18+, recent Chrome); otherwise a second sheet via get().
  const passkeyId = () => (init ??= (async () => {
    let id = await persistence.getMeta('passkey-id')
    if (!id) {
      const first = await salt()
      const cred = (await credentials().create({
        publicKey: {
          challenge: randomBytes(32),
          rp,
          user: { id: randomBytes(16), name: rp.name, displayName: rp.name },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
          authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
          extensions: { prf: { eval: { first } } } as AuthenticationExtensionsClientInputs,
        },
      }).catch(cancelled)) as PublicKeyCredential | null
      if (!cred) throw new Error('cancelled')
      // Don't keep a passkey that can't do PRF (some browsers leave `enabled` undefined: then get() decides).
      if ((cred.getClientExtensionResults() as { prf?: { enabled?: boolean } }).prf?.enabled === false) throw new Error(NO_PRF)
      const made = new Uint8Array(cred.rawId)
      id = await persistence.ensureMeta('passkey-id', () => made)
      fresh = id === made ? (prfFirst(cred) ?? null) : undefined
    }
    ref = { mechanism: 'passkey-prf', credentialId: base64url(id) }
    return id
  })().catch((e) => { init = undefined; throw e }))

  async function withUnlocked<A>(a: UnlockOptions | ((g: Unlocked) => Promise<A>), b?: (g: Unlocked) => Promise<A>): Promise<A> {
    const [opts, fn] = typeof a === 'function' ? [{} as UnlockOptions, a] : [a, b!]
    const id = await passkeyId()
    const justCreated = fresh !== undefined
    let secret = fresh ?? undefined
    fresh = undefined
    if (!secret) {
      const got = (await credentials().get({
        publicKey: {
          challenge: randomBytes(32),
          ...(rp.id ? { rpId: rp.id } : {}),
          allowCredentials: [{ type: 'public-key', id: id as Uint8Array<ArrayBuffer> }],
          userVerification: 'required',
          extensions: { prf: { eval: { first: await salt() } } } as AuthenticationExtensionsClientInputs,
        },
      }).catch((e) => {
        // Safari may refuse a second sheet with no new click: the passkey is kept, the next click finishes.
        if (justCreated && (e as DOMException | null)?.name === 'NotAllowedError') throw new Error(AGAIN)
        return cancelled(e)
      })) as PublicKeyCredential | null
      if (!got) throw new Error('cancelled')
      secret = prfFirst(got)
      if (!secret) throw new Error(NO_PRF)
    }
    try {
      return await fn({ ref, secret, salt: opts.salt })
    } finally {
      secret.fill(0)
    }
  }

  return { get ref() { return ref }, mechanism: 'passkey-prf', withUnlocked }
}
