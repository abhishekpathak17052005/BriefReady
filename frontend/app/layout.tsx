import { MotionConfig } from 'framer-motion'

export function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="bg-background font-sans antialiased">{children}</div>
    </MotionConfig>
  )
}
