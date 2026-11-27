import { getAddress, type Address } from 'viem'

/** Who may submit to / read a chain. Tx senders inside a block are not the ACL's concern; contracts decide those. */
export interface ACL {
  /** `write` = admin + writers; `deploy` = admin + deployers (= `write` on a chain whose ChainAccess predates the role); `read` = write + readers (members only: `readOpen` is reported, not expanded). */
  /** `admins` = ChainAccess.admins() (a KeyGroup admin's keys), or `[admin]` on a ChainAccess that predates it. */
  list(): Promise<{ write: Address[]; read: Address[]; deploy: Address[]; deployRole: boolean; readOpen: boolean; admins: Address[] }>
  /** ChainAccess.isAdmin; on a ChainAccess that predates it, `admin() == a`. */
  isAdmin(a: Address): Promise<boolean>
  canWrite(a: Address): Promise<boolean>
  /** May submit contract creations. */
  canDeploy(a: Address): Promise<boolean>
  canRead(a: Address): Promise<boolean>
  /** The chain's Session contract; null when sessions are off (zero, or a ChainAccess that predates them). */
  sessions(): Promise<Address | null>
  /** ChainAccess.canCall at the worker's clock `at`; null when sessions are off (then use canWrite/canRead). A Session that reverts is a no. */
  canCall(a: Address, target: Address, write: boolean, at: number): Promise<boolean | null>
}

const uniq = (xs: string[]) => [...new Set(xs.map((x) => getAddress(x)))]

/** An old ChainAccess has no canDeploy/deployers: no fallback function, so the call reverts with no data (or decodes none). Anything else is a real failure. */
export const absent = (e: unknown) => /^execution reverted$|returned no data/.test(e instanceof Error ? e.message : String(e))
/** An eth_call revert (webevm's RpcError code 3), as opposed to a node fault. */
const reverted = (e: unknown) => (e as { code?: unknown } | null)?.code === 3

/** ACL over the chain's `ChainAccess` contract; `call` runs a view function on it. */
export function chainAcl(call: (fn: string, args?: unknown[]) => Promise<unknown>): ACL {
  return {
    async list() {
      const [admin, readOpen, writers, readers] = await Promise.all([call('admin'), call('readOpen'), call('writers'), call('readers')]) as [Address, boolean, Address[], Address[]]
      const write = uniq([admin, ...writers])
      let deployRole = true // false on an old ChainAccess: no deployers, writers deploy
      const deploy = await call('deployers').then((d) => uniq([admin, ...(d as Address[])]), (e) => { if (absent(e)) { deployRole = false; return write } throw e })
      const admins = await call('admins').then((d) => uniq(d as Address[]), (e) => { if (absent(e)) return [getAddress(admin)]; throw e })
      return { write, read: uniq([...write, ...readers]), deploy, deployRole, readOpen, admins }
    },
    isAdmin: (a) => (call('isAdmin', [a]) as Promise<boolean>).catch(async (e) => {
      if (absent(e)) return (await call('admin') as string).toLowerCase() === a.toLowerCase()
      throw e
    }),
    canWrite: (a) => call('canWrite', [a]) as Promise<boolean>,
    // an old ChainAccess has no canDeploy: its writers deploy
    canDeploy: (a) => (call('canDeploy', [a]) as Promise<boolean>).catch((e) => { if (absent(e)) return call('canWrite', [a]) as Promise<boolean>; throw e }),
    canRead: (a) => call('canRead', [a]) as Promise<boolean>,
    sessions: () => (call('sessions') as Promise<Address>).then((s) => (BigInt(s) === 0n ? null : s), (e) => { if (absent(e)) return null; throw e }),
    async canCall(a, target, write, at) {
      if (!(await this.sessions())) return null
      // a Session may hold a grant for address(0): never ask it about one (a creation, or a call to 0x0)
      if (BigInt(target) === 0n) return (write ? this.canWrite(a) : this.canRead(a))
      // a Session that reverts (not a contract, a broken one) grants nothing; a node fault still throws
      return (call('canCall', [a, target, write, BigInt(at)]) as Promise<boolean>).catch((e) => { if (reverted(e)) return false; throw e })
    },
  }
}
