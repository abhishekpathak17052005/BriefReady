import type { AnchorHTMLAttributes, ComponentType } from 'react'
import * as ReactRouterDom from 'react-router-dom'

type RouterLinkProps = { to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>
const routerExports = ReactRouterDom as unknown as {
  Link?: ComponentType<RouterLinkProps>
  default?: { Link?: ComponentType<RouterLinkProps> }
}
const RouterLink = (routerExports.Link ?? routerExports.default?.Link)!

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string }

export function Link({ href, ...props }: LinkProps) {
  return <RouterLink to={href} {...props} />
}
