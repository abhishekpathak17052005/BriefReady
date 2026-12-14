import { LogoMark } from '@/components/brand/logo'
import './page-loader.css'

export function PageLoader({ message = 'Loading page…' }: { message?: string }) {
  return (
    <div className="page-loader">
      <div className="page-loader__card">
        <div className="page-loader__emblem" aria-hidden="true">
          <span className="page-loader__ring" />
          <span className="page-loader__tile">
            <LogoMark className="h-10 w-12" />
          </span>
        </div>
        <p className="text-xl font-bold tracking-tight text-primary">BriefReady</p>
        <p role="status" className="mt-1.5 text-sm text-muted-foreground">{message}</p>
      </div>
    </div>
  )
}
