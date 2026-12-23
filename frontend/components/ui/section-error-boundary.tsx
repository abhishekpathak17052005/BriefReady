import { Component, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  fallback?: string
}

interface State {
  hasError: boolean
  errorMessage: string
}

export class SectionErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, errorMessage: '' }
  }

  static getDerivedStateFromError(error: unknown): State {
    const message = error instanceof Error ? error.message : 'An unexpected error occurred.'
    return { hasError: true, errorMessage: message }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="rounded-xl border border-destructive bg-destructive-soft px-4 py-3 text-sm text-destructive"
        >
          {this.props.fallback ?? this.state.errorMessage}
        </div>
      )
    }

    return this.props.children
  }
}

export default SectionErrorBoundary
