'use client'

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

const DATA = [
  { step: 'Raw request', clarity: 31 },
  { step: 'Parsed', clarity: 48 },
  { step: 'Evidence linked', clarity: 62 },
  { step: 'Questions sent', clarity: 74 },
  { step: 'Answers in', clarity: 89 },
  { step: 'Approved', clarity: 96 },
]

export function ResultsChart() {
  return (
    <div className="h-64 w-full" role="img" aria-label="Average clarity score rises from 31 for a raw request to 96 once a brief is approved">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={DATA} margin={{ top: 10, right: 28, left: -18, bottom: 0 }}>
          <defs>
            <linearGradient id="clarityFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8fd3b5" stopOpacity={0.55} />
              <stop offset="100%" stopColor="#8fd3b5" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="rgba(255,255,255,0.1)" vertical={false} />
          <XAxis dataKey="step" tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 11 }} axisLine={false} tickLine={false} interval={0} />
          <YAxis domain={[0, 100]} tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip
            cursor={{ stroke: 'rgba(255,255,255,0.3)' }}
            contentStyle={{ borderRadius: 10, border: 'none', color: '#10231c' }}
            formatter={(v: number) => [`${v}/100`, 'Clarity']}
          />
          <Area type="monotone" dataKey="clarity" stroke="#8fd3b5" strokeWidth={3} fill="url(#clarityFill)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
