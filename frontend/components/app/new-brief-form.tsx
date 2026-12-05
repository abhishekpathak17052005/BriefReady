'use client'

import { useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { ArrowRight, Eraser, Info, Loader2, Sparkles } from 'lucide-react'
import { actions } from '@/lib/store'
import { SAMPLE_REQUESTS } from '@/lib/sample-data'
import { cn } from '@/lib/utils'

const MIN_LENGTH = 20

export function NewBriefForm() {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const tooShort = text.trim().length < MIN_LENGTH

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (tooShort || busy) return
    setBusy(true)
    // Brief analysis runs locally; the short delay lets the loading state register.
    setTimeout(() => {
      const brief = actions.addBrief(text)
      navigate(`/dashboard/briefs/${brief.id}`)
    }, 700)
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <header className="animate-rise">
        <h1 className="text-xl font-bold tracking-tight text-balance md:text-2xl">Create a New Project Brief</h1>
        <p className="mt-1 text-xs text-muted-foreground text-pretty">
          Describe your project idea. Let BriefReady organize the requirements.
        </p>
      </header>

      <form onSubmit={submit} className="animate-rise overflow-hidden rounded-xl border bg-card [animation-delay:80ms]">
        <div className="h-1 bg-primary" />
        <div className="flex flex-col gap-3.5 p-4 md:p-5">
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground/80">
              <Sparkles className="size-3.5 text-brand" aria-hidden="true" />
              Quick-fill a sample client request:
            </legend>
            <div className="grid gap-2.5 md:grid-cols-3">
              {SAMPLE_REQUESTS.map((s) => (
                <button
                  key={s.title}
                  type="button"
                  onClick={() => setText(s.text)}
                  className={cn(
                    'rounded-lg border p-3 text-left transition-colors hover:border-brand/50 hover:bg-secondary/50',
                    text === s.text && 'border-brand bg-secondary/60',
                  )}
                >
                  <span className="block text-xs font-semibold">{s.title}</span>
                  <span className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground">{s.text}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="description" className="text-xs font-semibold">Project Description</label>
              <span className="rounded bg-muted px-2 py-0.5 text-[11px] text-foreground/80" aria-live="polite">
                {text.length} characters
              </span>
            </div>
            <textarea
              id="description"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              placeholder="Describe your project idea in a few sentences..."
              className="w-full resize-y rounded-lg border bg-card p-3 text-sm leading-relaxed outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <p className="flex items-start gap-2 rounded-lg border border-brand/25 bg-secondary/50 p-2.5 text-xs text-foreground/90">
            <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            Don&apos;t worry if your idea isn&apos;t fully defined. BriefReady will identify what&apos;s clear and what needs clarification.
          </p>

          <div className="flex flex-col-reverse gap-2.5 border-t pt-3.5 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={() => setText('')}
              disabled={!text}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-medium text-foreground/80 hover:bg-muted disabled:opacity-40"
            >
              <Eraser className="size-3.5" aria-hidden="true" /> Clear input
            </button>
            <button
              type="submit"
              disabled={tooShort || busy}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy ? (
                <>
                  <Loader2 className="size-5 animate-spin" aria-hidden="true" /> Analyzing request…
                </>
              ) : (
                <>
                  Generate Brief <ArrowRight className="size-5" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
          {tooShort && text.length > 0 && (
            <p className="-mt-3 text-right text-sm text-muted-foreground">Add at least {MIN_LENGTH} characters to generate a brief.</p>
          )}
        </div>
      </form>
    </div>
  )
}
