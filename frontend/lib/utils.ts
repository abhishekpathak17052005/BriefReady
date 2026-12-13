import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/**
 * Parse a server timestamp. The API can return UTC datetimes without a timezone
 * suffix (e.g. "2026-12-13T07:04:00"), which browsers would otherwise treat as
 * local time. Treat suffix-less ISO strings as UTC.
 */
export function parseServerDate(value: string): Date {
  const hasTimezone = /(Z|[+-]\d{2}:?\d{2})$/i.test(value)
  const isIsoDateTime = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)
  return new Date(isIsoDateTime && !hasTimezone ? `${value.replace(' ', 'T')}Z` : value)
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
