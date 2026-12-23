'use client'

import { useId } from 'react'
import type { MascotRigRefs } from './use-gaze'

const CLIENT_PALETTE = {
  skin: '#F1C6A8',
  skinShadow: '#DFA886',
  hair: '#3B2820',
  hairHighlight: '#563D32',
  cheek: '#E89B84',
} as const

const FREELANCER_PALETTE = {
  skin: '#C88E68',
  skinShadow: '#AE7551',
  hair: '#1D1816',
  hairHighlight: '#352C28',
  cheek: '#B8765B',
} as const

interface MascotProps {
  variant: 'client' | 'freelancer'
  rigRefs: React.MutableRefObject<MascotRigRefs>
  isSpeaking: boolean
  onSpeak: () => void
}

export function Mascot({ variant, rigRefs, isSpeaking, onSpeak }: MascotProps) {
  const rawId = useId()
  const uid = rawId.replace(/:/g, '')
  const isClient = variant === 'client'
  const palette = isClient ? CLIENT_PALETTE : FREELANCER_PALETTE

  const faceClipId = `${uid}-face-clip`
  const shadowGradId = `${uid}-shadow-grad`
  const cardShadowId = `${uid}-soft-shadow`

  const buttonLabel = isClient ? 'Hear the client' : 'Hear the freelancer'

  return (
    <button
      type="button"
      onClick={onSpeak}
      aria-label={buttonLabel}
      aria-pressed={isSpeaking}
      className="group relative block w-full max-w-[230px] cursor-pointer rounded-3xl text-left transition-transform duration-200 ease-out hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background sm:max-w-[260px] lg:max-w-[290px]"
    >
      <svg
        ref={(el) => {
          rigRefs.current.root = el
        }}
        viewBox="0 0 600 720"
        role="img"
        aria-hidden="true"
        className="h-auto w-full select-none overflow-visible"
      >
        <defs>
          <clipPath id={faceClipId}>
            <rect x="176" y="138" width="248" height="278" rx="116" />
          </clipPath>
          <linearGradient id={shadowGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.10" />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
          </linearGradient>
          <filter id={cardShadowId} x="-12%" y="-12%" width="124%" height="124%">
            <feDropShadow dx="0" dy="8" stdDeviation="10" floodColor="var(--foreground)" floodOpacity="0.12" />
          </filter>
        </defs>

        {/* Ground contact shadow */}
        <ellipse
          cx="300"
          cy="684"
          rx="185"
          ry="22"
          fill={`url(#${shadowGradId})`}
        />

        {/* Torso / Shoulders */}
        <g
          ref={(el) => {
            rigRefs.current.body = el
          }}
          style={{ transformOrigin: '300px 580px', willChange: 'transform' }}
        >
          {isClient ? (
            <>
              {/* Slate collared shirt */}
              <path
                d="M114 680 C118 525, 178 446, 300 446 C422 446, 482 525, 486 680 Z"
                fill="var(--secondary)"
                stroke="var(--foreground)"
                strokeWidth="7"
                strokeLinejoin="round"
              />
              {/* Shirt placket */}
              <path
                d="M300 486 L300 676"
                stroke="var(--primary)"
                strokeWidth="5"
                strokeLinecap="round"
                opacity="0.45"
              />
              <circle cx="300" cy="542" r="5" fill="var(--primary)" opacity="0.65" />
              <circle cx="300" cy="596" r="5" fill="var(--primary)" opacity="0.65" />
              {/* Collar */}
              <path
                d="M236 452 L288 518 L240 532 Z"
                fill="var(--background)"
                stroke="var(--foreground)"
                strokeWidth="6"
                strokeLinejoin="round"
              />
              <path
                d="M364 452 L312 518 L360 532 Z"
                fill="var(--background)"
                stroke="var(--foreground)"
                strokeWidth="6"
                strokeLinejoin="round"
              />
            </>
          ) : (
            <>
              {/* Freelancer primary green top */}
              <path
                d="M112 680 C118 522, 178 444, 300 444 C422 444, 482 522, 488 680 Z"
                fill="var(--primary)"
                stroke="var(--foreground)"
                strokeWidth="7"
                strokeLinejoin="round"
              />
              {/* Crewneck rib */}
              <path
                d="M232 454 Q300 502 368 454"
                fill="none"
                stroke="var(--secondary)"
                strokeWidth="10"
                strokeLinecap="round"
                opacity="0.88"
              />
              {/* Right sleeve + cuff tag with "B" */}
              <path
                d="M420 534 L492 618 L442 646 L388 584"
                fill="var(--primary)"
                stroke="var(--foreground)"
                strokeWidth="7"
                strokeLinejoin="round"
              />
              <rect
                x="442"
                y="594"
                width="44"
                height="34"
                rx="8"
                transform="rotate(-18 464 611)"
                fill="var(--background)"
                stroke="var(--foreground)"
                strokeWidth="4.5"
              />
              <text
                x="464"
                y="618"
                textAnchor="middle"
                fontSize="20"
                fontWeight="700"
                fill="var(--primary)"
                transform="rotate(-18 464 611)"
                style={{ fontFamily: 'var(--font-sans)' }}
              >
                B
              </text>
            </>
          )}

          {/* Neck */}
          <rect
            x="264"
            y="392"
            width="72"
            height="74"
            rx="30"
            fill={palette.skinShadow}
            stroke="var(--foreground)"
            strokeWidth="7"
          />
        </g>

        {/* Head group */}
        <g
          ref={(el) => {
            rigRefs.current.head = el
          }}
          style={{ transformOrigin: '300px 300px', willChange: 'transform' }}
        >
          {/* Back hair layer for client */}
          {isClient && (
            <path
              d="M164 252 C158 148, 224 98, 300 98 C376 98, 442 148, 436 252 L438 320 C414 316, 404 282, 402 246 L198 246 C196 282, 186 316, 162 320 Z"
              fill={palette.hair}
              stroke="var(--foreground)"
              strokeWidth="7"
              strokeLinejoin="round"
            />
          )}

          {/* Ears */}
          <circle
            cx="176"
            cy="288"
            r="26"
            fill={palette.skinShadow}
            stroke="var(--foreground)"
            strokeWidth="7"
          />
          <circle
            cx="424"
            cy="288"
            r="26"
            fill={palette.skinShadow}
            stroke="var(--foreground)"
            strokeWidth="7"
          />

          {/* Face base */}
          <rect
            x="176"
            y="138"
            width="248"
            height="278"
            rx="116"
            fill={palette.skin}
            stroke="var(--foreground)"
            strokeWidth="7"
          />

          {/* Subtle cheek blush */}
          <ellipse cx="222" cy="316" rx="18" ry="10" fill={palette.cheek} opacity="0.4" />
          <ellipse cx="378" cy="316" rx="18" ry="10" fill={palette.cheek} opacity="0.4" />

          {/* Nose */}
          <path
            d={isClient ? 'M298 274 Q312 296 296 308' : 'M300 272 Q286 296 302 310'}
            fill="none"
            stroke="var(--foreground)"
            strokeWidth="6"
            strokeLinecap="round"
          />

          {/* Mouth — subtle open smile when speaking */}
          {isSpeaking ? (
            <path
              d="M270 342 Q300 370 330 342 Z"
              fill="var(--foreground)"
              stroke="var(--foreground)"
              strokeWidth="4"
              strokeLinejoin="round"
            />
          ) : (
            <path
              d={isClient ? 'M272 344 Q300 362 328 344' : 'M276 346 Q302 360 328 342'}
              fill="none"
              stroke="var(--foreground)"
              strokeWidth="6.5"
              strokeLinecap="round"
            />
          )}

          {/* Eyebrows */}
          <g
            ref={(el) => {
              rigRefs.current.brows = el
            }}
            style={{ willChange: 'transform' }}
          >
            <path
              d="M214 226 Q244 214 268 224"
              fill="none"
              stroke={palette.hair}
              strokeWidth="8"
              strokeLinecap="round"
            />
            <path
              d="M332 224 Q356 214 386 226"
              fill="none"
              stroke={palette.hair}
              strokeWidth="8"
              strokeLinecap="round"
            />
          </g>

          {/* Eyes + eyelids */}
          <g clipPath={`url(#${faceClipId})`}>
            <g
              ref={(el) => {
                rigRefs.current.eyes = el
              }}
              style={{ willChange: 'transform' }}
            >
              {/* Left eye */}
              <g
                ref={(el) => {
                  rigRefs.current.leftLid = el
                }}
                style={{ transformOrigin: '246px 264px', willChange: 'transform' }}
              >
                <ellipse cx="246" cy="264" rx="16" ry="18" fill="var(--background)" />
                <circle cx="248" cy="265" r="10.5" fill="var(--foreground)" />
                <circle cx="252" cy="260" r="3.5" fill="var(--background)" />
              </g>
              {/* Right eye */}
              <g
                ref={(el) => {
                  rigRefs.current.rightLid = el
                }}
                style={{ transformOrigin: '354px 264px', willChange: 'transform' }}
              >
                <ellipse cx="354" cy="264" rx="16" ry="18" fill="var(--background)" />
                <circle cx="356" cy="265" r="10.5" fill="var(--foreground)" />
                <circle cx="360" cy="260" r="3.5" fill="var(--background)" />
              </g>
            </g>
          </g>

          {/* Client round glasses on face layer */}
          {isClient && (
            <g stroke="var(--foreground)" strokeWidth="5.5" fill="none">
              <circle cx="246" cy="265" r="34" />
              <circle cx="354" cy="265" r="34" />
              <path d="M280 264 Q300 256 320 264" strokeLinecap="round" />
              <path d="M180 260 L212 263" strokeLinecap="round" />
              <path d="M388 263 L420 260" strokeLinecap="round" />
            </g>
          )}

          {/* Parallax hair (client) or beanie (freelancer) */}
          <g
            ref={(el) => {
              rigRefs.current.hair = el
            }}
            style={{ willChange: 'transform' }}
          >
            {isClient ? (
              <>
                <path
                  d="M174 206 C178 124, 240 94, 314 100 C376 104, 422 140, 426 204 C394 172, 352 168, 310 176 C264 184, 224 174, 174 206 Z"
                  fill={palette.hair}
                  stroke="var(--foreground)"
                  strokeWidth="7"
                  strokeLinejoin="round"
                />
                <path
                  d="M222 146 Q278 122 344 134"
                  fill="none"
                  stroke={palette.hairHighlight}
                  strokeWidth="6"
                  strokeLinecap="round"
                />
              </>
            ) : (
              <>
                {/* Freelancer beanie in --foreground */}
                <path
                  d="M168 202 C172 110, 232 66, 300 66 C368 66, 428 110, 432 202 Z"
                  fill="var(--foreground)"
                  stroke="var(--foreground)"
                  strokeWidth="7"
                  strokeLinejoin="round"
                />
                {/* Ribbed beanie cuff */}
                <rect
                  x="162"
                  y="168"
                  width="276"
                  height="48"
                  rx="24"
                  fill="var(--foreground)"
                  stroke="var(--background)"
                  strokeWidth="4"
                  strokeOpacity="0.18"
                />
                <path
                  d="M214 174 L214 210 M256 174 L256 210 M300 174 L300 210 M344 174 L344 210 M386 174 L386 210"
                  stroke="var(--background)"
                  strokeWidth="3.5"
                  strokeOpacity="0.22"
                  strokeLinecap="round"
                />
                {/* Small top pom/seam */}
                <circle cx="300" cy="62" r="14" fill="var(--primary)" stroke="var(--foreground)" strokeWidth="5" />
              </>
            )}
          </g>
        </g>

        {/* Foreground prop */}
        {isClient ? (
          <g filter={`url(#${cardShadowId})`}>
            {/* Small note with scribbled lines */}
            <rect
              x="164"
              y="558"
              width="148"
              height="112"
              rx="14"
              transform="rotate(-7 238 614)"
              fill="var(--background)"
              stroke="var(--foreground)"
              strokeWidth="6"
            />
            <path
              d="M190 594 L276 584 M194 618 L266 609 M198 642 L248 636"
              stroke="var(--primary)"
              strokeWidth="5"
              strokeLinecap="round"
              opacity="0.72"
            />
            {/* Hand holding note */}
            <circle
              cx="176"
              cy="626"
              r="22"
              fill={palette.skin}
              stroke="var(--foreground)"
              strokeWidth="6"
            />
          </g>
        ) : (
          <g filter={`url(#${cardShadowId})`}>
            {/* Laptop edge at bottom of frame */}
            <path
              d="M148 564 L412 564 C426 564, 434 574, 438 588 L452 678 L126 678 L134 588 C136 574, 140 564, 148 564 Z"
              fill="var(--foreground)"
              stroke="var(--foreground)"
              strokeWidth="6"
              strokeLinejoin="round"
            />
            <rect
              x="164"
              y="584"
              width="252"
              height="74"
              rx="10"
              fill="var(--secondary)"
              opacity="0.16"
            />
            {/* BriefReady mark on laptop lid */}
            <circle cx="290" cy="622" r="14" fill="var(--sidebar-ring)" opacity="0.9" />
            <path
              d="M284 622 L288 626 L296 618"
              fill="none"
              stroke="var(--background)"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        )}
      </svg>

      {/* Subtle speaker indicator pill on hover/speaking */}
      <span
        className={`mt-1 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
          isSpeaking
            ? 'border-primary/30 bg-secondary text-primary'
            : 'border-border bg-card/90 text-muted-foreground group-hover:border-primary/30 group-hover:text-foreground'
        }`}
      >
        <span
          className={`size-1.5 rounded-full ${
            isSpeaking ? 'bg-brand' : 'bg-muted-foreground/50 group-hover:bg-primary'
          }`}
        />
        {isClient ? 'Client' : 'Freelancer'}
      </span>
    </button>
  )
}
