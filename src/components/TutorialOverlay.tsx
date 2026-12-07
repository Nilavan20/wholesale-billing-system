import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { subscribeTrainingEvents } from '../lib/trainingEvents';
import type { Screen } from '../types';
import type { TutorialStep } from '../data/tutorialSteps';
import { Icon } from './Icon';

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function rectsOverlap(
  a: { top: number; left: number; width: number; height: number },
  b: { top: number; left: number; width: number; height: number },
  pad = 8,
): boolean {
  return !(
    a.left + a.width + pad <= b.left ||
    b.left + b.width + pad <= a.left ||
    a.top + a.height + pad <= b.top ||
    b.top + b.height + pad <= a.top
  );
}

export function TutorialOverlay({
  steps,
  stepIndex,
  currentScreen,
  onNavigate,
  onPrev,
  onNext,
  onSkip,
  onFinish,
  busy = false,
}: {
  steps: TutorialStep[];
  stepIndex: number;
  currentScreen: Screen;
  onNavigate: (screen: Screen) => void;
  onPrev: () => void;
  onNext: () => void;
  onSkip: () => void;
  onFinish: () => void;
  busy?: boolean;
}) {
  const { lang, setLang } = useApp();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const onNextRef = useRef(onNext);
  onNextRef.current = onNext;
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [stepCompleted, setStepCompleted] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [popoverSize, setPopoverSize] = useState({ width: 350, height: 280 });
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  const step = steps[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;
  const requiresAction = step?.interactionType === 'action';
  const canProceed = !requiresAction || stepCompleted;

  // Reset completion & minimized state when moving between steps
  useEffect(() => {
    setStepCompleted(false);
    setMinimized(false);
  }, [stepIndex, step?.id]);

  // Navigate to the step's required screen automatically
  useEffect(() => {
    if (!step) return;
    if (currentScreen !== step.screen) {
      onNavigate(step.screen);
    }
  }, [step, currentScreen, onNavigate]);

  // Subscribe to real UI/API training events (never advance on failed forms or fake clicks)
  useEffect(() => {
    if (!step?.waitForEvent) return;
    let advanceTimer: number | undefined;
    const unsubscribe = subscribeTrainingEvents((eventName) => {
      if (eventName === step.waitForEvent) {
        setStepCompleted(true);
        setMinimized(false);
        if ((step.autoAdvanceOnEvent || step.interactionType === 'action') && !isLast) {
          if (advanceTimer) window.clearTimeout(advanceTimer);
          advanceTimer = window.setTimeout(
            () => {
              onNextRef.current();
            },
            step.autoAdvanceOnEvent ? 350 : 450,
          );
        }
      }
    });
    return () => {
      if (advanceTimer) window.clearTimeout(advanceTimer);
      unsubscribe();
    };
  }, [step?.id, step?.waitForEvent, step?.autoAdvanceOnEvent, step?.interactionType, isLast]);

  // Measure actual popover dimensions whenever content or step changes
  useLayoutEffect(() => {
    if (minimized || !popoverRef.current) return;
    const rect = popoverRef.current.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setPopoverSize((prev) =>
        Math.abs(prev.width - rect.width) > 2 || Math.abs(prev.height - rect.height) > 2
          ? { width: Math.ceil(rect.width), height: Math.ceil(rect.height) }
          : prev,
      );
    }
  }, [stepIndex, stepCompleted, minimized, lang, viewport]);

  // Continuously track target element position so spotlight & arrow stay aligned after async renders/scrolls
  useLayoutEffect(() => {
    if (!step) return;
    let cancelled = false;
    let scrolled = false;

    const measure = () => {
      if (cancelled) return;
      const el = document.querySelector(`[data-tour="${step.target}"]`) as HTMLElement | null;
      if (!el) {
        setTargetRect(null);
        return;
      }
      if (!scrolled && !step.dockCorner) {
        scrolled = true;
        try {
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        } catch {
          // ignore
        }
      }
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setTargetRect(null);
        return;
      }
      const next: TargetRect = {
        top: rect.top - 5,
        left: rect.left - 5,
        width: rect.width + 10,
        height: rect.height + 10,
      };
      setTargetRect((prev) =>
        prev &&
        Math.abs(prev.top - next.top) < 1 &&
        Math.abs(prev.left - next.left) < 1 &&
        Math.abs(prev.width - next.width) < 1 &&
        Math.abs(prev.height - next.height) < 1
          ? prev
          : next,
      );
    };

    measure();
    const pollId = window.setInterval(measure, 200);
    const onUpdate = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      measure();
    };
    window.addEventListener('resize', onUpdate);
    window.addEventListener('scroll', onUpdate, true);
    return () => {
      cancelled = true;
      window.clearInterval(pollId);
      window.removeEventListener('resize', onUpdate);
      window.removeEventListener('scroll', onUpdate, true);
    };
  }, [step, currentScreen]);

  if (!step) return null;

  if (minimized) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        style={{
          position: 'fixed',
          bottom: 16,
          left: 16,
          zIndex: 9001,
          padding: '10px 16px',
          borderRadius: 999,
          border: '2px solid #0284C7',
          background: '#FFFFFF',
          color: '#0369A1',
          fontWeight: 800,
          fontSize: 13,
          boxShadow: '0 10px 25px rgba(15, 23, 42, 0.22)',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <span>❓ {lang === 'ta' ? `வழிகாட்டி (${stepIndex + 1}/${steps.length})` : `Guide (${stepIndex + 1}/${steps.length})`}</span>
      </button>
    );
  }

  const margin = 16;
  const popoverWidth = Math.min(360, viewport.width - margin * 2);
  const popoverHeight = Math.min(popoverSize.height, viewport.height - margin * 2);
  const clampTop = (t: number) => Math.max(margin, Math.min(viewport.height - popoverHeight - margin, t));
  const clampLeft = (l: number) => Math.max(margin, Math.min(viewport.width - popoverWidth - margin, l));

  let popoverTop = clampTop(viewport.height - popoverHeight - margin);
  let popoverLeft = margin;
  let arrowSide: 'top' | 'bottom' | 'none' = 'none';

  if (targetRect) {
    const targetCenterX = targetRect.left + targetRect.width / 2;
    const preferLeftCorner = targetCenterX >= viewport.width * 0.45;
    const cornerLeft = preferLeftCorner ? margin : Math.max(margin, viewport.width - popoverWidth - margin);
    const otherCornerLeft = preferLeftCorner ? Math.max(margin, viewport.width - popoverWidth - margin) : margin;
    const bottomY = clampTop(viewport.height - popoverHeight - margin);
    const topY = margin;

    if (step.dockCorner) {
      // Keep card docked on the opposite side of the target/form Save button
      const candidates = [
        { top: bottomY, left: cornerLeft },
        { top: topY, left: cornerLeft },
        { top: bottomY, left: otherCornerLeft },
        { top: topY, left: otherCornerLeft },
      ];
      const clear = candidates.find(
        (c) => !rectsOverlap({ top: c.top, left: c.left, width: popoverWidth, height: popoverHeight }, targetRect, 10),
      );
      const chosen = clear || candidates[0];
      popoverTop = chosen.top;
      popoverLeft = chosen.left;
      arrowSide = 'none';
    } else {
      // Try below or above the target first if it fits without overlapping the button
      const centeredLeft = clampLeft(targetCenterX - popoverWidth / 2);
      const belowTop = targetRect.top + targetRect.height + 16;
      const aboveTop = targetRect.top - popoverHeight - 16;

      if (belowTop + popoverHeight <= viewport.height - margin) {
        popoverTop = belowTop;
        popoverLeft = centeredLeft;
        arrowSide = 'top';
      } else if (aboveTop >= margin) {
        popoverTop = aboveTop;
        popoverLeft = centeredLeft;
        arrowSide = 'bottom';
      } else {
        // Fallback to a non-overlapping corner on the opposite side of the target
        const candidates = [
          { top: bottomY, left: cornerLeft },
          { top: topY, left: cornerLeft },
          { top: bottomY, left: otherCornerLeft },
          { top: topY, left: otherCornerLeft },
        ];
        const clear = candidates.find(
          (c) => !rectsOverlap({ top: c.top, left: c.left, width: popoverWidth, height: popoverHeight }, targetRect, 12),
        );
        const chosen = clear || candidates[0];
        popoverTop = chosen.top;
        popoverLeft = chosen.left;
        arrowSide = 'none';
      }
    }
  } else {
    popoverTop = clampTop(viewport.height - popoverHeight - margin);
    popoverLeft = margin;
  }

  const arrowBelowTarget = targetRect !== null && targetRect.top < 64;
  const progressPct = Math.round(((stepIndex + 1) / steps.length) * 100);

  return (
    <div
      role="region"
      aria-label={lang === 'ta' ? step.titleTa : step.titleEn}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9000,
        pointerEvents: 'none',
      }}
    >
      <style>{'@keyframes wbm-tour-bounce { to { transform: translateY(7px); } }'}</style>

      {/* Non-blocking spotlight ring + bouncing pointer arrow around the actual interactive UI element */}
      {targetRect && (
        <>
          <div
            aria-hidden="true"
            style={{
              position: 'fixed',
              top: targetRect.top,
              left: targetRect.left,
              width: targetRect.width,
              height: targetRect.height,
              borderRadius: 12,
              border: stepCompleted ? '3px solid #10B981' : '3px solid #0284C7',
              boxShadow: stepCompleted
                ? '0 0 0 5px rgba(16, 185, 129, 0.28)'
                : '0 0 0 5px rgba(2, 132, 199, 0.28)',
              transition: 'top 0.15s ease, left 0.15s ease, width 0.15s ease, height 0.15s ease',
              pointerEvents: 'none',
            }}
          />
          {!step.dockCorner && (
            <div
              aria-hidden="true"
              style={{
                position: 'fixed',
                pointerEvents: 'none',
                fontSize: 34,
                lineHeight: '38px',
                color: stepCompleted ? '#10B981' : '#0284C7',
                fontWeight: 900,
                textShadow: '0 2px 6px rgba(255,255,255,0.95)',
                top: arrowBelowTarget
                  ? Math.min(viewport.height - 44, targetRect.top + targetRect.height + 4)
                  : Math.max(8, targetRect.top - 42),
                left: Math.max(
                  12,
                  Math.min(viewport.width - 42, targetRect.left + Math.min(targetRect.width / 2, 120) - 14),
                ),
                animation: 'wbm-tour-bounce 0.75s ease-in-out infinite alternate',
              }}
            >
              {arrowBelowTarget ? '⬆' : '⬇'}
            </div>
          )}
        </>
      )}

      {/* Contextual Training Instruction Popover */}
      <div
        ref={popoverRef}
        style={{
          position: 'fixed',
          top: popoverTop,
          left: popoverLeft,
          width: popoverWidth,
          maxHeight: viewport.height - margin * 2,
          overflowY: 'auto',
          background: '#FFFFFF',
          borderRadius: 16,
          border: '2px solid #0284C7',
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.28)',
          padding: '15px 17px',
          pointerEvents: 'auto',
          zIndex: 9001,
          display: 'grid',
          gap: 10,
        }}
      >
        {arrowSide === 'top' && (
          <div
            style={{
              position: 'absolute',
              top: -7,
              left: '50%',
              transform: 'translateX(-50%) rotate(45deg)',
              width: 12,
              height: 12,
              background: '#FFFFFF',
              borderLeft: '2px solid #0284C7',
              borderTop: '2px solid #0284C7',
            }}
          />
        )}
        {arrowSide === 'bottom' && (
          <div
            style={{
              position: 'absolute',
              bottom: -7,
              left: '50%',
              transform: 'translateX(-50%) rotate(45deg)',
              width: 12,
              height: 12,
              background: '#FFFFFF',
              borderRight: '2px solid #0284C7',
              borderBottom: '2px solid #0284C7',
            }}
          />
        )}

        {/* Header Row */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span
            style={{
              fontSize: 11,
              fontWeight: 800,
              color: '#0369A1',
              background: '#E0F2FE',
              padding: '3px 9px',
              borderRadius: 999,
            }}
          >
            {lang === 'ta'
              ? `படி ${stepIndex + 1} / ${steps.length}`
              : `Step ${stepIndex + 1} of ${steps.length}`}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: '#B45309',
                background: '#FEF3C7',
                padding: '3px 8px',
                borderRadius: 999,
              }}
            >
              {lang === 'ta' ? 'பயிற்சி சூழல்' : 'Training Sandbox'}
            </span>
            <button
              type="button"
              onClick={() => setLang(lang === 'ta' ? 'en' : 'ta')}
              title={lang === 'ta' ? 'Switch to English' : 'தமிழ் மொழிக்கு மாற்றவும்'}
              style={{
                padding: '2px 7px',
                borderRadius: 6,
                border: '1px solid #CBD5E1',
                background: '#F8FAFC',
                color: '#0369A1',
                fontSize: 11,
                fontWeight: 800,
                cursor: 'pointer',
                lineHeight: 1.2,
              }}
            >
              {lang === 'ta' ? 'EN' : 'தமிழ்'}
            </button>
            <button
              type="button"
              onClick={() => setMinimized(true)}
              title={lang === 'ta' ? 'வழிகாட்டியைச் சுருக்கு' : 'Minimize guide'}
              style={{
                padding: '2px 7px',
                borderRadius: 6,
                border: '1px solid #CBD5E1',
                background: '#F8FAFC',
                color: '#475569',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
                lineHeight: 1.2,
              }}
            >
              —
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div style={{ width: '100%', height: 5, borderRadius: 999, background: '#E2E8F0', overflow: 'hidden' }}>
          <div
            style={{
              width: `${progressPct}%`,
              height: '100%',
              background: stepCompleted ? '#10B981' : '#0284C7',
              transition: 'width 0.2s ease',
            }}
          />
        </div>

        {/* Title & Description */}
        <div>
          <h3 style={{ margin: '0 0 5px', fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
            {lang === 'ta' ? step.titleTa : step.titleEn}
          </h3>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: '#334155' }}>
            {lang === 'ta' ? step.bodyTa : step.bodyEn}
          </p>

          {requiresAction && (
            <div
              style={{
                marginTop: 8,
                padding: '8px 10px',
                borderRadius: 8,
                background: stepCompleted ? '#ECFDF5' : '#EFF6FF',
                border: stepCompleted ? '1px solid #A7F3D0' : '1px solid #BFDBFE',
                fontSize: 12,
                color: stepCompleted ? '#065F46' : '#1E40AF',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Icon name={stepCompleted ? 'check' : 'hand'} size={14} />
              <span>
                {stepCompleted
                  ? lang === 'ta'
                    ? step.doneTa
                    : step.doneEn
                  : lang === 'ta'
                    ? step.waitingTa
                    : step.waitingEn}
              </span>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 2 }}>
          <button
            type="button"
            disabled={busy}
            onClick={onSkip}
            style={{
              padding: '7px 8px',
              borderRadius: 8,
              border: 'none',
              background: 'transparent',
              color: '#64748B',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {lang === 'ta' ? 'பயிற்சியை முடிக்க / வெளியேறு' : 'Exit Training'}
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {!isFirst && (
              <button
                type="button"
                disabled={busy}
                onClick={onPrev}
                style={{
                  padding: '7px 11px',
                  borderRadius: 8,
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#334155',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {lang === 'ta' ? 'முந்தைய' : 'Back'}
              </button>
            )}
            <button
              type="button"
              disabled={busy || !canProceed}
              onClick={isLast ? onFinish : onNext}
              style={{
                padding: '8px 14px',
                borderRadius: 8,
                border: 'none',
                background: !canProceed ? '#CBD5E1' : isLast ? '#059669' : '#0284C7',
                color: '#FFFFFF',
                fontSize: 13,
                fontWeight: 800,
                cursor: !canProceed ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {isLast && <Icon name="check" size={14} />}
              <span>
                {busy
                  ? lang === 'ta'
                    ? 'சுத்தம் செய்கிறது...'
                    : 'Cleaning up...'
                  : isLast
                    ? lang === 'ta'
                      ? 'பயிற்சியை முடி'
                      : 'Finish Training'
                    : requiresAction && !stepCompleted
                      ? lang === 'ta'
                        ? 'செயலை முடிக்கவும்'
                        : 'Complete Action'
                      : lang === 'ta'
                        ? 'தொடரவும்'
                        : 'Continue'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
