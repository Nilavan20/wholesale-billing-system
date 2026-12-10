import { Component, type ErrorInfo, type ReactNode, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { api, ApiError } from './services/api';
import { hydratePendingOperations, resetPendingCacheOnLogout } from './services/operations';
import type { Role, Screen, ShopDetailsConfig } from './types';
import { Shell } from './components/Shell';
import { Icon } from './components/Icon';
import { TutorialOverlay } from './components/TutorialOverlay';
import { WelcomeModal } from './components/WelcomeModal';
import { getTutorialStepsForRole } from './data/tutorialSteps';
import { Login } from './pages/Login';

const Home = lazy(() => import('./pages/Home').then((m) => ({ default: m.Home })));
const Sale = lazy(() => import('./pages/Sale').then((m) => ({ default: m.Sale })));
const Stock = lazy(() => import('./pages/Stock').then((m) => ({ default: m.Stock })));
const Payments = lazy(() => import('./pages/Payments').then((m) => ({ default: m.Payments })));
const Customers = lazy(() => import('./pages/Customers').then((m) => ({ default: m.Customers })));
const Reports = lazy(() => import('./pages/Reports').then((m) => ({ default: m.Reports })));
const AuditLogPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.AuditLogPage })));
const SettingsPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.SettingsPage })));
const ShopDetailsPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.ShopDetailsPage })));
const StaffPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.StaffPage })));

const DEFAULT_LOCK_MINUTES = 10;

interface SessionState {
  token: string;
  id: string;
  role: Role;
  name: string;
  trialMode?: boolean;
  onboardingCompleted?: boolean;
  tutorialActive?: boolean;
}

function PinLockOverlay({
  session,
  onUnlocked,
  onSignOut,
  onSessionRevoked,
}: {
  session: SessionState;
  onUnlocked: () => void;
  onSignOut: () => void;
  onSessionRevoked: (locked: boolean) => void;
}) {
  const { t, lang } = useApp();
  const [pin, setPin] = useState('');
  const [pinFocused, setPinFocused] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const pinInputRef = useRef<HTMLInputElement>(null);

  const focusPinInput = () => {
    requestAnimationFrame(() => {
      pinInputRef.current?.focus();
    });
  };

  useEffect(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    focusPinInput();
  }, []);

  // Keyboard navigation support for lock screen
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setError('');
        setPin((prev) => (prev.length < 8 ? prev + e.key : prev));
        focusPinInput();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setError('');
        setPin((prev) => prev.slice(0, -1));
        focusPinInput();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setError('');
        setPin('');
        focusPinInput();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (pin.length >= 4 && !checking) {
          verify();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pin, checking]);

  const verify = async () => {
    if (pin.length < 4 || checking) return;
    setChecking(true);
    setError('');
    try {
      await api.verifyPin(pin, session.token);
      setPin('');
      onUnlocked();
    } catch (err) {
      setPin('');
      focusPinInput();
      if (
        err instanceof ApiError &&
        (err.status === 423 ||
          err.code === 'account_locked' ||
          err.code === 'session_revoked' ||
          err.code === 'session_expired')
      ) {
        onSessionRevoked(err.status === 423 || err.code === 'account_locked');
        return;
      }
      setError(
        lang === 'ta'
          ? 'தவறான PIN எண். மீண்டும் முயற்சிக்கவும்.'
          : 'Incorrect PIN. Try again or sign out.',
      );
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="pin-lock-overlay" role="dialog" aria-modal="true" aria-label="Screen locked">
      <div className="pin-lock-card" style={{ maxWidth: 440, width: '100%', borderRadius: 20 }}>
        <div style={{ textAlign: 'center', marginBottom: 16 }}>
          <div style={{ color: '#64748B', fontSize: 13, fontWeight: 800, marginBottom: 8, letterSpacing: '0.04em' }}>
            💧 {lang === 'ta' ? 'குடிநீர் வணிக மேலாளர்' : 'WATER BUSINESS MANAGER'}
          </div>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 900, color: '#0284C7', letterSpacing: '-0.02em' }}>
            🔒 {t('lockModalTitle')}
          </h2>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: '#F1F5F9',
              color: '#0F172A',
              padding: '6px 14px',
              borderRadius: 8,
              border: '1px solid #CBD5E1',
              fontWeight: 800,
              fontSize: 13,
              marginTop: 10,
              marginBottom: 4,
            }}
          >
            <span>👤</span>
            <span>
              {session.name} ({t(session.role)})
            </span>
          </div>
          <p style={{ margin: '6px 0 0 0', fontSize: 12.5, color: '#64748B', fontWeight: 600 }}>
            {t('lockModalSubtitle')}
          </p>
        </div>

        <div
          onClick={() => pinInputRef.current?.focus()}
          style={{
            display: 'flex',
            alignItems: 'center',
            background: pinFocused ? '#FFFFFF' : '#F8FAFC',
            border: error
              ? '1.5px solid #DC2626'
              : pinFocused
                ? '1.5px solid #0284C7'
                : '1.5px solid #CBD5E1',
            boxShadow: error
              ? '0 0 0 3px rgba(220, 38, 38, 0.1)'
              : pinFocused
                ? '0 0 0 3px rgba(2, 132, 199, 0.12)'
                : 'none',
            borderRadius: 14,
            padding: '10px 14px',
            marginBottom: 14,
            cursor: 'text',
            transition: 'all 0.15s ease',
          }}
        >
          <input
            ref={pinInputRef}
            autoFocus
            type={showPin ? 'text' : 'password'}
            inputMode="numeric"
            value={pin}
            onFocus={() => setPinFocused(true)}
            onBlur={() => setPinFocused(false)}
            onChange={(e) => {
              if (error) setError('');
              setPin(e.target.value.replace(/\D/g, '').slice(0, 8));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && pin.length >= 4 && !checking) {
                e.preventDefault();
                verify();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setPin('');
                setError('');
              }
            }}
            placeholder={lang === 'ta' ? 'PIN எண் உள்ளிடுக' : 'Enter PIN (4-8 digits)'}
            style={{
              flex: 1,
              width: '100%',
              minWidth: 0,
              border: 'none',
              background: 'transparent',
              fontSize: 18,
              fontWeight: 700,
              letterSpacing: showPin ? '2px' : '6px',
              color: '#0F172A',
              outline: 'none',
            }}
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowPin(!showPin);
              focusPinInput();
            }}
            style={{
              background: 'none',
              border: 'none',
              color: '#64748B',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              padding: '4px 8px',
            }}
          >
            {showPin ? (lang === 'ta' ? 'மறை' : 'Hide') : lang === 'ta' ? 'காட்டு' : 'Show'}
          </button>
        </div>

        <div className="keypad">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
            <button
              type="button"
              key={n}
              onClick={() => {
                if (error) setError('');
                if (pin.length < 8) setPin(pin + String(n));
                focusPinInput();
              }}
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            className="key-action"
            onClick={() => {
              setError('');
              setPin('');
              focusPinInput();
            }}
          >
            {t('clear')}
          </button>
          <button
            type="button"
            onClick={() => {
              if (error) setError('');
              if (pin.length < 8) setPin(pin + '0');
              focusPinInput();
            }}
          >
            0
          </button>
          <button
            type="button"
            className="key-action"
            onClick={() => {
              if (error) setError('');
              setPin((prev) => prev.slice(0, -1));
              focusPinInput();
            }}
          >
            ⌫
          </button>
        </div>

        {error && (
          <div className="error-box" role="alert">
            <Icon name="warning" size={18} />
            <span>{error}</span>
          </div>
        )}

        <button
          type="button"
          className="primary-action"
          disabled={pin.length < 4 || checking}
          onClick={verify}
        >
          <Icon name="check" size={20} />
          <span>{checking ? '...' : t('unlock')}</span>
        </button>

        <button
          type="button"
          onClick={onSignOut}
          style={{
            width: '100%',
            marginTop: 10,
            padding: '10px',
            borderRadius: 10,
            border: '1px solid #fecaca',
            background: '#fef2f2',
            color: '#dc2626',
            fontWeight: 800,
            fontSize: 13,
          }}
        >
          {t('signOut')}
        </button>
      </div>
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class PageErrorBoundary extends Component<
  { children: ReactNode; resetKey?: string; onReset?: () => void },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected rendering error' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Water Business Manager] UI render error:', error?.message, info?.componentStack);
  }

  componentDidUpdate(prevProps: { resetKey?: string }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            margin: 24,
            padding: 24,
            borderRadius: 16,
            background: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#991B1B',
            display: 'grid',
            gap: 12,
            maxWidth: 560,
          }}
        >
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Page failed to render</h2>
          <p style={{ margin: 0, fontSize: 13 }}>{this.state.message}</p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                this.props.onReset?.();
              }}
              style={{
                padding: '9px 16px',
                borderRadius: 10,
                border: 'none',
                background: '#DC2626',
                color: '#FFFFFF',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              Reload View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function AuthenticatedApp({
  session,
  logout,
  onSessionRevoked,
}: {
  session: SessionState;
  logout: () => void;
  onSessionRevoked: (locked: boolean) => void;
}) {
  const { lang, showToast } = useApp();
  const [screen, setScreenState] = useState<Screen>('home');
  const [locked, setLocked] = useState(false);
  const [shop, setShop] = useState<ShopDetailsConfig | null>(null);
  const [activeBusinessId, setActiveBusinessId] = useState<string | null>(null);
  const [workspaceKey, setWorkspaceKey] = useState(0);

  // Onboarding & Interactive Guided Tour state
  const tourSteps = getTutorialStepsForRole(session.role);
  const [modalMode, setModalMode] = useState<'welcome' | 'recovery' | 'complete' | null>(() => {
    if (session.tutorialActive) return 'recovery';
    if (session.onboardingCompleted === false && !session.trialMode) return 'welcome';
    return null;
  });
  const [tourActive, setTourActive] = useState(false);
  const [tourStepIndex, setTourStepIndex] = useState(0);
  const [tourIsReplay, setTourIsReplay] = useState(false);
  const [tourBusy, setTourBusy] = useState(false);
  const [tourError, setTourError] = useState<string | null>(null);
  const [trainingSummary, setTrainingSummary] = useState<{
    products: number;
    batches: number;
    customers: number;
    invoices: number;
    payments: number;
  } | null>(null);

  const handleStartTour = useCallback(
    async (isReplay = false) => {
      setTourBusy(true);
      setTourError(null);
      try {
        await api.startTutorial(session.token);
        setTourIsReplay(isReplay);
        setTourStepIndex(0);
        setModalMode(null);
        setTourActive(true);
        setWorkspaceKey((k) => k + 1);
        setScreenState(tourSteps[0]?.screen ?? 'home');
      } catch (err) {
        setTourError(err instanceof Error ? err.message : 'Failed to start guided tour.');
      } finally {
        setTourBusy(false);
      }
    },
    [session.token, tourSteps],
  );

  const handleSkipWelcome = useCallback(async () => {
    setTourBusy(true);
    setTourError(null);
    try {
      await api.completeOnboarding(session.token);
      setModalMode(null);
    } catch (err) {
      setTourError(err instanceof Error ? err.message : 'Could not save onboarding state.');
    } finally {
      setTourBusy(false);
    }
  }, [session.token]);

  const handleCleanupAndEndTour = useCallback(
    async (showCompletionModal: boolean) => {
      setTourBusy(true);
      setTourError(null);
      try {
        if (showCompletionModal) {
          const st = await api.getTutorialStatus(session.token).catch(() => null);
          setTrainingSummary(st?.summary ?? null);
        }
        const res = await api.cleanupTutorial(session.token);
        if (!res.ok) {
          throw new Error('Tutorial data cleanup did not complete.');
        }
        if (!tourIsReplay) {
          await api.completeOnboarding(session.token);
        }
        setTourActive(false);
        setWorkspaceKey((k) => k + 1);
        setScreenState('home');
        if (showCompletionModal) {
          setModalMode('complete');
        } else {
          setModalMode(null);
          showToast(
            lang === 'ta'
              ? 'தற்காலிக பயிற்சித் தரவு பாதுகாப்பாக நீக்கப்பட்டது.'
              : 'Temporary tutorial records removed. Your workspace is clean.',
            'success',
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to clean up tutorial data.';
        setTourError(msg);
        showToast(msg, 'error');
      } finally {
        setTourBusy(false);
      }
    },
    [session.token, tourIsReplay, lang, showToast],
  );
  const [lockMinutes, setLockMinutes] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('wb_lock_minutes');
      if (saved !== null) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed >= 0) return parsed;
      }
    } catch {
      // ignore
    }
    return DEFAULT_LOCK_MINUTES;
  });
  const idleTimerRef = useRef<number | null>(null);

  const handleLockMinutesChange = useCallback((minutes: number) => {
    setLockMinutes(minutes);
    try {
      localStorage.setItem('wb_lock_minutes', String(minutes));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    hydratePendingOperations(session.id);
    api
      .get<ShopDetailsConfig>('/shop-details', session.token)
      .then((d) => setShop(d))
      .catch(() => {});
    api
      .getBusinesses()
      .then((b) => setActiveBusinessId(b.activeBusinessId))
      .catch(() => {});
  }, [session.id, session.token]);

  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    if (lockMinutes <= 0) return;
    idleTimerRef.current = window.setTimeout(() => {
      setLocked(true);
    }, lockMinutes * 60 * 1000);
  }, [lockMinutes]);

  useEffect(() => {
    resetIdleTimer();
    const events = ['pointerdown', 'keydown', 'touchstart'];
    const onActivity = () => {
      if (!locked) resetIdleTimer();
    };
    events.forEach((ev) => window.addEventListener(ev, onActivity, { passive: true }));
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, onActivity));
    };
  }, [locked, resetIdleTimer]);

  const setScreen = useCallback(
    (next: Screen) => {
      if ((next === 'staff' || next === 'shop' || next === 'audit') && session.role !== 'owner') {
        return;
      }
      setScreenState(next);
    },
    [session.role],
  );

  // Global Alt+1..4 navigation & Ctrl+L instant lock shortcuts
  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if (locked) return;
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setLocked(true);
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === '1') {
        e.preventDefault();
        setScreen('sale');
      } else if (e.key === '2') {
        e.preventDefault();
        setScreen('stock');
      } else if (e.key === '3') {
        e.preventDefault();
        setScreen('payments');
      } else if (e.key === '4') {
        e.preventDefault();
        setScreen('reports');
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [locked, setScreen]);

  const goHome = () => setScreen('home');

  const shopDisplayName =
    lang === 'ta'
      ? shop?.name_ta || shop?.name_en || undefined
      : shop?.name_en || undefined;

  return (
    <>
      <Shell
        screen={screen}
        setScreen={setScreen}
        role={session.role}
        name={session.name}
        shopName={shopDisplayName}
        businessId={activeBusinessId}
        trialMode={session.trialMode}
        onLock={() => setLocked(true)}
        onLogout={logout}
        goHome={goHome}
      >
        <PageErrorBoundary key={workspaceKey} resetKey={screen} onReset={goHome}>
        <Suspense
          fallback={
            <div style={{ padding: 32, textAlign: 'center', color: '#64748B', fontWeight: 700 }}>
              {lang === 'ta' ? 'ஏற்றப்படுகிறது...' : 'Loading...'}
            </div>
          }
        >
          {screen === 'home' ? (
            <Home setScreen={setScreen} token={session.token} role={session.role} />
          ) : screen === 'sale' ? (
            <Sale token={session.token} role={session.role} onGoHome={goHome} />
          ) : screen === 'stock' ? (
            <Stock token={session.token} role={session.role} onGoHome={goHome} />
          ) : screen === 'payments' ? (
            <Payments token={session.token} role={session.role} onGoHome={goHome} />
          ) : screen === 'customers' ? (
            <Customers token={session.token} role={session.role} onGoHome={goHome} />
          ) : screen === 'reports' ? (
            <Reports role={session.role} token={session.token} onGoHome={goHome} />
          ) : screen === 'staff' && session.role === 'owner' ? (
            <StaffPage token={session.token} />
          ) : screen === 'shop' && session.role === 'owner' ? (
            <ShopDetailsPage token={session.token} onShopUpdated={setShop} />
          ) : screen === 'audit' && session.role === 'owner' ? (
            <AuditLogPage token={session.token} />
          ) : screen === 'settings' ? (
            <SettingsPage
              token={session.token}
              role={session.role}
              staffName={session.name}
              lockMinutes={lockMinutes}
              onLockMinutesChange={handleLockMinutesChange}
              onLockNow={() => setLocked(true)}
              onReplayWalkthrough={() => handleStartTour(true)}
            />
          ) : (
            <Home setScreen={setScreen} token={session.token} role={session.role} />
          )}
        </Suspense>
        </PageErrorBoundary>
      </Shell>

      {/* Interactive Guided Tour Overlay */}
      {tourActive && !locked && (
        <TutorialOverlay
          steps={tourSteps}
          stepIndex={tourStepIndex}
          currentScreen={screen}
          onNavigate={setScreen}
          onPrev={() => setTourStepIndex((i) => Math.max(0, i - 1))}
          onNext={() => setTourStepIndex((i) => Math.min(tourSteps.length - 1, i + 1))}
          onSkip={() => handleCleanupAndEndTour(false)}
          onFinish={() => handleCleanupAndEndTour(true)}
          busy={tourBusy}
        />
      )}

      {/* Welcome, Interrupted Tutorial Recovery, & Completion Modals */}
      {modalMode && !locked && (
        <WelcomeModal
          mode={modalMode}
          role={session.role}
          shopName={shopDisplayName}
          staffName={session.name}
          trainingSummary={trainingSummary}
          busy={tourBusy}
          error={tourError}
          onStartTour={() => handleStartTour(false)}
          onSkip={handleSkipWelcome}
          onResume={() => {
            setModalMode(null);
            setTourStepIndex(0);
            setTourActive(true);
            setScreenState(tourSteps[0]?.screen ?? 'home');
          }}
          onCleanupOnly={() => handleCleanupAndEndTour(false)}
          onFinishClose={() => {
            setModalMode(null);
            showToast(
              lang === 'ta'
                ? 'தற்காலிக பயிற்சித் தரவு நீக்கப்பட்டது. வணிகத்தைத் தொடங்குங்கள்!'
                : 'Tutorial records removed. Your business workspace is ready!',
              'success',
            );
          }}
        />
      )}

      {/* Lock overlay renders above Shell WITHOUT unmounting active drafts */}
      {locked && (
        <PinLockOverlay
          session={session}
          onUnlocked={() => {
            setLocked(false);
            resetIdleTimer();
          }}
          onSignOut={logout}
          onSessionRevoked={onSessionRevoked}
        />
      )}
    </>
  );
}

function Root() {
  const { lang, showToast } = useApp();
  // Bearer token stays strictly in React memory (NEVER localStorage/sessionStorage!)
  const [session, setSession] = useState<SessionState | null>(null);

  // Stop mouse scroll from accidentally changing number inputs
  useEffect(() => {
    const handleWheel = () => {
      const active = document.activeElement;
      if (active && (active as HTMLInputElement).type === 'number') {
        (active as HTMLInputElement).blur();
      }
    };
    window.addEventListener('wheel', handleWheel, { passive: true });
    return () => window.removeEventListener('wheel', handleWheel);
  }, []);

  const logout = async () => {
    if (session) await api.signOut(session.token).catch(() => {});
    resetPendingCacheOnLogout();
    setSession(null);
  };

  const handleSessionRevoked = (locked: boolean) => {
    resetPendingCacheOnLogout();
    setSession(null);
    showToast(
      locked
        ? lang === 'ta'
          ? 'கணக்கு தற்காலிகமாக பூட்டப்பட்டுள்ளது. சிறிது நேரம் கழித்து மீண்டும் உள்நுழையவும்.'
          : 'Account temporarily locked. Please try again later.'
        : lang === 'ta'
          ? 'அமர்வு முடிவடைந்தது. மீண்டும் உள்நுழையவும்.'
          : 'Session ended. Please sign in again.',
      'error',
    );
  };

  return session ? (
    <AuthenticatedApp
      session={session}
      logout={logout}
      onSessionRevoked={handleSessionRevoked}
    />
  ) : (
    <Login onLogin={(next) => setSession(next)} />
  );
}

export default function App() {
  return (
    <AppProvider>
      <Root />
    </AppProvider>
  );
}
