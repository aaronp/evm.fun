import { expect, test } from 'bun:test'
import { recoverMessageAddress } from 'viem'
import { BrowserKeyVault, MemoryKeyPersistence, passkeyProvider } from '../src'

const hmac = async (key: Uint8Array, data: Uint8Array) => {
  const k = await crypto.subtle.importKey('raw', key as Uint8Array<ArrayBuffer>, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.sign('HMAC', k, data as Uint8Array<ArrayBuffer>)
}

/** A fake authenticator: PRF(salt) = HMAC(rawId, salt). */
function fake(o: { prf?: boolean; createPrf?: boolean; cancel?: 'create' | 'get' } = {}) {
  const created: any[] = []
  const got: any[] = []
  const credentials = {
    async create(opts: any) {
      created.push(opts)
      if (o.cancel === 'create') throw new DOMException('The operation was cancelled.', 'NotAllowedError')
      const prf = o.createPrf === undefined ? {} : { prf: { enabled: o.createPrf } }
      return { rawId: crypto.getRandomValues(new Uint8Array(16)).buffer, getClientExtensionResults: () => prf }
    },
    async get(opts: any) {
      got.push(opts)
      if (o.cancel === 'get') throw new DOMException('The operation was cancelled.', 'NotAllowedError')
      const pk = opts.publicKey
      const first = await hmac(new Uint8Array(pk.allowCredentials[0].id), new Uint8Array(pk.extensions.prf.eval.first))
      return { getClientExtensionResults: () => (o.prf === false ? {} : { prf: { results: { first } } }) }
    },
  } as unknown as CredentialsContainer
  return { credentials, created, got }
}

function setup(o?: Parameters<typeof fake>[0]) {
  const persistence = new MemoryKeyPersistence()
  const f = fake(o)
  const provider = passkeyProvider({ persistence, credentials: f.credentials, rp: { name: 'Test' } })
  return { ...f, persistence, store: new BrowserKeyVault({ persistence, provider }) }
}

const sign = (store: BrowserKeyVault, a: `0x${string}`) =>
  store.resolve(a, 'test').then((s) => s.withSigner((signer) => signer.signMessage({ message: 'hi' })))

test('passkey: generate → sign → lock → sign; one passkey for several keys', async () => {
  const { store, persistence, created, got } = setup()
  const a = await store.generate()
  const b = await store.generate()
  expect(created.length).toBe(1)
  expect(created[0].publicKey.extensions).toEqual({ prf: {} })
  expect(created[0].publicKey.authenticatorSelection).toEqual({ residentKey: 'preferred', userVerification: 'required' })
  expect(created[0].publicKey.pubKeyCredParams.map((p: any) => p.alg)).toEqual([-7, -257])
  store.lock()
  expect(await recoverMessageAddress({ message: 'hi', signature: await sign(store, a) })).toBe(a)
  expect(await recoverMessageAddress({ message: 'hi', signature: await sign(store, b) })).toBe(b)
  const id = await persistence.getMeta('passkey-id')
  const salt = await persistence.getMeta('passkey-prf-salt')
  expect(salt!.length).toBe(32)
  const last = got.at(-1).publicKey
  expect(new Uint8Array(last.allowCredentials[0].id)).toEqual(id!)
  expect(new Uint8Array(last.extensions.prf.eval.first)).toEqual(salt!)
  const [e] = await persistence.list()
  expect(e!.ref).toEqual({ mechanism: 'passkey-prf', credentialId: Buffer.from(id!).toString('base64url') })
  expect(await store.mechanismOf(a)).toBe('passkey-prf')
})

for (const cancel of ['create', 'get'] as const) {
  test(`passkey: cancelled ${cancel} sheet → "cancelled"`, async () => {
    const { store, persistence } = setup({ cancel })
    const err = await store.generate().catch((e) => e)
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe('cancelled')
    expect(await persistence.list()).toEqual([])
  })
}

test('passkey: created without PRF → readable error, passkey not kept', async () => {
  const { store, persistence, got } = setup({ createPrf: false })
  await expect(store.generate()).rejects.toThrow("This browser's passkey can't protect keys (no PRF support).")
  expect(await persistence.getMeta('passkey-id')).toBeUndefined()
  expect(got).toEqual([])
})

test('passkey: no PRF result → readable error', async () => {
  const { store } = setup({ prf: false })
  await expect(store.generate()).rejects.toThrow("This browser's passkey can't protect keys (no PRF support).")
})
