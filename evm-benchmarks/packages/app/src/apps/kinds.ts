// The app's one list of contract kinds: what can be installed on a chain as an app, and how an installed one looks.
import type { ReactNode } from 'react'
import { hexToBytes, toHex, type Abi, type Address } from 'viem'
import { Aliases, HttpApi, KeyEntries, KeyGroup, MintableToken, Onboarding, Policy, Profile, Session, type Contract } from '@evmb/contracts'
import { defaultMapping, formatRecipe, mappingText, parseMapping, parseRecipe, sha256Hex, type ChainRecord, type ContractView, type Workspace } from '@evmb/workspace'
import { AliasesView } from '../aliases/AliasesView'
import { plural } from '../chains/view'
import { typeOf, type ContractType } from '../contracts/view'
import { KeyEntriesView } from '../keyentries/KeyEntriesCard'
import { KeyGroupView } from '../keygroups/KeyGroupView'
import type { MarketEntry } from '../studio/market'
import type { Resolved } from '../studio/resolve'

/** The prototype's Onboarding template description. */
export const ONBOARDING_DESC = 'Issues access codes that let someone deploy a chain of their own. Set how long each code lasts and how many deployments it allows.'

/** The marketplace: its index url and entries (`error`: why the index didn't load). */
export type Market = { url: string; entries: MarketEntry[]; error?: string }
/** An Install form field: its constructor argument name, label and default; `pick`: a required choice of the installed contracts it allows
 * (value: the address); `required`: not blank; `rows`: a multi-line field; `hint`: its placeholder. */
export type Param = { name: string; label: string; value: string; pick?: (c: ContractView) => boolean; required?: boolean; rows?: number; hint?: string }
/** What a kind's `params` defaults read: the chain, its installed contracts, and me. */
export type KindCtx = { chain: ChainRecord; installed: ContractView[]; me?: Address }
/** The Install form's answers: the alias name and each param's value by name; `target`: the contract a `pick` chose, and `abi` resolves its ABI. */
export type InstallInput = { name: string; values: Record<string, string>; target?: ContractView; abi?(): Promise<Resolved> }
/** An app's own view: `open` another app by alias (`sel`: the row to select there); `refresh` re-reads the chain's installed list (after the view installs something). */
export type AppViewProps = { ws: Workspace; chain: ChainRecord; c: ContractView; /** the chain's contracts (labels) */ installed?: ContractView[]; open(alias: string, sel?: string): void; refresh(): void; /** re-read the chain's access (after this device's own key left `me`) */ rereadAccess?(): Promise<void>
  /** the selected row's address (lowercase; the URL's `sel`; in Aliases, its alias), opened and closed with `onSel` (`replace`: drop it without a history entry) */
  sel?: string; onSel?(sel?: string, replace?: boolean): void
  /** I'm the chain admin (undefined: not read yet); else `denied`, why not; `meta`: the chain's Aliases keeps metadata; `market` resolves market kinds */
  admin?: boolean; denied?: string; meta?: boolean; market?: Market }

/** `routes`, or when blank the default mapping of the target's ABI (`abi` resolves it). */
export async function routesOr(routes: string, abi: () => Promise<Resolved>): Promise<string> {
  if (routes.trim()) return routes
  const r = await abi()
  if (!('abi' in r)) throw new Error('This contract’s functions can’t be read in this browser, so write its routes.')
  return mappingText(defaultMapping(r.abi))
}

export type Kind = {
  id: string; name: string; type: ContractType; desc: string; source: 'builtin' | 'market'
  contract?: Contract; entry?: MarketEntry
  /** built-ins: the Solidity file in packages/contracts/src (what Open in Studio flattens) */
  file?: string
  /** singles only: the fixed Aliases name */
  alias?: string
  single?: boolean
  /** multi kinds: the collection's card name and its count's noun, one and many (default `<name>s`, `contract`/`contracts`) */
  plural?: string; noun?: [string, string]
  /** the Deploy catalogue's roles and note */
  roles?: string[]; note?: string
  params?(ctx: KindCtx): Param[]
  install?(ws: Workspace, chain: ChainRecord, input: InstallInput): Promise<void>
  /** the short line under an installed app's label */
  summary?(ws: Workspace, chain: ChainRecord, c: ContractView): Promise<string>
  View?: (p: AppViewProps) => ReactNode
}

const salt = () => toHex(crypto.getRandomValues(new Uint8Array(32)))
const named = (cs: ContractView[], name: string) => cs.find((c) => c.name === name)?.address ?? ''
/** a plain deploy of built-in `k` as `id`, its constructor args in `order` from the form */
const deploy = (k: Contract, id: string, order: string[]) => async (ws: Workspace, chain: ChainRecord, i: InstallInput) => {
  const recipe = formatRecipe({ kind: 'builtin', id, sha256: await sha256Hex(hexToBytes(k.bytecode)) })
  await ws.install(chain.id, { name: i.name, abi: k.abi as Abi, bytecode: k.bytecode, args: order.map((n) => i.values[n] ?? ''), recipe })
}
const count = (k: Contract, fn: string, one: string, many: string) => async (ws: Workspace, chain: ChainRecord, c: ContractView) =>
  plural(((await ws.read(chain.id, c.address, k.abi as Abi, fn, [])) as unknown[]).length, one, many)

const BUILTINS: Kind[] = [
  // every chain's bootstrap lists it (plan 51); no install: never offered
  { id: 'aliases', file: 'Aliases.sol', name: 'Aliases', type: 'Registry', source: 'builtin', contract: Aliases, single: true, alias: 'aliases',
    desc: 'The chain’s installed contracts: their names, labels, icons and order.', View: AliasesView },
  { id: 'key-group', file: 'KeyGroup.sol', name: 'Key group', type: 'Identity', source: 'builtin', contract: KeyGroup, plural: 'Key groups', noun: ['group', 'groups'],
    desc: 'A named set of keys that can act together, for example the people who may change a contract.',
    params: (x) => [{ name: 'first', label: 'First key', value: x.me ?? '' }, { name: 'keyName', label: 'Its name', value: '' }, { name: 'wallet', label: 'Its wallet', value: '' }],
    install: async (ws, chain, i) => { await ws.createKeyGroup(chain.id, i.name, { raw: i.values.first ?? '', name: i.values.keyName ?? '', wallet: i.values.wallet ?? '' }) },
    summary: count(KeyGroup, 'members', 'member', 'members'), View: KeyGroupView },
  { id: 'policy', file: 'Policy.sol', name: 'Policy', type: 'Access', source: 'builtin', contract: Policy, single: true, alias: 'policy',
    desc: 'The chain’s rules: which key group may change which contract.',
    install: (ws, chain) => ws.setupChain(chain.id), summary: count(Policy, 'rules', 'rule', 'rules') },
  { id: 'key-entries', file: 'KeyEntries.sol', name: 'Key entries', type: 'Registry', source: 'builtin', contract: KeyEntries, single: true, alias: 'keys',
    desc: 'The keys this chain knows: their names, algorithms and the wallets that hold them.',
    install: (ws, chain) => ws.setupChain(chain.id),
    summary: async (ws, chain) => plural((await ws.keyEntries(chain.id)).length, 'key', 'keys'), View: KeyEntriesView },
  { id: 'profile', file: 'Profile.sol', name: 'Profile', type: 'Identity', source: 'builtin', contract: Profile, single: true, alias: 'profile',
    desc: 'Who you are on this chain.', install: async (ws, chain) => { await ws.setupIdentity(chain.id) } },
  { id: 'sessions', file: 'Session.sol', name: 'Sessions', type: 'Identity', source: 'builtin', contract: Session, single: true, alias: 'sessions',
    desc: 'Lets sites act for you for a while, within the grants you approve.', install: async (ws, chain) => { await ws.setupIdentity(chain.id) } },
  { id: 'token', file: 'MintableToken.sol', name: 'Token', type: 'Token', source: 'builtin', contract: MintableToken, roles: ['Owner'], noun: ['token', 'tokens'],
    desc: 'A fungible token the owner can mint.', note: 'Owner starts as you; hand it over with transferOwnership.',
    params: () => [{ name: 'name_', label: 'Name', value: '', required: true }, { name: 'symbol_', label: 'Symbol', value: '', required: true }],
    install: deploy(MintableToken, 'token', ['name_', 'symbol_']) },
  { id: 'onboarding', file: 'Onboarding.sol', name: 'Onboarding', type: 'Access', source: 'builtin', contract: Onboarding, roles: ['Issuer'], desc: ONBOARDING_DESC,
    params: (x) => [{ name: 'issuers_', label: 'Issuers', value: named(x.installed, 'me') || named(x.installed, 'admins') }, { name: 'salt', label: 'Salt', value: salt() }],
    install: deploy(Onboarding, 'onboarding', ['issuers_', 'salt']) },
  { id: 'http-api', file: 'HttpApi.sol', name: 'HTTP API', type: 'API', source: 'builtin', contract: HttpApi, roles: ['Admin'], plural: 'APIs', noun: ['API', 'APIs'],
    desc: 'Serves a contract’s data over HTTP routes, to the people you choose.', note: 'Choose who can edit its routes and who can call it from its page.',
    params: () => [{ name: 'target_', label: 'Contract', value: '', pick: (c) => parseRecipe(c.recipe)?.id !== 'http-api' }, { name: 'routes_', label: 'Routes', value: '', rows: 6, hint: 'Blank: every view function of the contract, at its name' }],
    install: async (ws, chain, i) => {
      if (!i.target) throw new Error('Choose a contract.')
      const routes = await routesOr(i.values.routes_ ?? '', i.abi ?? (async () => ({ none: true })))
      await ws.addApi(chain.id, { name: i.name, target: i.target.address, routes })
    },
    summary: async (ws, chain, c) => plural(parseMapping((await ws.api(chain.id, c.name)).routes).routes.length, 'route', 'routes') },
]

/** Built-ins first, then the marketplace's entries (their type from the entry; no View). */
export function kinds(market?: Market): Kind[] {
  return [...BUILTINS, ...(market?.entries ?? []).map((e): Kind => ({ id: e.id, name: e.name, type: typeOf(e.type), desc: e.desc, source: 'market', entry: e, roles: e.roles }))]
}

/** `c`'s kind by its recipe: a built-in's id, or an entry of `market` (same index url) by id; else undefined. */
export function kindOf(c: ContractView, market?: Market): Kind | undefined {
  const r = parseRecipe(c.recipe)
  if (r?.kind === 'builtin') return BUILTINS.find((k) => k.id === r.id)
  if (r?.kind === 'market' && r.index === market?.url) return kinds(market).find((k) => k.source === 'market' && k.id === r.id)
}

/** What a chain can install: every kind (the same on every chain; its contracts refuse what they refuse), less singles already installed and built-ins without `install` (Aliases). */
export function available(_chain: ChainRecord, installed: ContractView[], market?: Market): Kind[] {
  const have = new Set(installed.map((c) => kindOf(c, market)))
  return kinds(market).filter((k) => !(k.single && have.has(k)) && (k.source === 'market' || !!k.install))
}
