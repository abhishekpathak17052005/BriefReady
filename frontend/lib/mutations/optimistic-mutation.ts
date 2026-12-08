import type { MutationStatus } from '@/components/ui/mutation-feedback'

export interface OptimisticMutationOptions<TSnapshot, TResult> {
  /** Unique key used to prevent duplicate concurrent submissions of the same action. */
  dedupeKey: string
  /** Logical channel for monotonic sequencing (older failures won't overwrite newer successes). */
  channel: string
  /** Capture the current state before applying the optimistic update. */
  getSnapshot: () => TSnapshot
  /** Apply immediate optimistic state to the UI. */
  applyOptimistic: (snapshot: TSnapshot) => void
  /** Perform the authoritative backend API request. */
  mutationFn: () => Promise<TResult>
  /** Reconcile the UI with the authoritative server response. */
  reconcile: (result: TResult, snapshot: TSnapshot) => void
  /** Restore the previous state if the request fails (and no newer mutation superseded it). */
  rollback: (snapshot: TSnapshot, error: unknown) => void
  /** Optional status callback for compact UI feedback. */
  onStatusChange?: (status: MutationStatus, message?: string) => void
  /** Optional custom messages. */
  messages?: {
    pending?: string
    saved?: string
    failed?: (error: unknown) => string
  }
}

export interface OptimisticMutationOutcome<TResult> {
  ok: boolean
  skipped?: boolean
  data?: TResult
  error?: unknown
}

export class OptimisticMutationCoordinator {
  private readonly inFlight = new Set<string>()
  private readonly sequences = new Map<string, number>()

  isPending(dedupeKey: string): boolean {
    return this.inFlight.has(dedupeKey)
  }

  latestSequence(channel: string): number {
    return this.sequences.get(channel) ?? 0
  }

  async run<TSnapshot, TResult>(
    options: OptimisticMutationOptions<TSnapshot, TResult>,
  ): Promise<OptimisticMutationOutcome<TResult>> {
    const {
      dedupeKey,
      channel,
      getSnapshot,
      applyOptimistic,
      mutationFn,
      reconcile,
      rollback,
      onStatusChange,
      messages,
    } = options

    if (this.inFlight.has(dedupeKey)) {
      return { ok: false, skipped: true }
    }

    this.inFlight.add(dedupeKey)
    const seq = (this.sequences.get(channel) ?? 0) + 1
    this.sequences.set(channel, seq)

    const snapshot = getSnapshot()
    applyOptimistic(snapshot)
    onStatusChange?.('saving', messages?.pending ?? 'Saving changes…')

    try {
      const data = await mutationFn()
      if (this.sequences.get(channel) === seq) {
        reconcile(data, snapshot)
        onStatusChange?.('saved', messages?.saved ?? 'Changes saved')
      }
      return { ok: true, data }
    } catch (error) {
      if (this.sequences.get(channel) === seq) {
        rollback(snapshot, error)
        const errorText = messages?.failed
          ? messages.failed(error)
          : error instanceof Error
            ? error.message
            : 'Unable to save changes. Please retry.'
        onStatusChange?.('failed', errorText)
      }
      return { ok: false, error }
    } finally {
      this.inFlight.delete(dedupeKey)
    }
  }
}

export const sharedMutationCoordinator = new OptimisticMutationCoordinator()
