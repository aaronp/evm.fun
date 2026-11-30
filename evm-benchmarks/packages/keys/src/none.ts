import { randomBytes } from './crypto'
import type { KeyPersistence, Unlocked, UnlockOptions, UnlockProvider } from './types'

/** No protection: the secret is 32 random bytes in meta "none-secret". Never prompts. */
export function noneProvider(o: { persistence: KeyPersistence }): UnlockProvider {
  async function withUnlocked<A>(a: UnlockOptions | ((g: Unlocked) => Promise<A>), b?: (g: Unlocked) => Promise<A>): Promise<A> {
    const [opts, fn] = typeof a === 'function' ? [{} as UnlockOptions, a] : [a, b!]
    const secret = (await o.persistence.ensureMeta('none-secret', () => randomBytes(32))).slice()
    try {
      return await fn({ ref: { mechanism: 'none' }, secret, salt: opts.salt })
    } finally {
      secret.fill(0)
    }
  }
  return { ref: { mechanism: 'none' }, mechanism: 'none', withUnlocked }
}
