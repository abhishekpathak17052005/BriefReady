'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import * as ReactRouterDom from 'react-router-dom'
import { Check, Eraser, FileText, FileUp, Globe, ImagePlus, Info, Loader2, Mic, Square, Trash2 } from 'lucide-react'
import { BriefReadyAiMark } from '@/components/ui/briefready-ai-mark'
import { Button } from '@/components/ui/button'
import { StatefulButton } from '@/components/ui/button-stateful'
import { EASE_OUT } from '@/components/motion/primitives'
import { ProjectWorkflowProgress } from '@/components/app/project-workflow'
import { SAMPLE_REQUESTS } from '@/lib/sample-data'
import {
  analyzeWebsiteReference,
  createClarificationSession,
  rememberClarificationSession,
  uploadProjectInputFile,
  ApiRequestError,
  type ProjectInputFileResponse,
  type StructuredProjectInputs,
  type WebsiteReferenceSummary,
} from '@/lib/clarification-api'
import { cn } from '@/lib/utils'

const MIN_LENGTH = 20

export const PROJECT_ANALYSIS_STEPS = [
  {
    id: 'validate',
    title: 'Validating your request',
    detail: 'Checking project description clarity and scope boundaries.',
  },
  {
    id: 'extract',
    title: 'Extracting explicit requirements',
    detail: 'Pinpointing exact client statements and linking verified source quotes.',
  },
  {
    id: 'design-check',
    title: 'Checking scope & design parameters',
    detail: 'Reviewing features, theme colors, typography/fonts, and 3D/animation choices.',
  },
  {
    id: 'quiz',
    title: 'Preparing clarification quiz',
    detail: 'Generating targeted questions for open or omitted client decisions.',
  },
  {
    id: 'workspace',
    title: 'Saving project workspace',
    detail: 'Setting up your clarification session, PRD draft tracker, and delivery plan.',
  },
] as const

export function ProjectAnalysisStepper({ activeStep = 0 }: { activeStep?: number }) {
  const safeStep = Math.max(0, Math.min(PROJECT_ANALYSIS_STEPS.length - 1, activeStep))
  const current = PROJECT_ANALYSIS_STEPS[safeStep]
  const total = PROJECT_ANALYSIS_STEPS.length
  const progressPct = Math.round(((safeStep + 1) / total) * 100)
  const reducedMotion = useReducedMotion()

  return (
    <motion.div
      key="analyzing"
      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
      transition={{ duration: 0.24, ease: EASE_OUT }}
      className="flex flex-col gap-5 p-5 sm:p-7"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <div className="relative flex size-11 shrink-0 items-center justify-center rounded-xl border border-emerald-200/90 bg-emerald-50/80 shadow-2xs">
            {!reducedMotion && (
              <motion.span
                aria-hidden="true"
                animate={{ rotate: 360 }}
                transition={{ duration: 5, repeat: Infinity, ease: 'linear' }}
                className="absolute inset-1 rounded-lg border border-dashed border-brand/45"
              />
            )}
            <span className="relative flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-2xs">
              <BriefReadyAiMark className="size-4 text-primary-foreground" />
            </span>
          </div>
          <div>
            <p className="text-xs font-semibold text-primary">
              Step {safeStep + 1} of {total} · AI project setup
            </p>
            <AnimatePresence mode="wait">
              <motion.h2
                key={current.id}
                initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: EASE_OUT }}
                className="mt-0.5 text-lg font-bold tracking-tight text-foreground"
              >
                {current.title}
              </motion.h2>
            </AnimatePresence>
          </div>
        </div>
        <span className="inline-flex items-center rounded-full border border-brand/25 bg-secondary px-3 py-1 text-xs font-semibold tabular-nums text-primary">
          {safeStep + 1} / {total} steps ({progressPct}%)
        </span>
      </div>

      <AnimatePresence mode="wait">
        <motion.p
          key={`${current.id}-detail`}
          initial={reducedMotion ? false : { opacity: 0, x: -4 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reducedMotion ? undefined : { opacity: 0, x: 4 }}
          transition={{ duration: 0.18, ease: EASE_OUT }}
          className="text-sm leading-relaxed text-muted-foreground"
        >
          {current.detail}
        </motion.p>
      </AnimatePresence>

      <div className="relative h-2 overflow-hidden rounded-full bg-muted" aria-label={`Analyzing step ${safeStep + 1} of ${total}`}>
        <motion.div
          className="relative h-full rounded-full bg-primary"
          initial={reducedMotion ? false : { width: '12%' }}
          animate={{ width: `${progressPct}%` }}
          transition={{ duration: 0.42, ease: EASE_OUT }}
        >
          <span
            aria-hidden="true"
            className="absolute right-0.5 top-1/2 size-1 -translate-y-1/2 rounded-full bg-white/90 shadow-[0_0_6px_rgba(255,255,255,0.9)]"
          />
        </motion.div>
      </div>

      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5 xl:gap-2.5">
        {PROJECT_ANALYSIS_STEPS.map((step, index) => {
          const isDone = index < safeStep
          const isActive = index === safeStep
          return (
            <motion.li
              key={step.id}
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{
                opacity: 1,
                y: isActive && !reducedMotion ? -2 : 0,
              }}
              transition={{ duration: 0.24, delay: index * 0.035, ease: EASE_OUT }}
              aria-current={isActive ? 'step' : undefined}
              className={cn(
                'flex min-w-0 flex-col justify-between rounded-xl border p-2.5 text-left transition-colors duration-200 sm:p-3.5',
                isDone && 'border-brand/30 bg-secondary/70 text-foreground',
                isActive && 'border-brand bg-card ring-1 ring-brand/25',
                !isDone && !isActive && 'border-border bg-card/60 text-muted-foreground',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn(
                  'text-[11px] font-semibold tabular-nums',
                  isActive ? 'text-primary' : isDone ? 'text-primary' : 'text-muted-foreground',
                )}>
                  Step {index + 1}
                </span>
                <span
                  className={cn(
                    'relative inline-flex size-5 items-center justify-center rounded-full text-[10px] font-bold tabular-nums transition-colors',
                    isDone && 'bg-primary text-primary-foreground',
                    isActive && 'bg-brand text-brand-foreground',
                    !isDone && !isActive && 'bg-muted text-muted-foreground',
                  )}
                >
                  {isDone ? (
                    <motion.span
                      initial={reducedMotion ? false : { scale: 0.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.18, ease: EASE_OUT }}
                      className="inline-flex"
                    >
                      <Check className="size-3" aria-hidden="true" />
                    </motion.span>
                  ) : isActive ? (
                    <Loader2 className={cn('size-3', !reducedMotion && 'animate-spin')} aria-hidden="true" />
                  ) : (
                    index + 1
                  )}
                </span>
              </div>
              <p className={cn(
                'mt-2.5 text-xs font-semibold leading-snug',
                isActive ? 'text-foreground' : isDone ? 'text-emerald-950' : 'text-muted-foreground',
              )}>
                {step.title}
              </p>
            </motion.li>
          )
        })}
      </ol>
    </motion.div>
  )
}

export function NewBriefForm() {
  const navigate = ReactRouterDom.useNavigate()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [analysisStep, setAnalysisStep] = useState(0)
  const [error, setError] = useState('')
  const [inputTab, setInputTab] = useState<'none' | 'structured' | 'voice' | 'website' | 'images' | 'documents'>('none')
  const [structured, setStructured] = useState<StructuredProjectInputs>({
    objectives: '',
    expected_functionalities: '',
    target_audience: '',
    business_requirements: '',
    additional_instructions: '',
  })
  const [voiceTranscript, setVoiceTranscript] = useState('')
  const [recording, setRecording] = useState(false)
  const [mediaRecorderRef, setMediaRecorderRef] = useState<MediaRecorder | null>(null)
  const [refUrlInput, setRefUrlInput] = useState('')
  const [analyzingUrl, setAnalyzingUrl] = useState(false)
  const [websiteRefs, setWebsiteRefs] = useState<WebsiteReferenceSummary[]>([])
  const [uploadedFiles, setUploadedFiles] = useState<ProjectInputFileResponse[]>([])
  const [uploadingFile, setUploadingFile] = useState(false)
  const [multimodalError, setMultimodalError] = useState('')
  const tooShort = text.trim().length < MIN_LENGTH

  useEffect(() => {
    if (!busy) {
      setAnalysisStep(0)
      return
    }
    setAnalysisStep(0)
    const timer = window.setInterval(() => {
      setAnalysisStep((prev) => (prev < PROJECT_ANALYSIS_STEPS.length - 1 ? prev + 1 : prev))
    }, 1600)
    return () => window.clearInterval(timer)
  }, [busy])

  function readFileAsBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(new Error('Unable to read file'))
      reader.readAsDataURL(file)
    })
  }

  async function handleFileUpload(files: FileList | null, category: 'document' | 'image' | 'audio') {
    if (!files || files.length === 0 || uploadingFile) return
    setMultimodalError('')
    setUploadingFile(true)
    try {
      for (const file of Array.from(files).slice(0, 4)) {
        if (file.size > 5 * 1024 * 1024) {
          throw new Error(`${file.name} exceeds the 5 MB per-file limit.`)
        }
        const data_base64 = await readFileAsBase64(file)
        const uploaded = await uploadProjectInputFile({
          filename: file.name,
          content_type: file.type || (category === 'audio' ? 'audio/webm' : 'application/octet-stream'),
          category,
          data_base64,
        })
        setUploadedFiles((prev) => [...prev, uploaded])
        if (category === 'audio' && uploaded.extracted_text) {
          setVoiceTranscript((prev) => (prev ? `${prev}\n${uploaded.extracted_text}` : uploaded.extracted_text || ''))
        }
      }
    } catch (cause) {
      setMultimodalError(cause instanceof Error ? cause.message : 'File upload failed.')
    } finally {
      setUploadingFile(false)
    }
  }

  async function handleToggleVoiceRecording() {
    setMultimodalError('')
    if (recording && mediaRecorderRef) {
      mediaRecorderRef.stop()
      setRecording(false)
      setMediaRecorderRef(null)
      return
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMultimodalError('Browser microphone recording is unavailable here. You can upload an audio file or type your transcript below.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      const chunks: BlobPart[] = []
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data)
      }
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
        const file = new File([blob], `voice-note-${Date.now()}.webm`, { type: blob.type || 'audio/webm' })
        const dt = new DataTransfer()
        dt.items.add(file)
        await handleFileUpload(dt.files, 'audio')
      }
      recorder.start()
      setMediaRecorderRef(recorder)
      setRecording(true)
    } catch {
      setMultimodalError('Microphone permission denied or unavailable.')
    }
  }

  async function handleAnalyzeUrl() {
    const trimmed = refUrlInput.trim()
    if (!trimmed || analyzingUrl) return
    setAnalyzingUrl(true)
    setMultimodalError('')
    try {
      const summary = await analyzeWebsiteReference(trimmed)
      setWebsiteRefs((prev) => [...prev, summary])
      setRefUrlInput('')
    } catch (cause) {
      setMultimodalError(cause instanceof Error ? cause.message : 'Could not analyze reference URL.')
    } finally {
      setAnalyzingUrl(false)
    }
  }

  async function runSubmission() {
    if (tooShort || busy) return
    setBusy(true)
    setError('')
    try {
      const hasStructured = Object.values(structured).some((v) => typeof v === 'string' && v.trim().length > 0)
      const session = await createClarificationSession(text, {
        structured_inputs: hasStructured ? structured : null,
        voice_transcript: voiceTranscript.trim() || null,
        website_references: websiteRefs,
        attachment_file_ids: uploadedFiles.map((f) => f.file_id),
      })
      rememberClarificationSession(session)
      navigate(`/dashboard/clarification-sessions/${session.session_id}`)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'The clarification session could not be created. Please try again.'
      setError(`${message}${cause instanceof ApiRequestError && cause.requestId ? ` (Request ID: ${cause.requestId})` : ''}`)
      setBusy(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    await runSubmission()
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <header className="workflow-step-header p-5 md:p-6">
        <p className="text-xs font-semibold text-primary">Step 1 of 6 · New project</p>
        <h1 className="mt-1 text-xl font-semibold text-balance md:text-2xl">Describe your project</h1>
        <p className="mt-1 text-xs text-muted-foreground text-pretty">
          Share what you know so far. BriefReady will ask focused questions about decisions that are still open.
        </p>
      </header>

      <ProjectWorkflowProgress activeStep={1} />

      <form
        onSubmit={submit}
        className="relative overflow-hidden rounded-2xl border border-border bg-card"
      >
        <div className="h-1 bg-primary" />

        <AnimatePresence mode="wait">
          {busy ? (
            <ProjectAnalysisStepper activeStep={analysisStep} />
          ) : (
            <motion.div
              key="form-body"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex flex-col gap-3.5 p-4 md:p-5"
            >
              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground/80">
                  <FileText className="size-3.5 text-primary" aria-hidden="true" />
                  Quick-fill a sample client request:
                </legend>
                <div className="grid gap-2.5 md:grid-cols-3">
                  {SAMPLE_REQUESTS.map((sample) => (
                    <button
                      key={sample.title}
                      type="button"
                      onClick={() => setText(sample.text)}
                      className={cn(
                        'rounded-xl border border-border bg-background p-3 text-left transition-colors hover:border-brand/50 hover:bg-secondary/50',
                        text === sample.text && 'border-brand bg-secondary/70',
                      )}
                    >
                      <span className="block text-xs font-semibold">{sample.title}</span>
                      <span className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground">{sample.text}</span>
                    </button>
                  ))}
                </div>
              </fieldset>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="description" className="text-xs font-semibold">Project description</label>
                  <span className="rounded bg-white/80 px-2 py-0.5 text-[11px] tabular-nums text-foreground/80" aria-live="polite">
                    {text.length} characters
                  </span>
                </div>
                <textarea
                  id="description"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  rows={5}
                  maxLength={20000}
                  placeholder="For example: I need an ecommerce website for my clothing business..."
                  className="w-full resize-y rounded-xl border bg-white/80 p-3 text-sm leading-relaxed outline-none backdrop-blur-xs transition-shadow placeholder:text-muted-foreground focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <p className="flex items-start gap-2 rounded-xl border border-brand/25 bg-secondary/60 p-2.5 text-xs text-foreground/90 backdrop-blur-xs">
                <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                You do not need to have every detail figured out. Your answers will refine the project requirements.
              </p>

              {/* Multi-Modal Project Input Bar */}
              <div className="rounded-xl border border-border/80 bg-white/75 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">Optional Multi-Modal Context</span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'structured', label: 'Goals & Audience', icon: FileText },
                      { id: 'voice', label: 'Voice Input', icon: Mic },
                      { id: 'website', label: 'Reference URLs', icon: Globe },
                      { id: 'images', label: 'Images / Wireframes', icon: ImagePlus },
                      { id: 'documents', label: 'Documents', icon: FileUp },
                    ].map((tab) => {
                      const TabIcon = tab.icon
                      const active = inputTab === tab.id
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setInputTab(active ? 'none' : (tab.id as typeof inputTab))}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition',
                            active ? 'border-brand bg-brand text-brand-foreground' : 'bg-white text-foreground hover:bg-secondary',
                          )}
                        >
                          <TabIcon className="size-3" aria-hidden="true" />
                          {tab.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {multimodalError ? (
                  <p role="alert" className="mt-2 text-xs text-destructive">{multimodalError}</p>
                ) : null}

                {inputTab === 'structured' && (
                  <div className="mt-3 grid gap-2.5 md:grid-cols-2">
                    <textarea
                      rows={2}
                      value={structured.objectives ?? ''}
                      onChange={(e) => setStructured((p) => ({ ...p, objectives: e.target.value }))}
                      placeholder="Project objectives..."
                      className="rounded-lg border bg-white p-2 text-xs"
                    />
                    <textarea
                      rows={2}
                      value={structured.expected_functionalities ?? ''}
                      onChange={(e) => setStructured((p) => ({ ...p, expected_functionalities: e.target.value }))}
                      placeholder="Expected functionalities..."
                      className="rounded-lg border bg-white p-2 text-xs"
                    />
                    <input
                      type="text"
                      value={structured.target_audience ?? ''}
                      onChange={(e) => setStructured((p) => ({ ...p, target_audience: e.target.value }))}
                      placeholder="Target audience..."
                      className="h-9 rounded-lg border bg-white px-2.5 text-xs"
                    />
                    <input
                      type="text"
                      value={structured.business_requirements ?? ''}
                      onChange={(e) => setStructured((p) => ({ ...p, business_requirements: e.target.value }))}
                      placeholder="Business requirements or constraints..."
                      className="h-9 rounded-lg border bg-white px-2.5 text-xs"
                    />
                  </div>
                )}

                {inputTab === 'voice' && (
                  <div className="mt-3 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant={recording ? 'destructive' : 'default'}
                        size="sm"
                        onClick={() => void handleToggleVoiceRecording()}
                      >
                        {recording ? <Square className="size-3" aria-hidden="true" /> : <Mic className="size-3.5" aria-hidden="true" />}
                        {recording ? 'Stop Recording' : 'Record Voice Note'}
                      </Button>
                      <label className="cursor-pointer rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold hover:bg-secondary">
                        Upload Audio (.mp3/.wav/.webm)
                        <input
                          type="file"
                          accept="audio/mpeg,audio/mp3,audio/wav,audio/webm,audio/mp4,.mp3,.wav,.webm,.m4a"
                          className="sr-only"
                          onChange={(e) => void handleFileUpload(e.target.files, 'audio')}
                        />
                      </label>
                      {uploadingFile && <span className="text-xs text-muted-foreground">Processing audio…</span>}
                    </div>
                    <textarea
                      rows={3}
                      value={voiceTranscript}
                      onChange={(e) => setVoiceTranscript(e.target.value)}
                      placeholder="Editable voice transcript appears here (or paste/edit spoken notes)..."
                      className="w-full rounded-lg border bg-white p-2.5 text-xs"
                    />
                  </div>
                )}

                {inputTab === 'website' && (
                  <div className="mt-3 space-y-2.5">
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={refUrlInput}
                        onChange={(e) => setRefUrlInput(e.target.value)}
                        placeholder="https://example.com"
                        className="h-9 flex-1 rounded-lg border bg-white px-3 text-xs"
                      />
                      <StatefulButton
                        type="button"
                        size="sm"
                        state={analyzingUrl ? 'loading' : 'idle'}
                        loadingText="Analyzing"
                        disabled={analyzingUrl || !refUrlInput.trim()}
                        onClick={() => void handleAnalyzeUrl()}
                      >
                        Analyze URL
                      </StatefulButton>
                    </div>
                    {websiteRefs.map((ref, idx) => (
                      <div key={`${ref.url}-${idx}`} className="flex items-start justify-between gap-2 rounded-lg border bg-white p-2.5 text-[11px]">
                        <div>
                          <p className="font-semibold text-foreground">{ref.title || ref.url}</p>
                          <p className="text-muted-foreground">{ref.visual_direction}</p>
                          {ref.color_palette.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {ref.color_palette.map((c) => (
                                <span key={c} className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5">
                                  <span className="size-2.5 rounded-full border" style={{ backgroundColor: c }} />
                                  {c}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="Remove website reference"
                          onClick={() => setWebsiteRefs((p) => p.filter((_, i) => i !== idx))}
                          className="text-destructive"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                {inputTab === 'images' && (
                  <div className="mt-3 space-y-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold hover:bg-secondary">
                      <ImagePlus className="size-3.5 text-brand" aria-hidden="true" />
                      Upload Wireframes / Screenshots (PNG, JPG, WEBP · max 5 MB)
                      <input
                        type="file"
                        multiple
                        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                        className="sr-only"
                        onChange={(e) => void handleFileUpload(e.target.files, 'image')}
                      />
                    </label>
                  </div>
                )}

                {inputTab === 'documents' && (
                  <div className="mt-3 space-y-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold hover:bg-secondary">
                      <FileUp className="size-3.5 text-brand" aria-hidden="true" />
                      Upload Specification Documents (PDF, DOCX, TXT, CSV · max 5 MB)
                      <input
                        type="file"
                        multiple
                        accept=".pdf,.docx,.txt,.csv,application/pdf,text/plain,text/csv"
                        className="sr-only"
                        onChange={(e) => void handleFileUpload(e.target.files, 'document')}
                      />
                    </label>
                  </div>
                )}

                {uploadedFiles.length > 0 && (
                  <div className="mt-3 space-y-1.5 border-t pt-2.5">
                    <p className="text-[11px] font-semibold text-muted-foreground">
                      Attached files ({uploadedFiles.length})
                    </p>
                    {uploadedFiles.map((f) => (
                      <div key={f.file_id} className="flex items-center justify-between gap-2 rounded-lg border bg-white px-2.5 py-1.5 text-[11px]">
                        <span className="truncate font-medium text-foreground">
                          [{f.category}] {f.filename} · {f.extraction_status}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Remove ${f.filename}`}
                          onClick={() => setUploadedFiles((p) => p.filter((x) => x.file_id !== f.file_id))}
                          className="text-destructive"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {error && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                  <p className="min-w-0 flex-1">{error}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void runSubmission()}
                    disabled={tooShort || busy}
                    className="border-destructive/30 text-destructive hover:bg-destructive/10"
                  >
                    Retry analysis
                  </Button>
                </div>
              )}

              <div className="flex flex-col-reverse gap-2.5 border-t pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => { setText(''); setError('') }}
                  disabled={!text}
                >
                  <Eraser className="size-4 shrink-0" aria-hidden="true" /> Clear input
                </Button>
                <StatefulButton
                  type="submit"
                  state={busy ? 'loading' : error ? 'error' : 'idle'}
                  loadingText="Analyzing"
                  errorText="Start AI clarification"
                  disabled={tooShort || busy}
                >
                  Start AI clarification
                </StatefulButton>
              </div>
              {tooShort && text.length > 0 && (
                <p className="-mt-1 text-right text-xs text-muted-foreground">Add at least 20 characters to continue.</p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </form>
    </div>
  )
}
