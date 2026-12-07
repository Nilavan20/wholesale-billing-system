import { useApp } from '../context/AppContext';
import type { Role } from '../types';
import { Icon } from './Icon';
import { Logo } from './Logo';

export function WelcomeModal({
  mode,
  role,
  shopName,
  staffName,
  trainingSummary,
  busy,
  error,
  onStartTour,
  onSkip,
  onResume,
  onCleanupOnly,
  onFinishClose,
}: {
  mode: 'welcome' | 'recovery' | 'complete';
  role: Role;
  shopName?: string;
  staffName: string;
  trainingSummary?: { products: number; batches: number; customers: number; invoices: number; payments: number } | null;
  busy?: boolean;
  error?: string | null;
  onStartTour?: () => void;
  onSkip?: () => void;
  onResume?: () => void;
  onCleanupOnly?: () => void;
  onFinishClose?: () => void;
}) {
  const { lang, setLang } = useApp();

  const roleDescEn =
    role === 'owner'
      ? "Let's get your business ready. We'll show you how to manage products, stock, customers, sales, payments, and backups using temporary sample data."
      : role === 'manager'
        ? "We'll walk you through managing stock batches, products, customers, billing, payments, and daily reports using temporary sample data."
        : "We'll show you how to create bills, look up customers, record payments, and manage your PIN using temporary sample data.";

  const roleDescTa =
    role === 'owner'
      ? 'உங்கள் கடையைத் தயாராக்குவோம். பொருட்கள், சரக்கு, வாடிக்கையாளர்கள், விற்பனை, வசூல் மற்றும் காப்புப் பிரதியை மாதிரித் தரவுடன் கற்றுக்கொள்ளுங்கள்.'
      : role === 'manager'
        ? 'சரக்கு, பொருட்கள், வாடிக்கையாளர்கள், பில்லிங், வசூல் மற்றும் அறிக்கைகளை மாதிரித் தரவுடன் கற்றுக்கொள்ளுங்கள்.'
        : 'புதிய பில் உருவாக்குதல், வாடிக்கையாளர்கள், வசூல் மற்றும் உங்கள் PIN அமைப்புகளை மாதிரித் தரவுடன் கற்றுக்கொள்ளுங்கள்.';

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9500,
        background: 'rgba(15, 23, 42, 0.62)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 480,
          background: '#FFFFFF',
          borderRadius: 20,
          border: '1px solid #E2E8F0',
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.25)',
          padding: '28px 28px 24px',
          display: 'grid',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Logo compact shopName={shopName} />
          <span
            style={{
              fontSize: 11,
              fontWeight: 800,
              color: mode === 'complete' ? '#059669' : mode === 'recovery' ? '#B45309' : '#0369A1',
              background: mode === 'complete' ? '#ECFDF5' : mode === 'recovery' ? '#FEF3C7' : '#E0F2FE',
              padding: '4px 10px',
              borderRadius: 999,
            }}
          >
            {mode === 'complete'
              ? lang === 'ta'
                ? 'முடிந்தது'
                : 'READY FOR BUSINESS'
              : mode === 'recovery'
                ? lang === 'ta'
                  ? 'மீட்பு விருப்பம்'
                  : 'TUTORIAL INTERRUPTED'
                : lang === 'ta'
                  ? 'சுமார் 2 நிமிடங்கள்'
                  : '~2 MIN GUIDED TOUR'}
          </span>
        </div>

        {mode === 'welcome' && (
          <>
            <div>
              <h2 style={{ margin: '0 0 6px', fontSize: 21, fontWeight: 800, color: '#0F172A' }}>
                {lang === 'ta' ? 'Water Business Manager-க்கு நல்வரவு' : 'Welcome to Water Business Manager'}
              </h2>
              <p style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 700, color: '#0284C7' }}>
                {shopName ? `${shopName} · ${staffName}` : staffName}
              </p>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: '#475569' }}>
                {lang === 'ta' ? roleDescTa : roleDescEn}
              </p>
            </div>

            {/* Language Selector for Tutorial */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '9px 12px',
                borderRadius: 12,
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
                {lang === 'ta' ? 'பயிற்சி மொழி / Language' : 'Tutorial Language / பயிற்சி மொழி'}
              </span>
              <div style={{ display: 'inline-flex', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  style={{
                    padding: '5px 12px',
                    borderRadius: 8,
                    border: lang === 'en' ? '1.5px solid #0284C7' : '1px solid #CBD5E1',
                    background: lang === 'en' ? '#E0F2FE' : '#FFFFFF',
                    color: lang === 'en' ? '#0369A1' : '#475569',
                    fontSize: 12.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setLang('ta')}
                  style={{
                    padding: '5px 12px',
                    borderRadius: 8,
                    border: lang === 'ta' ? '1.5px solid #0284C7' : '1px solid #CBD5E1',
                    background: lang === 'ta' ? '#E0F2FE' : '#FFFFFF',
                    color: lang === 'ta' ? '#0369A1' : '#475569',
                    fontSize: 12.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  தமிழ்
                </button>
              </div>
            </div>

            {error && (
              <div style={{ padding: '9px 12px', borderRadius: 10, background: '#FEF2F2', color: '#DC2626', fontSize: 12, fontWeight: 700 }}>
                {error}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <button
                type="button"
                disabled={busy}
                onClick={onStartTour}
                style={{
                  flex: 1,
                  padding: '11px 16px',
                  borderRadius: 12,
                  border: 'none',
                  background: '#0284C7',
                  color: '#FFFFFF',
                  fontSize: 14,
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Icon name="check" size={16} />
                <span>
                  {busy
                    ? lang === 'ta'
                      ? 'தயாராகிறது...'
                      : 'Preparing tour...'
                    : lang === 'ta'
                      ? 'வழிகாட்டி பயிற்சியைத் தொடங்கு'
                      : 'Take the Guided Tour'}
                </span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onSkip}
                style={{
                  padding: '11px 16px',
                  borderRadius: 12,
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#475569',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {lang === 'ta' ? 'இப்போது தவிர்க்கவும்' : 'Skip for Now'}
              </button>
            </div>
          </>
        )}

        {mode === 'recovery' && (
          <>
            <div>
              <h2 style={{ margin: '0 0 6px', fontSize: 20, fontWeight: 800, color: '#0F172A' }}>
                {lang === 'ta' ? 'பயிற்சி முடிக்கப்படவில்லை' : 'Previous Tutorial Was Interrupted'}
              </h2>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: '#475569' }}>
                {lang === 'ta'
                  ? 'தற்காலிக மாதிரி பயிற்சித் தரவு இன்னும் உள்ளது. பயிற்சியைத் தொடரலாம் அல்லது மாதிரித் தரவைப் பாதுகாப்பாக நீக்கலாம். உங்கள் உண்மையான தரவு பாதுகாப்பாக உள்ளது.'
                  : 'Temporary sample tutorial records are still present from an earlier session. You can resume the walkthrough or safely remove only the tutorial records. Your real business data is untouched.'}
              </p>
            </div>

            {/* Language Selector for Tutorial */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '9px 12px',
                borderRadius: 12,
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
                {lang === 'ta' ? 'பயிற்சி மொழி / Language' : 'Tutorial Language / பயிற்சி மொழி'}
              </span>
              <div style={{ display: 'inline-flex', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  style={{
                    padding: '5px 12px',
                    borderRadius: 8,
                    border: lang === 'en' ? '1.5px solid #0284C7' : '1px solid #CBD5E1',
                    background: lang === 'en' ? '#E0F2FE' : '#FFFFFF',
                    color: lang === 'en' ? '#0369A1' : '#475569',
                    fontSize: 12.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setLang('ta')}
                  style={{
                    padding: '5px 12px',
                    borderRadius: 8,
                    border: lang === 'ta' ? '1.5px solid #0284C7' : '1px solid #CBD5E1',
                    background: lang === 'ta' ? '#E0F2FE' : '#FFFFFF',
                    color: lang === 'ta' ? '#0369A1' : '#475569',
                    fontSize: 12.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  தமிழ்
                </button>
              </div>
            </div>

            {error && (
              <div style={{ padding: '9px 12px', borderRadius: 10, background: '#FEF2F2', color: '#DC2626', fontSize: 12, fontWeight: 700 }}>
                {error}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <button
                type="button"
                disabled={busy}
                onClick={onResume}
                style={{
                  flex: 1,
                  padding: '11px 16px',
                  borderRadius: 12,
                  border: 'none',
                  background: '#0284C7',
                  color: '#FFFFFF',
                  fontSize: 14,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {lang === 'ta' ? 'பயிற்சியைத் தொடர்' : 'Resume Tutorial'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onCleanupOnly}
                style={{
                  padding: '11px 14px',
                  borderRadius: 12,
                  border: '1px solid #FDE68A',
                  background: '#FFFBEB',
                  color: '#B45309',
                  fontSize: 13,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {busy
                  ? lang === 'ta'
                    ? 'நீக்குகிறது...'
                    : 'Cleaning up...'
                  : lang === 'ta'
                    ? 'பயிற்சியை முடித்து நீக்கு'
                    : 'Exit & Clean Up'}
              </button>
            </div>
          </>
        )}

        {mode === 'complete' && (
          <>
            <div>
              <h2 style={{ margin: '0 0 6px', fontSize: 21, fontWeight: 800, color: '#0F172A' }}>
                {lang === 'ta' ? 'நீங்கள் தொடங்கத் தயார்!' : "You're ready to go!"}
              </h2>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: '#475569' }}>
                {lang === 'ta'
                  ? 'Water Business Manager பயிற்சியை வெற்றிகரமாக முடித்துவிட்டீர்கள். அனைத்து தற்காலிக பயிற்சித் தரவும் நீக்கப்பட்டு, உங்கள் கடை உண்மையான வணிகத்திற்குத் தயாராக உள்ளது.'
                  : "You've completed the Water Business Manager hands-on training. All temporary training records have been removed and your real business workspace is clean."}
              </p>
              {trainingSummary && (
                <div
                  style={{
                    marginTop: 12,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    fontSize: 12,
                    color: '#334155',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: 6,
                    fontWeight: 700,
                  }}
                >
                  <span>{lang === 'ta' ? 'பொருட்கள்:' : 'Products practiced:'} {trainingSummary.products}</span>
                  <span>{lang === 'ta' ? 'சரக்கு தொகுதி:' : 'Stock batches:'} {trainingSummary.batches}</span>
                  <span>{lang === 'ta' ? 'வாடிக்கையாளர்:' : 'Customers:'} {trainingSummary.customers}</span>
                  <span>{lang === 'ta' ? 'பில்கள்:' : 'Invoices:'} {trainingSummary.invoices}</span>
                  <span>{lang === 'ta' ? 'வசூல்கள்:' : 'Payments:'} {trainingSummary.payments}</span>
                </div>
              )}
            </div>

            {error && (
              <div style={{ padding: '9px 12px', borderRadius: 10, background: '#FEF2F2', color: '#DC2626', fontSize: 12, fontWeight: 700 }}>
                {error}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
              <button
                type="button"
                disabled={busy}
                onClick={onFinishClose}
                style={{
                  padding: '11px 20px',
                  borderRadius: 12,
                  border: 'none',
                  background: '#059669',
                  color: '#FFFFFF',
                  fontSize: 14,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {lang === 'ta' ? 'முகப்புப் பலகைக்குச் செல்' : 'Go to Dashboard'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
