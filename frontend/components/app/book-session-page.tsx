'use client'

import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowRight,
  Briefcase,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  MessageSquare,
  Trash2,
  Users,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { useAuth } from '@/components/auth/auth-provider'
import { EASE_OUT } from '@/components/motion/primitives'
import {
  getSessionClientProfile,
  listClarificationSessions,
  listFreelancers,
  type FreelancerOption,
} from '@/lib/clarification-api'
import { cn } from '@/lib/utils'

type BookingMode = 'freelancer' | 'client'

interface BookingPerson {
  id: string
  name: string
  initials: string
  roleTitle: string
  tags: string
  rateOrMeta: string
  availabilityLabel: string
  avatarTone: 'mint' | 'amber' | 'slate'
  photoUrl?: string | null
  profileHref?: string
  isLive?: boolean
}

interface BookedSessionRecord {
  id: string
  mode: BookingMode
  personId: string
  personName: string
  personInitials: string
  personRole: string
  dateLabel: string
  dateIso: string
  time: string
  duration: string
  createdAt: string
}

const BOOKINGS_STORAGE_KEY = 'briefready:booked-sessions:v1'

const TIME_SLOTS = ['9:00 AM', '11:30 AM', '2:00 PM', '4:30 PM'] as const

const FALLBACK_FREELANCERS: BookingPerson[] = [
  {
    id: 'sample-maya-patel',
    name: 'Maya Patel',
    initials: 'MP',
    roleTitle: 'Product designer',
    tags: 'Booking flows · SaaS',
    rateOrMeta: '$85 / hr',
    availabilityLabel: 'Available this week',
    avatarTone: 'mint',
  },
  {
    id: 'sample-leo-martin',
    name: 'Leo Martin',
    initials: 'LM',
    roleTitle: 'Full-stack developer',
    tags: 'Next.js · Integrations',
    rateOrMeta: '$110 / hr',
    availabilityLabel: '2 open slots',
    avatarTone: 'amber',
  },
  {
    id: 'sample-nia-brooks',
    name: 'Nia Brooks',
    initials: 'NB',
    roleTitle: 'Brand strategist',
    tags: 'Positioning · Identity',
    rateOrMeta: '$95 / hr',
    availabilityLabel: 'Available this week',
    avatarTone: 'slate',
  },
]

const FALLBACK_CLIENTS: BookingPerson[] = [
  {
    id: 'sample-client-sanika',
    name: 'Sanika Bavaskar',
    initials: 'SB',
    roleTitle: 'Clinic Appointment Portal',
    tags: 'SaaS Booking · Scope review',
    rateOrMeta: '30 min sync',
    availabilityLabel: 'Available this week',
    avatarTone: 'mint',
  },
  {
    id: 'sample-client-arjun',
    name: 'Arjun Mehta',
    initials: 'AM',
    roleTitle: 'Logistics Dispatch Hub',
    tags: 'Operations · Clarification call',
    rateOrMeta: '30 min sync',
    availabilityLabel: '2 open slots',
    avatarTone: 'amber',
  },
]

const AVATAR_TONES: Record<BookingPerson['avatarTone'], string> = {
  mint: 'bg-[#bcebd7] text-[#093e31]',
  amber: 'bg-[#faeccd] text-[#8d5a12]',
  slate: 'bg-[#e6ece9] text-[#283c35]',
}

function makeInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || 'BR'
  )
}

function mapFreelancerToPerson(item: FreelancerOption, idx: number): BookingPerson {
  const tones: BookingPerson['avatarTone'][] = ['mint', 'amber', 'slate']
  const tagParts = [...(item.primary_domains ?? []), ...(item.skills ?? [])].slice(0, 2)
  return {
    id: item.id,
    name: item.full_name,
    initials: makeInitials(item.full_name),
    roleTitle: item.headline || 'BriefReady specialist',
    tags: tagParts.length > 0 ? tagParts.join(' · ') : 'Product scoping · Delivery',
    rateOrMeta:
      typeof item.years_of_experience === 'number'
        ? `${item.years_of_experience} yrs exp`
        : 'Verified profile',
    availabilityLabel: idx % 2 === 0 ? 'Available this week' : '2 open slots',
    avatarTone: tones[idx % tones.length],
    photoUrl: item.photo_url,
    profileHref: `/dashboard/freelancers/${encodeURIComponent(item.id)}`,
    isLive: true,
  }
}

function buildBusinessDays(weekOffset: number) {
  const base = new Date()
  base.setHours(0, 0, 0, 0)
  // Start from tomorrow (or shifted by weekOffset * 4 days) skipping Sundays for clean scheduling
  const days: Array<{
    iso: string
    weekday: string
    dayNum: string
    monthYear: string
    shortLabel: string
  }> = []
  const cursor = new Date(base)
  cursor.setDate(cursor.getDate() + 1 + weekOffset * 4)

  const weekdayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short' })
  const monthYearFmt = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })
  const shortFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

  while (days.length < 4) {
    if (cursor.getDay() !== 0) {
      days.push({
        iso: cursor.toISOString().slice(0, 10),
        weekday: weekdayFmt.format(cursor),
        dayNum: String(cursor.getDate()),
        monthYear: monthYearFmt.format(cursor),
        shortLabel: shortFmt.format(cursor),
      })
    }
    cursor.setDate(cursor.getDate() + 1)
  }
  return days
}

function loadSavedBookings(): BookedSessionRecord[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(BOOKINGS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveBookings(items: BookedSessionRecord[]) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(BOOKINGS_STORAGE_KEY, JSON.stringify(items))
  } catch {
    // Ignore storage quota errors gracefully.
  }
}

export function BookSessionPage() {
  const { user } = useAuth()
  const prefersReducedMotion = useReducedMotion()
  const role = user?.role ?? 'CLIENT'

  const [mode, setMode] = useState<BookingMode>(role === 'FREELANCER' ? 'client' : 'freelancer')
  const [liveFreelancers, setLiveFreelancers] = useState<BookingPerson[]>([])
  const [liveClients, setLiveClients] = useState<BookingPerson[]>([])
  const [loadingPeople, setLoadingPeople] = useState(true)

  const [selectedPersonId, setSelectedPersonId] = useState<string>('')
  const [weekOffset, setWeekOffset] = useState(0)
  const [selectedDateIso, setSelectedDateIso] = useState<string>('')
  const [selectedTime, setSelectedTime] = useState<string>('11:30 AM')
  const [bookings, setBookings] = useState<BookedSessionRecord[]>(() => loadSavedBookings())
  const [confirmedBooking, setConfirmedBooking] = useState<BookedSessionRecord | null>(null)

  const days = useMemo(() => buildBusinessDays(weekOffset), [weekOffset])

  useEffect(() => {
    if (!days.some((d) => d.iso === selectedDateIso)) {
      setSelectedDateIso(days[Math.min(2, days.length - 1)]?.iso ?? days[0]?.iso ?? '')
    }
  }, [days, selectedDateIso])

  useEffect(() => {
    let active = true
    setLoadingPeople(true)

    const loadDirectory = async () => {
      if (role === 'CLIENT' || role === 'ADMIN') {
        try {
          const res = await listFreelancers({ limit: 8 })
          if (active && res.items.length > 0) {
            setLiveFreelancers(res.items.map(mapFreelancerToPerson))
          }
        } catch {
          // Use clean fallback roster when directory is unavailable or empty.
        }
      }

      try {
        const sessionsRes = await listClarificationSessions({ limit: 6 })
        const seenClients = new Map<string, BookingPerson>()
        await Promise.all(
          sessionsRes.items.slice(0, 4).map(async (session, idx) => {
            try {
              const client = await getSessionClientProfile(session.session_id)
              if (!seenClients.has(client.user_id)) {
                const tones: BookingPerson['avatarTone'][] = ['mint', 'amber', 'slate']
                seenClients.set(client.user_id, {
                  id: client.user_id,
                  name: client.full_name,
                  initials: makeInitials(client.full_name),
                  roleTitle: client.organization_name || client.headline || 'Project stakeholder',
                  tags: (client.preferred_project_categories ?? []).slice(0, 2).join(' · ') || 'Scope alignment',
                  rateOrMeta: '30 min sync',
                  availabilityLabel: 'Available this week',
                  avatarTone: tones[idx % tones.length],
                  photoUrl: client.photo_url,
                  profileHref: role !== 'CLIENT' ? `/dashboard/clients/${encodeURIComponent(client.user_id)}` : undefined,
                  isLive: true,
                })
              }
            } catch {
              // Skip sessions without readable client profiles.
            }
          }),
        )
        if (active && seenClients.size > 0) {
          setLiveClients(Array.from(seenClients.values()))
        }
      } catch {
        // Fallback client list remains available.
      } finally {
        if (active) setLoadingPeople(false)
      }
    }

    void loadDirectory()
    return () => {
      active = false
    }
  }, [role])

  const people = useMemo(() => {
    if (mode === 'freelancer') {
      return liveFreelancers.length > 0 ? liveFreelancers : FALLBACK_FREELANCERS
    }
    return liveClients.length > 0 ? liveClients : FALLBACK_CLIENTS
  }, [mode, liveFreelancers, liveClients])

  useEffect(() => {
    if (!people.some((person) => person.id === selectedPersonId)) {
      setSelectedPersonId(people[0]?.id ?? '')
    }
  }, [people, selectedPersonId])

  const selectedPerson = people.find((p) => p.id === selectedPersonId) ?? people[0]
  const selectedDay = days.find((d) => d.iso === selectedDateIso) ?? days[0]

  function handleConfirmSession() {
    if (!selectedPerson || !selectedDay) return
    const record: BookedSessionRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      mode,
      personId: selectedPerson.id,
      personName: selectedPerson.name,
      personInitials: selectedPerson.initials,
      personRole: selectedPerson.roleTitle,
      dateLabel: selectedDay.shortLabel,
      dateIso: selectedDay.iso,
      time: selectedTime,
      duration: '30 min',
      createdAt: new Date().toISOString(),
    }
    const next = [record, ...bookings]
    setBookings(next)
    saveBookings(next)
    setConfirmedBooking(record)
  }

  function handleCancelBooking(id: string) {
    const next = bookings.filter((b) => b.id !== id)
    setBookings(next)
    saveBookings(next)
    if (confirmedBooking?.id === id) {
      setConfirmedBooking(null)
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-[1180px] flex-col gap-5 pb-6">
      {/* Page Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#456358]">
            Make time for good work
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#0d221b] md:text-[34px]">
            Book a session
          </h1>
          <p className="mt-1 text-sm text-[#576c64]">
            Connect with the right person and get your next decision unstuck.
          </p>
        </div>

        <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[#d9e4de] bg-white px-4 py-2 text-xs font-medium text-[#2c443c] shadow-xs">
          <CalendarDays className="size-3.5 text-[#0b4034]" aria-hidden="true" />
          Simple, focused sessions
        </div>
      </header>

      {/* Mode Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Session booking mode"
          className="inline-flex items-center gap-1 rounded-full border border-[#dce6e1] bg-white p-1 shadow-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'freelancer'}
            onClick={() => {
              setMode('freelancer')
              setConfirmedBooking(null)
            }}
            className={cn(
              'inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all',
              mode === 'freelancer'
                ? 'bg-[#0b3e33] text-white shadow-sm'
                : 'text-[#314a41] hover:bg-[#f1f6f3]',
            )}
          >
            <Briefcase className="size-3.5" aria-hidden="true" />
            Book a freelancer
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'client'}
            onClick={() => {
              setMode('client')
              setConfirmedBooking(null)
            }}
            className={cn(
              'inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all',
              mode === 'client'
                ? 'bg-[#0b3e33] text-white shadow-sm'
                : 'text-[#314a41] hover:bg-[#f1f6f3]',
            )}
          >
            <Users className="size-3.5" aria-hidden="true" />
            Schedule a client
          </button>
        </div>

        <p className="text-xs text-[#61756d]">
          {mode === 'freelancer'
            ? 'Find a specialist to move your project forward.'
            : 'Schedule a scope review or alignment call with a client.'}
        </p>
      </div>

      {/* Main Split Panels */}
      <div className="grid gap-5 lg:grid-cols-[1.08fr_1fr]">
        {/* Left Card: Choose a person */}
        <motion.div
          initial={prefersReducedMotion ? undefined : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: EASE_OUT }}
          className="flex flex-col rounded-[22px] border border-[#dce6e1] bg-white p-5 shadow-[0_8px_28px_-10px_rgba(11,64,52,0.08)] md:p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#5c726a]">
                The people who make it happen
              </p>
              <h2 className="mt-1 text-lg font-bold tracking-tight text-[#0d221b]">
                {mode === 'freelancer' ? 'Choose a freelancer' : 'Choose a client'}
              </h2>
            </div>
            <span className="text-xs font-medium text-[#667a72]">
              {loadingPeople ? 'Loading…' : `${people.length} available`}
            </span>
          </div>

          <div className="mt-4 flex flex-col gap-3" role="radiogroup" aria-label={mode === 'freelancer' ? 'Available freelancers' : 'Available clients'}>
            {people.map((person) => {
              const selected = person.id === selectedPerson?.id
              return (
                <button
                  key={person.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    setSelectedPersonId(person.id)
                    setConfirmedBooking(null)
                  }}
                  className={cn(
                    'flex w-full items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition-all',
                    selected
                      ? 'border-2 border-[#0b3e33] bg-[#f7fbf9] shadow-[0_6px_18px_-8px_rgba(11,64,52,0.18)]'
                      : 'border-[#e3ebe7] bg-white hover:border-[#b7d3c6] hover:bg-[#fafcfb]',
                  )}
                >
                  {person.photoUrl ? (
                    <img
                      src={person.photoUrl}
                      alt=""
                      className="size-11 shrink-0 rounded-full object-cover ring-1 ring-black/5"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex size-11 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                        AVATAR_TONES[person.avatarTone],
                      )}
                    >
                      {person.initials}
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-[#0d221b]">{person.name}</p>
                    <p className="truncate text-xs font-medium text-[#4a6058]">{person.roleTitle}</p>
                    <p className="mt-0.5 truncate text-[11px] text-[#70857d]">{person.tags}</p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="text-xs font-bold text-[#0d221b]">{person.rateOrMeta}</p>
                    <p className="mt-0.5 text-[11px] text-[#6b7f77]">{person.availabilityLabel}</p>
                  </div>

                  <span
                    aria-hidden="true"
                    className={cn(
                      'ml-1 flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors',
                      selected
                        ? 'border-[#0b3e33] bg-[#0b3e33] text-white'
                        : 'border-[#d3dfd9] bg-white text-transparent',
                    )}
                  >
                    <Check className="size-3.5 stroke-[2.5]" />
                  </span>
                </button>
              )
            })}
          </div>

          <div className="mt-auto pt-4">
            <div className="flex items-center gap-2.5 rounded-xl bg-[#f3f7f5] px-4 py-3 text-xs text-[#4b6159]">
              <MessageSquare className="size-4 shrink-0 text-[#4b6159]" aria-hidden="true" />
              <span>A short intro call is a good place to align on your goals, timeline, and scope.</span>
            </div>
          </div>
        </motion.div>

        {/* Right Card: Pick a time */}
        <motion.div
          initial={prefersReducedMotion ? undefined : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.34, delay: 0.05, ease: EASE_OUT }}
          className="flex flex-col rounded-[22px] border border-[#dce6e1] bg-white p-5 shadow-[0_8px_28px_-10px_rgba(11,64,52,0.08)] md:p-6"
        >
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#e7f3ed] text-[#0b3e33]">
              <CalendarDays className="size-4.5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-bold tracking-tight text-[#0d221b]">Pick a time</h2>
              <p className="text-xs text-[#647870]">All times shown in your local timezone.</p>
            </div>
          </div>

          {/* Month + Week Pagination */}
          <div className="mt-6 flex items-center justify-between">
            <p className="text-xs font-bold text-[#142c24]">{selectedDay?.monthYear}</p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setWeekOffset((w) => Math.max(0, w - 1))}
                disabled={weekOffset === 0}
                aria-label="Previous dates"
                className="flex size-7 items-center justify-center rounded-full border border-[#dce6e1] text-[#324a41] transition hover:bg-[#f2f7f4] disabled:opacity-40"
              >
                <ChevronLeft className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setWeekOffset((w) => w + 1)}
                aria-label="Next dates"
                className="flex size-7 items-center justify-center rounded-full border border-[#dce6e1] text-[#324a41] transition hover:bg-[#f2f7f4]"
              >
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          </div>

          {/* 4-Day Date Strip */}
          <div className="mt-3 grid grid-cols-4 gap-2.5">
            {days.map((day) => {
              const active = day.iso === selectedDay?.iso
              return (
                <button
                  key={day.iso}
                  type="button"
                  onClick={() => {
                    setSelectedDateIso(day.iso)
                    setConfirmedBooking(null)
                  }}
                  aria-pressed={active}
                  className={cn(
                    'flex flex-col items-center justify-center rounded-xl border py-3 transition-all',
                    active
                      ? 'border-2 border-[#0b3e33] bg-[#e6f3ec] text-[#0b3e33] shadow-xs'
                      : 'border-[#e3ebe7] bg-white text-[#233830] hover:border-[#b7d3c6] hover:bg-[#f8fbf9]',
                  )}
                >
                  <span className={cn('text-[11px] font-medium', active ? 'text-[#0b5d45]' : 'text-[#6c8078]')}>
                    {day.weekday}
                  </span>
                  <span className="mt-0.5 text-base font-bold tabular-nums">{day.dayNum}</span>
                </button>
              )
            })}
          </div>

          {/* Available Times */}
          <div className="mt-6 flex items-center justify-between">
            <p className="text-xs font-bold text-[#142c24]">Available times</p>
            <span className="text-xs font-medium text-[#6c8078]">30 min</span>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            {TIME_SLOTS.map((slot) => {
              const active = slot === selectedTime
              return (
                <button
                  key={slot}
                  type="button"
                  onClick={() => {
                    setSelectedTime(slot)
                    setConfirmedBooking(null)
                  }}
                  aria-pressed={active}
                  className={cn(
                    'flex items-center justify-center gap-2 rounded-xl border py-3 text-xs transition-all',
                    active
                      ? 'border-2 border-[#0b3e33] bg-[#e6f3ec] font-bold text-[#0b3e33] shadow-xs'
                      : 'border-[#e3ebe7] bg-white font-medium text-[#2c433b] hover:border-[#b7d3c6] hover:bg-[#f8fbf9]',
                  )}
                >
                  <Clock className="size-3.5" aria-hidden="true" />
                  <span className="tabular-nums">{slot}</span>
                </button>
              )
            })}
          </div>

          {/* Selected Summary + CTA */}
          <div className="mt-auto border-t border-[#ebf1ee] pt-5">
            {selectedPerson && selectedDay && (
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                      AVATAR_TONES[selectedPerson.avatarTone],
                    )}
                  >
                    {selectedPerson.initials}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-[#0d221b]">{selectedPerson.name}</p>
                    <p className="truncate text-[11px] text-[#697d75]">Introductory session</p>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <p className="text-[11px] text-[#697d75]">{selectedDay.shortLabel}</p>
                  <p className="text-xs font-bold tabular-nums text-[#0d221b]">{selectedTime}</p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleConfirmSession}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#c84b26] px-5 py-3.5 text-sm font-bold text-white shadow-[0_8px_20px_-6px_rgba(200,75,38,0.5)] transition hover:bg-[#b5401d] active:scale-[0.99]"
            >
              <span>Confirm session</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>

            <AnimatePresence>
              {confirmedBooking && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  role="status"
                  className="mt-3 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-950"
                >
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#0b5d45]" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      Session confirmed with {confirmedBooking.personName}
                    </p>
                    <p className="mt-0.5 text-emerald-900/80">
                      {confirmedBooking.dateLabel} at {confirmedBooking.time} ({confirmedBooking.duration})
                    </p>
                  </div>
                  {selectedPerson?.profileHref && (
                    <Link href={selectedPerson.profileHref} className="shrink-0 font-semibold text-[#0b5d45] underline">
                      Profile
                    </Link>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </div>

      {/* Upcoming Booked Sessions (persisted locally so users can review or cancel) */}
      {bookings.length > 0 && (
        <section aria-label="Confirmed sessions" className="rounded-2xl border border-[#dce6e1] bg-white/90 p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0d221b]">Your scheduled sessions</h2>
              <p className="text-xs text-[#647870]">Saved in your workspace for quick reference.</p>
            </div>
            <span className="rounded-full bg-[#e6f3ec] px-2.5 py-1 text-xs font-semibold text-[#0b3e33]">
              {bookings.length} booked
            </span>
          </div>
          <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {bookings.slice(0, 6).map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#e3ebe7] bg-[#f9fbfa] px-3.5 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#bcebd7] text-[11px] font-bold text-[#093e31]">
                    {item.personInitials}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-[#0d221b]">{item.personName}</p>
                    <p className="truncate text-[11px] text-[#5e736b]">
                      {item.dateLabel} · {item.time}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCancelBooking(item.id)}
                  aria-label={`Cancel session with ${item.personName}`}
                  className="rounded-lg p-1.5 text-[#758880] transition hover:bg-red-50 hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  )
}
