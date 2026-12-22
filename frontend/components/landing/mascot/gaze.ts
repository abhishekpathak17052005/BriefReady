export interface GazeTarget {
  /** Normalized horizontal aim in [-1, 1] */
  x: number
  /** Normalized vertical aim in [-1, 1] */
  y: number
}

export interface CharacterPose {
  headX: number
  headY: number
  headRotate: number
  eyeX: number
  eyeY: number
  browY: number
  hairX: number
  hairY: number
  bodyX: number
  bodyY: number
}

export interface BlinkState {
  isBlinking: boolean
  scaleY: number
  nextBlinkAt: number
  blinkEndAt: number
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/**
 * Computes normalized [-1, 1] gaze aim from an element's bounding box toward a viewport point.
 */
export function aim(
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  pointerX: number,
  pointerY: number,
  maxRadius = 420
): GazeTarget {
  const cx = rect.left + rect.width * 0.5
  const cy = rect.top + rect.height * 0.36
  const dx = pointerX - cx
  const dy = pointerY - cy
  return {
    x: clamp(dx / maxRadius, -1, 1),
    y: clamp(dy / maxRadius, -1, 1),
  }
}

/**
 * Frame-rate independent exponential smoothing toward a target value.
 */
export function approach(current: number, target: number, dtSeconds: number, speed = 8): number {
  const factor = 1 - Math.exp(-speed * clamp(dtSeconds, 0, 0.1))
  return current + (target - current) * factor
}

/**
 * Maps normalized gaze aim [-1, 1] to SVG transform offsets for head, eyes, hair/beanie, and torso.
 */
export function pose(gaze: GazeTarget, swayOffset = 0): CharacterPose {
  const x = clamp(gaze.x, -1, 1)
  const y = clamp(gaze.y, -1, 1)
  return {
    headX: x * 7 + swayOffset * 1.4,
    headY: y * 5 + Math.abs(swayOffset) * 0.6,
    headRotate: x * 3.2 + swayOffset * 0.8,
    eyeX: x * 9.5,
    eyeY: y * 6.5,
    browY: y * 2.4 - Math.abs(x) * 0.6,
    hairX: x * 9.2 + swayOffset * 1.9,
    hairY: y * 6.2,
    bodyX: x * 3.4,
    bodyY: y * 2.2,
  }
}

/**
 * Advances blink state machine using monotonic timestamps (ms).
 */
export function blink(state: BlinkState, nowMs: number, seedOffset = 0): BlinkState {
  if (!state.isBlinking) {
    if (nowMs >= state.nextBlinkAt) {
      return {
        isBlinking: true,
        scaleY: 0.08,
        nextBlinkAt: state.nextBlinkAt,
        blinkEndAt: nowMs + 135,
      }
    }
    return state
  }

  if (nowMs >= state.blinkEndAt) {
    const jitter = 2600 + ((Math.sin(nowMs * 0.017 + seedOffset) + 1) * 0.5) * 2400
    return {
      isBlinking: false,
      scaleY: 1,
      nextBlinkAt: nowMs + jitter,
      blinkEndAt: 0,
    }
  }

  const progress = 1 - (state.blinkEndAt - nowMs) / 135
  const curve = Math.abs(progress - 0.5) * 2
  return {
    ...state,
    scaleY: clamp(0.08 + curve * 0.92, 0.08, 1),
  }
}
