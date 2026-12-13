import { lazy, type ComponentType } from 'react'

/** Load a named page component only when its route is visited. */
export function lazyPage(importer: () => Promise<unknown>, exportName: string) {
  return lazy(async () => {
    const module = await importer() as Record<string, ComponentType<any>>
    return { default: module[exportName] }
  })
}
