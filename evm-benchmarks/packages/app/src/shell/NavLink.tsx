import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react'
import { formatNav, type Nav } from '../nav'
import { link } from '../theme'

/** A link to `to` (the URL's navigation): a plain click navigates in place, as Back/Forward would; a modified click opens a tab. Other attributes (`style` merged) pass through. */
export function NavLink({ to, children, style, ...rest }: { to: Nav; children: ReactNode } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'onClick'>) {
  const go = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    history.pushState(history.state, '', `${location.pathname}${formatNav(to, location.search)}${location.hash}`)
    dispatchEvent(new PopStateEvent('popstate'))
  }
  return <a {...rest} href={formatNav(to, '')} onClick={go} style={{ ...link, textDecoration: 'none', ...style }}>{children}</a>
}

/** Wallet `id`'s page. */
export const WalletLink = (p: { id: string; children: ReactNode }) => <NavLink to={{ s: 'wallets', app: p.id }}>{p.children}</NavLink>
