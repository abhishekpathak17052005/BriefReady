import type { AnchorHTMLAttributes, ComponentType, MouseEvent } from 'react'
import * as ReactRouterDom from 'react-router-dom'

type RouterLinkProps = { to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>
const routerExports = ReactRouterDom as unknown as {
  Link?: ComponentType<RouterLinkProps>
  default?: { Link?: ComponentType<RouterLinkProps> }
}
const RouterLink = (routerExports.Link ?? routerExports.default?.Link)!

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string }

export const HASH_SCROLL_EVENT = 'briefready:hash-scroll'

export function Link({ href, onClick, ...props }: LinkProps) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    if (event.defaultPrevented || typeof window === 'undefined') return
    const hashIndex = href.indexOf('#')
    if (hashIndex !== -1) {
      const targetHash = href.slice(hashIndex)
      if (window.location.hash === targetHash) {
        window.dispatchEvent(new CustomEvent(HASH_SCROLL_EVENT, { detail: { hash: targetHash } }))
      }
    }
  }

  return <RouterLink to={href} onClick={handleClick} {...props} />
}
