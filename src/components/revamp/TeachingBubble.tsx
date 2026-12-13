import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BUBBLES, INTRO_SEQUENCE, type BubbleDef, type BubbleId } from './teachingBubbles'
import { BUBBLES_RESET_EVENT, BubbleContext, readSeenBubbles as readSeen, writeSeenBubbles as writeSeen } from './bubbleContext'

// Teaching bubbles: small, non-blocking callouts that point at a real part of the UI.
// The intro runs once on Today; contextual bubbles appear the first time a feature shows up.

const BUBBLE_WIDTH = 320
const GAP = 14
const MARGIN = 12

/** Renders **bold** and _italic_ markers from the bubble copy */
function richText(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|_[^_]+_)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) return <b key={i}>{part.slice(2, -2)}</b>
    if (part.length > 2 && part.startsWith('_') && part.endsWith('_')) return <i key={i}>{part.slice(1, -1)}</i>
    return part
  })
}

const findTarget = (selector: string): HTMLElement | null => {
  const el = document.querySelector<HTMLElement>(selector)
  if (!el) return null
  const rect = el.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0 ? el : null
}

interface ProviderProps {
  userId: string
  /** False while another overlay (such as the onboarding tour) is open */
  enabled: boolean
  children: ReactNode
}

export function TeachingBubbleProvider({ userId, enabled, children }: ProviderProps) {
  const [seen, setSeen] = useState<Set<string>>(() => readSeen(userId))
  const [activeId, setActiveId] = useState<BubbleId | null>(null)
  const [introMode, setIntroMode] = useState(false)
  const pending = useRef<BubbleId[]>([])

  useEffect(() => {
    setSeen(readSeen(userId))
    setActiveId(null)
  }, [userId])

  useEffect(() => {
    const onReset = () => {
      setSeen(new Set())
      setActiveId(null)
      pending.current = []
    }
    window.addEventListener(BUBBLES_RESET_EVENT, onReset)
    return () => window.removeEventListener(BUBBLES_RESET_EVENT, onReset)
  }, [])

  const markSeen = useCallback((ids: BubbleId[]) => {
    setSeen(prev => {
      const next = new Set(prev)
      ids.forEach(id => next.add(id))
      writeSeen(userId, next)
      return next
    })
  }, [userId])

  // Start (or continue) the intro whenever nothing is showing
  useEffect(() => {
    if (!enabled || activeId) return
    const nextIntro = INTRO_SEQUENCE.find(id => !seen.has(id))
    let timer = 0
    let attempts = 0
    const tryShow = () => {
      if (nextIntro) {
        if (findTarget(BUBBLES[nextIntro].target)) {
          setIntroMode(true)
          setActiveId(nextIntro)
          return
        }
        // Target missing (e.g. a section not shown for this user): skip it after a short wait
        if (++attempts > 6) {
          markSeen([nextIntro])
          return
        }
      } else {
        const queued = pending.current.find(id => !seen.has(id) && findTarget(BUBBLES[id].target))
        if (queued) {
          pending.current = pending.current.filter(id => id !== queued)
          setIntroMode(false)
          setActiveId(queued)
          return
        }
        if (pending.current.length === 0 || ++attempts > 10) return
      }
      timer = window.setTimeout(tryShow, 400)
    }
    timer = window.setTimeout(tryShow, 600)
    return () => window.clearTimeout(timer)
  }, [enabled, activeId, seen, markSeen])

  const request = useCallback((id: BubbleId) => {
    if (seen.has(id) || pending.current.includes(id) || activeId === id) return
    pending.current = [...pending.current, id]
    // Nudge the effect above to look again
    setSeen(prev => new Set(prev))
  }, [seen, activeId])

  const close = useCallback((skipIntro: boolean) => {
    if (!activeId) return
    const ids: BubbleId[] = skipIntro ? [...INTRO_SEQUENCE] : [activeId]
    markSeen(ids)
    setActiveId(null)
  }, [activeId, markSeen])

  const value = useMemo(() => ({ request, activeId }), [request, activeId])
  const introIndex = activeId && introMode ? INTRO_SEQUENCE.indexOf(activeId) : -1

  return (
    <BubbleContext.Provider value={value}>
      {children}
      {enabled && activeId && (
        <TeachingBubble
          key={activeId}
          id={activeId}
          step={introIndex >= 0 ? { index: introIndex, total: INTRO_SEQUENCE.length } : undefined}
          onNext={() => close(false)}
          onSkip={() => close(true)}
        />
      )}
    </BubbleContext.Provider>
  )
}

interface BubbleProps {
  id: BubbleId
  step?: { index: number; total: number }
  onNext: () => void
  onSkip: () => void
}

interface Position {
  top: number
  left: number
  placement: 'top' | 'bottom'
  beakLeft: number
  ring: { top: number; left: number; width: number; height: number }
}

function TeachingBubble({ id, step, onNext, onSkip }: BubbleProps) {
  const def: BubbleDef = BUBBLES[id]
  const bubbleRef = useRef<HTMLDivElement>(null)
  const primaryRef = useRef<HTMLButtonElement>(null)
  const [position, setPosition] = useState<Position | null>(null)

  const measure = useCallback(() => {
    const target = findTarget(def.target)
    const bubble = bubbleRef.current
    if (!target || !bubble) return
    const rect = target.getBoundingClientRect()
    const vw = window.innerWidth
    // On mobile the tab bar is fixed to the bottom; keep bubbles above it (unless pointing at a tab)
    const nav = document.querySelector('.dashboard-navigation')
    const navTop = nav && !nav.contains(target) && getComputedStyle(nav).position === 'fixed' ? nav.getBoundingClientRect().top : Infinity
    const vh = navTop > window.innerHeight / 2 ? Math.min(window.innerHeight, navTop) : window.innerHeight
    const width = Math.min(BUBBLE_WIDTH, vw - MARGIN * 2)
    const height = bubble.offsetHeight
    // Hide while the target is scrolled out of view; reappear when it comes back
    if (rect.bottom < 0 || rect.top > vh) {
      setPosition(null)
      return
    }
    const below = vh - rect.bottom
    const placement: Position['placement'] =
      def.placement === 'top' || (def.placement !== 'bottom' && below < height + GAP + MARGIN && rect.top > below) ? 'top' : 'bottom'
    const anchorX = rect.left + Math.min(rect.width / 2, 160)
    const left = Math.max(MARGIN, Math.min(anchorX - width / 2, vw - width - MARGIN))
    const rawTop = placement === 'bottom' ? rect.bottom + GAP : rect.top - height - GAP
    const top = Math.max(MARGIN, Math.min(rawTop, vh - height - MARGIN))
    setPosition({
      top,
      left,
      placement,
      beakLeft: Math.max(18, Math.min(anchorX - left, width - 18)),
      ring: { top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12 },
    })
  }, [def])

  useLayoutEffect(() => {
    const target = findTarget(def.target)
    if (target && !target.closest('.dashboard-navigation')) {
      const rect = target.getBoundingClientRect()
      if (rect.top < 80 || rect.bottom > window.innerHeight - 120) target.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
    measure()
    const frame = requestAnimationFrame(measure)
    const timer = window.setTimeout(measure, 450)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [def, measure])

  useEffect(() => {
    primaryRef.current?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onNext()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onNext])

  const isLast = step ? step.index === step.total - 1 : true

  return createPortal(
    <>
      {position && (
        <div
          className="tb-ring"
          aria-hidden="true"
          style={{ top: position.ring.top, left: position.ring.left, width: position.ring.width, height: position.ring.height }}
        />
      )}
      <div
        ref={bubbleRef}
        className={`teaching-bubble teaching-bubble--${position?.placement ?? 'bottom'}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby={`tb-title-${id}`}
        aria-describedby={`tb-body-${id}`}
        data-bubble-id={id}
        style={{
          top: position?.top ?? -9999,
          left: position?.left ?? -9999,
          width: Math.min(BUBBLE_WIDTH, window.innerWidth - MARGIN * 2),
          visibility: position ? 'visible' : 'hidden',
        }}
      >
        {position && <span className="teaching-bubble__beak" style={{ left: position.beakLeft }} aria-hidden="true" />}
        <div className="teaching-bubble__top">
          <span className="teaching-bubble__kicker">{step ? `Tip ${step.index + 1} of ${step.total}` : '💡 New here'}</span>
          <button type="button" className="teaching-bubble__close" onClick={onNext} aria-label="Dismiss tip">×</button>
        </div>
        <h3 id={`tb-title-${id}`} className="teaching-bubble__title">{def.title}</h3>
        <div id={`tb-body-${id}`} className="teaching-bubble__body">{richText(def.body)}</div>
        <div className="teaching-bubble__actions">
          {step && !isLast && (
            <button type="button" className="teaching-bubble__secondary" onClick={onSkip}>Skip tips</button>
          )}
          <button ref={primaryRef} type="button" className="teaching-bubble__primary" onClick={onNext}>
            {step && !isLast ? 'Next' : 'Got it'}
          </button>
        </div>
      </div>
    </>,
    document.body
  )
}
