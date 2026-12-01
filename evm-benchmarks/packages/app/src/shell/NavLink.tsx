import type { MouseEvent, ReactNode } from 'react'
import { formatNav, type Nav } from '../nav'
import { link } from '../theme'

/** A link to `to` (the URL's navigation): a plain click navigates in place, as Back/Forward would; a modified click opens a tab. */
export function NavLink(p: { to: Nav; children: ReactNode }) {
  const go = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    history.pushState(history.state, '', `${location.pathname}${formatNav(p.to, location.search)}${location.hash}`)
    dispatchEvent(new PopStateEvent('popstate'))
  }
  return <a href={formatNav(p.to, '')} onClick={go} style={{ ...link, textDecoration: 'none' }}>{p.children}</a>
}

/** Wallet `id`'s page. */
export const WalletLink = (p: { id: string; children: ReactNode }) => <NavLink to={{ s: 'wallets', app: p.id }}>{p.children}</NavLink>
