export function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-background font-sans antialiased">
      {children}
    </div>
  )
}
