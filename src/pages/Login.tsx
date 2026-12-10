import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api, ApiError, type AuthStatusResponse } from '../services/api';
import type { IconName, Role, StaffUser } from '../types';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { LanguageButton } from '../components/LanguageButton';

const roleMeta: Record<Role, { labelEn: string; labelTa: string; badgeColor: string; icon: IconName }> = {
  owner: { labelEn: 'Owner', labelTa: 'உரிமையாளர்', badgeColor: '#7C3AED', icon: 'crown' },
  manager: { labelEn: 'Manager', labelTa: 'மேலாளர்', badgeColor: '#0284C7', icon: 'box' },
  employee: { labelEn: 'Cashier / Staff', labelTa: 'பணியாளர்', badgeColor: '#D97706', icon: 'hand' },
};

// Fixed demo accounts (never lock, trial mode only). See evaluateStaffPinAttempt in routes.ts.
const DEMO_ACCOUNTS: Array<{ id: string; pin: string }> = [
  { id: 'STF-OWNER', pin: '1234' },
  { id: 'STF-MGR', pin: '2345' },
  { id: 'STF-EMP', pin: '3456' },
];

export function Login({
  onLogin,
}: {
  onLogin: (session: {
    token: string;
    id: string;
    role: Role;
    name: string;
    trialMode?: boolean;
  }) => void;
}) {
  const { t, lang, speak, voice, setVoice, showToast } = useApp();
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [selectedStaff, setSelectedStaff] = useState<StaffUser | null>(null);
  const [pin, setPin] = useState('');
  const [pinFocused, setPinFocused] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const pinInputRef = useRef<HTMLInputElement>(null);

  const focusPinInput = () => {
    requestAnimationFrame(() => {
      pinInputRef.current?.focus();
    });
  };

  // First-Run Owner Setup state
  const [setupMode, setSetupMode] = useState<'trial' | 'custom'>('trial');
  const [ownerName, setOwnerName] = useState('');
  const [shopNameEn, setShopNameEn] = useState('');
  const [shopNameTa, setShopNameTa] = useState('');
  const [phone, setPhone] = useState('');
  const [setupPin, setSetupPin] = useState('');
  const [setupPinConfirm, setSetupPinConfirm] = useState('');
  // Exit Demo (trial mode only)
  const [showExitDemo, setShowExitDemo] = useState(false);
  const [exitPin, setExitPin] = useState('');
  const [exitBusy, setExitBusy] = useState(false);
  const [exitError, setExitError] = useState('');
  const [trialCreds, setTrialCreds] = useState<Array<{ name: string; role: Role; pin: string }> | null>(null);

  // Keyboard navigation support: allows typing 0-9, Backspace, Escape, and Enter directly
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) {
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        setError('');
        setPin((prev) => (prev.length < 8 ? prev + e.key : prev));
        focusPinInput();
      } else if (e.key === 'Backspace') {
        setError('');
        setPin((prev) => prev.slice(0, -1));
        focusPinInput();
      } else if (e.key === 'Escape') {
        setError('');
        setPin('');
        focusPinInput();
      } else if (e.key === 'Enter') {
        if (selectedStaff && pin.length >= 4 && !loading) {
          submitPinLogin();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedStaff, pin, loading]);

  const loadStatus = async () => {
    setLoadingStatus(true);
    try {
      const data = await api.getStatus();
      setStatus(data);
      const activeStaff = data.staff.filter((s) => s.is_active);
      setSelectedStaff((curr) => activeStaff.find((s) => s.id === curr?.id) ?? activeStaff[0] ?? null);
      if (data.initialized && activeStaff.length > 0) {
        focusPinInput();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach shop server');
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const submitPinLogin = async (customPin?: string, customStaff?: StaffUser) => {
    const activeStaff = customStaff || selectedStaff;
    const activePin = customPin || pin;
    if (!activeStaff || activePin.length < 4 || loading) return;
    setLoading(true);
    setError('');
    try {
      const result = await api.signIn(activePin, activeStaff.role, activeStaff.id);
      speak('Signed in', 'உள்நுழைந்துவிட்டீர்கள்');
      onLogin({
        token: result.access_token,
        id: result.user.id,
        role: result.user.role,
        name: result.user.name,
        trialMode: result.trialMode ?? status?.trialMode,
      });
    } catch (e) {
      setPin('');
      focusPinInput();
      if (e instanceof ApiError && (e.status === 423 || e.code === 'account_locked')) {
        setError(
          lang === 'ta'
            ? 'கணக்கு தற்காலிகமாக பூட்டப்பட்டுள்ளது. 5 நிமிடங்கள் கழித்து முயற்சிக்கவும்.'
            : 'Account temporarily locked. Please try again in 5 minutes.',
        );
        loadStatus();
      } else {
        setError(
          lang === 'ta'
            ? 'தவறான PIN எண். மீண்டும் முயற்சிக்கவும்.'
            : 'Incorrect PIN. Please try again.',
        );
      }
      speak('Sign in failed', 'உள்நுழைய முடியவில்லை');
    } finally {
      setLoading(false);
    }
  };

  const handleExitDemo = async () => {
    if (exitBusy || exitPin.length < 4) return;
    setExitBusy(true);
    setExitError('');
    try {
      await api.exitDemo(exitPin);
      showToast(
        lang === 'ta'
          ? 'மாதிரி தரவு சேமிக்கப்பட்டு அழிக்கப்பட்டது. உங்கள் உண்மையான கடையை அமைக்கவும்.'
          : 'Demo data saved and cleared. Set up your real shop now.',
        'success',
      );
      setTimeout(() => window.location.reload(), 800);
    } catch (err) {
      setExitPin('');
      if (err instanceof ApiError && (err.status === 423 || err.code === 'account_locked')) {
        setExitError(
          lang === 'ta'
            ? 'கணக்கு தற்காலிகமாக பூட்டப்பட்டுள்ளது. 5 நிமிடங்கள் கழித்து முயற்சிக்கவும்.'
            : 'Account temporarily locked. Please try again in 5 minutes.',
        );
      } else if (err instanceof ApiError && err.status === 409) {
        setExitError(
          lang === 'ta'
            ? 'மாதிரி கடை இயங்கவில்லை. எதுவும் அழிக்கப்படவில்லை.'
            : 'Demo mode is not active. Nothing was cleared.',
        );
        loadStatus();
      } else if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setExitError(
          lang === 'ta' ? 'தவறான உரிமையாளர் PIN. மீண்டும் முயற்சிக்கவும்.' : 'Incorrect owner PIN. Please try again.',
        );
      } else {
        setExitError(err instanceof Error ? err.message : 'Could not exit demo');
      }
    } finally {
      setExitBusy(false);
    }
  };

  const handleBootstrapTrial = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.bootstrapTrial();
      setTrialCreds(res.staff);
      showToast(
        lang === 'ta' ? 'மாதிரி தரவு வெற்றிகரமாக ஏற்றப்பட்டது.' : 'Demo shop loaded successfully.',
        'success',
      );
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize sample data');
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrapOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerName.trim() || !shopNameEn.trim()) {
      setError(lang === 'ta' ? 'உரிமையாளர் மற்றும் கடை பெயர் தேவை' : 'Owner name and shop name are required');
      return;
    }
    if (!/^\d{4,8}$/.test(setupPin)) {
      setError(lang === 'ta' ? 'PIN 4 முதல் 8 இலக்க எண்களாக இருக்க வேண்டும்' : 'PIN must be 4 to 8 digits');
      return;
    }
    if (setupPin !== setupPinConfirm) {
      setError(lang === 'ta' ? 'PIN இரண்டும் பொருந்தவில்லை' : 'PIN confirmation does not match');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const result = await api.bootstrapOwner({
        ownerName: ownerName.trim(),
        shopNameEn: shopNameEn.trim(),
        shopNameTa: shopNameTa.trim(),
        phone: phone.trim(),
        pin: setupPin,
      });
      showToast(lang === 'ta' ? 'கடை அமைக்கப்பட்டது!' : 'Shop initialized successfully.', 'success');
      onLogin({
        token: result.access_token,
        id: result.user.id,
        role: result.user.role,
        name: result.user.name,
        trialMode: false,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed');
    } finally {
      setLoading(false);
    }
  };

  const activeStaffList = (status?.staff ?? []).filter((s) => s.is_active);
  const shopDisplayName =
    lang === 'ta'
      ? status?.shopNameTa || status?.shopNameEn || undefined
      : status?.shopNameEn || undefined;

  return (
    <div
      style={{
        height: '100vh',
        overflowY: 'auto',
        backgroundColor: '#F8FAFC',
        backgroundImage: 'radial-gradient(#E2E8F0 1px, transparent 1px)',
        backgroundSize: '24px 24px',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: '"Nunito Variable", "Noto Sans Tamil Variable", "Noto Sans Tamil", -apple-system, BlinkMacSystemFont, sans-serif',
      }}
    >
      {/* Top Navigation Bar */}
      <header
        style={{
          height: 64,
          padding: '0 32px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'rgba(255, 255, 255, 0.9)',
          backdropFilter: 'blur(8px)',
          borderBottom: '1px solid #E2E8F0',
        }}
      >
        <Logo shopName={shopDisplayName} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <LanguageButton />
          <button
            type="button"
            className={`utility-btn ${voice ? 'active' : ''}`}
            onClick={() => setVoice(!voice)}
            style={{
              padding: '6px 14px',
              borderRadius: 8,
              border: '1px solid #CBD5E1',
              background: voice ? '#F0F9FF' : '#FFFFFF',
              color: voice ? '#0284C7' : '#475569',
              fontWeight: 700,
              fontSize: 13,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              cursor: 'pointer',
            }}
          >
            <Icon name="speaker" size={16} />
            <span>{voice ? t('on') : t('off')}</span>
          </button>
        </div>
      </header>

      {/* Main Login Area */}
      <main
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px 16px',
        }}
      >
        {loadingStatus ? (
          <div
            style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 20,
              padding: 48,
              textAlign: 'center',
              boxShadow: '0 10px 25px rgba(0, 0, 0, 0.04)',
            }}
          >
            <div style={{ fontSize: 24, marginBottom: 8 }}>💧</div>
            <p style={{ color: '#64748B', fontWeight: 700 }}>
              {lang === 'ta' ? 'கடை சர்வர் இணைக்கப்படுகிறது...' : 'Connecting to shop database...'}
            </p>
          </div>
        ) : !status?.initialized ? (
          /* ================= FIRST-RUN SETUP ================= */
          <div
            style={{
              width: '100%',
              maxWidth: 520,
              background: '#FFFFFF',
              borderRadius: 24,
              border: '1px solid #E2E8F0',
              boxShadow: '0 20px 40px rgba(15, 23, 42, 0.06)',
              padding: '36px 32px',
            }}
          >
            <div style={{ textAlign: 'center', marginBottom: 24 }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 52,
                  height: 52,
                  borderRadius: 16,
                  background: '#EFF6FF',
                  color: '#0284C7',
                  marginBottom: 12,
                }}
              >
                <Icon name="bottle" size={28} />
              </span>
              <h1 style={{ fontSize: 24, fontWeight: 800, color: '#0F172A', margin: '0 0 6px' }}>
                {lang === 'ta' ? 'வணக்கம்! கடையைத் தொடங்குங்கள்' : 'Welcome! Set Up Your Shop'}
              </h1>
              <p style={{ color: '#64748B', fontSize: 14, margin: 0 }}>
                {lang === 'ta'
                  ? 'மாதிரி தகவல்களுடன் தொடங்கலாம் அல்லது உங்கள் சொந்த கடையை அமைக்கலாம்.'
                  : 'Start with ready-made demo products or configure your own shop.'}
              </p>
            </div>

            {/* Mode Switcher */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
                background: '#F1F5F9',
                borderRadius: 12,
                padding: 4,
                marginBottom: 24,
                gap: 4,
              }}
            >
              <button
                type="button"
                onClick={() => setSetupMode('trial')}
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: 'none',
                  background: setupMode === 'trial' ? '#FFFFFF' : 'transparent',
                  color: setupMode === 'trial' ? '#0284C7' : '#64748B',
                  fontWeight: 800,
                  fontSize: 13,
                  boxShadow: setupMode === 'trial' ? '0 2px 4px rgba(0,0,0,0.06)' : 'none',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                ⚡ {lang === 'ta' ? 'மாதிரி கடை (Demo)' : 'Quick Demo Setup'}
              </button>
              <button
                type="button"
                onClick={() => setSetupMode('custom')}
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: 'none',
                  background: setupMode === 'custom' ? '#FFFFFF' : 'transparent',
                  color: setupMode === 'custom' ? '#0284C7' : '#64748B',
                  fontWeight: 800,
                  fontSize: 13,
                  boxShadow: setupMode === 'custom' ? '0 2px 4px rgba(0,0,0,0.06)' : 'none',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                ⚙️ {lang === 'ta' ? 'தனிப்பயன் அமைப்பு' : 'Custom Shop'}
              </button>
            </div>

            {setupMode === 'trial' ? (
              <div style={{ textAlign: 'center' }}>
                <div
                  style={{
                    background: '#F0FDF4',
                    border: '1px solid #BBF7D0',
                    borderRadius: 14,
                    padding: '18px 20px',
                    textAlign: 'left',
                    marginBottom: 24,
                  }}
                >
                  <b style={{ color: '#166534', fontSize: 14, display: 'block', marginBottom: 4 }}>
                    ✅ {lang === 'ta' ? 'உடனடி மாதிரி தரவு அடங்கும்:' : 'Includes Pre-Configured:'}
                  </b>
                  <ul style={{ margin: '6px 0 0 18px', padding: 0, color: '#15803D', fontSize: 13, lineHeight: 1.6 }}>
                    <li>{lang === 'ta' ? '500ml, 1L, 1.5L, 5L & 19L கேன் பொருட்கள்' : '500ml, 1L, 1.5L, 5L & 19L Bottled Water'}</li>
                    <li>{lang === 'ta' ? 'மாதிரி வாடிக்கையாளர்கள் மற்றும் இருப்பு நிலவரங்கள்' : 'Sample wholesale customer accounts & stock'}</li>
                    <li>{lang === 'ta' ? '3 பணியாளர் கணக்குகள் (உரிமையாளர், மேலாளர், பணியாளர்)' : '3 Staff Roles (Owner, Manager, Cashier)'}</li>
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleBootstrapTrial}
                  style={{
                    width: '100%',
                    padding: '14px 20px',
                    background: 'linear-gradient(135deg, #0284C7, #0369A1)',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: 14,
                    fontSize: 15,
                    fontWeight: 800,
                    cursor: 'pointer',
                    boxShadow: '0 4px 14px rgba(2, 132, 199, 0.3)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                  }}
                >
                  <Icon name="check" size={20} />
                  <span>{loading ? 'Initializing...' : lang === 'ta' ? 'மாதிரி கடையை ஏற்று' : 'Launch Demo Shop & Continue'}</span>
                </button>
              </div>
            ) : (
              <form onSubmit={handleBootstrapOwner} style={{ display: 'grid', gap: 14 }}>
                <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 700, color: '#334155' }}>
                  <span>{lang === 'ta' ? 'உரிமையாளர் பெயர் *' : 'Owner Name *'}</span>
                  <input
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder={lang === 'ta' ? 'எ.கா. சுரேஷ் நாதன்' : 'e.g. Suresh Nathan'}
                    style={{
                      padding: '11px 14px',
                      borderRadius: 10,
                      border: '1px solid #CBD5E1',
                      fontSize: 14,
                      outline: 'none',
                    }}
                  />
                </label>

                <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 700, color: '#334155' }}>
                  <span>{lang === 'ta' ? 'கடை பெயர் (English) *' : 'Shop Name (English) *'}</span>
                  <input
                    value={shopNameEn}
                    onChange={(e) => setShopNameEn(e.target.value)}
                    placeholder={lang === 'ta' ? 'எ.கா. Pure Life Water Wholesale' : 'e.g. Pure Life Water Wholesale'}
                    style={{
                      padding: '11px 14px',
                      borderRadius: 10,
                      border: '1px solid #CBD5E1',
                      fontSize: 14,
                      outline: 'none',
                    }}
                  />
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 700, color: '#334155' }}>
                    <span>{lang === 'ta' ? 'PIN (4-8 எண்கள்) *' : 'Owner PIN *'}</span>
                    <input
                      type="password"
                      inputMode="numeric"
                      value={setupPin}
                      onChange={(e) => setSetupPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                      placeholder="4 to 8 digits"
                      style={{
                        padding: '11px 14px',
                        borderRadius: 10,
                        border: '1px solid #CBD5E1',
                        fontSize: 14,
                        outline: 'none',
                      }}
                    />
                  </label>
                  <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 700, color: '#334155' }}>
                    <span>{lang === 'ta' ? 'PIN உறுதி *' : 'Confirm PIN *'}</span>
                    <input
                      type="password"
                      inputMode="numeric"
                      value={setupPinConfirm}
                      onChange={(e) => setSetupPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 8))}
                      placeholder={lang === 'ta' ? 'PIN மீண்டும் உள்ளிடுக' : 'Repeat PIN'}
                      style={{
                        padding: '11px 14px',
                        borderRadius: 10,
                        border: '1px solid #CBD5E1',
                        fontSize: 14,
                        outline: 'none',
                      }}
                    />
                  </label>
                </div>

                {error && (
                  <div
                    style={{
                      padding: '10px 14px',
                      borderRadius: 10,
                      background: '#FEF2F2',
                      border: '1px solid #FECACA',
                      color: '#DC2626',
                      fontSize: 13,
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <Icon name="warning" size={16} />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    marginTop: 8,
                    padding: '13px 20px',
                    background: '#0284C7',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: 12,
                    fontSize: 15,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {loading ? 'Creating...' : lang === 'ta' ? 'கடையைத் தொடங்கு' : 'Create Owner & Start'}
                </button>
              </form>
            )}
          </div>
        ) : (
          /* ================= STANDARD CLEAN LOGIN ================= */
          <div
            style={{
              width: '100%',
              maxWidth: 440,
              background: '#FFFFFF',
              borderRadius: 24,
              border: '1px solid #E2E8F0',
              boxShadow: '0 20px 45px rgba(15, 23, 42, 0.07)',
              padding: '36px 32px',
            }}
          >
            {/* Title */}
            <div style={{ textAlign: 'center', marginBottom: 24 }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 52,
                  height: 52,
                  borderRadius: 16,
                  background: '#F0F9FF',
                  color: '#0284C7',
                  marginBottom: 12,
                }}
              >
                <Icon name="bottle" size={26} />
              </div>
              <h1 style={{ fontSize: 22, fontWeight: 800, color: '#0F172A', margin: '0 0 4px' }}>
                {lang === 'ta' ? 'உள்நுழைவு' : 'Sign in to Shop'}
              </h1>
              <p style={{ color: '#64748B', fontSize: 13, margin: 0 }}>
                {lang === 'ta' ? 'உங்கள் கணக்கைத் தேர்ந்தெடுத்து PIN உள்ளிடவும்' : 'Select your staff account & enter PIN'}
              </p>
            </div>

            {/* Staff Selector Pills */}
            <div style={{ display: 'grid', gap: 8, marginBottom: 20 }}>
              {activeStaffList.map((staff) => {
                const isSelected = selectedStaff?.id === staff.id;
                const meta = roleMeta[staff.role] || roleMeta.employee;
                return (
                  <button
                    key={staff.id}
                    type="button"
                    onClick={() => {
                      setSelectedStaff(staff);
                      setPin('');
                      setError('');
                      speak(staff.name, staff.name_ta || staff.name);
                      focusPinInput();
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px 16px',
                      borderRadius: 14,
                      border: isSelected ? '2px solid #0284C7' : '1px solid #E2E8F0',
                      background: isSelected ? '#F0F9FF' : '#FFFFFF',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 10,
                          background: isSelected ? '#0284C7' : '#F1F5F9',
                          color: isSelected ? '#FFFFFF' : '#64748B',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Icon name={meta.icon} size={18} />
                      </span>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 14, color: isSelected ? '#0284C7' : '#0F172A' }}>
                          {lang === 'ta' && staff.name_ta ? staff.name_ta : staff.name}
                        </div>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>
                          {lang === 'ta' ? meta.labelTa : meta.labelEn}
                        </div>
                      </div>
                    </div>
                    {isSelected && (
                      <span style={{ color: '#0284C7' }}>
                        <Icon name="check" size={18} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* PIN Display Input */}
            <div style={{ marginBottom: 16 }}>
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
                    if (e.key === 'Enter' && selectedStaff && pin.length >= 4 && !loading) {
                      e.preventDefault();
                      submitPinLogin();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setPin('');
                      setError('');
                    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && activeStaffList.length > 1) {
                      e.preventDefault();
                      const idx = activeStaffList.findIndex((s) => s.id === selectedStaff?.id);
                      const nextIdx =
                        e.key === 'ArrowDown'
                          ? (idx + 1) % activeStaffList.length
                          : (idx - 1 + activeStaffList.length) % activeStaffList.length;
                      setSelectedStaff(activeStaffList[nextIdx]);
                      setPin('');
                      setError('');
                    }
                  }}
                  placeholder={lang === 'ta' ? 'PIN எண் உள்ளிடுக' : 'Enter PIN (4-8 digits)'}
                  style={{
                    flex: 1,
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
                  {showPin ? (lang === 'ta' ? 'மறை' : 'Hide') : (lang === 'ta' ? 'காட்டு' : 'Show')}
                </button>
              </div>
            </div>

            {/* Error Message */}
            {error && (
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 10,
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#DC2626',
                  fontSize: 13,
                  fontWeight: 700,
                  marginBottom: 16,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <Icon name="warning" size={16} />
                <span>{error}</span>
              </div>
            )}

            {/* Compact Keypad */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: 8,
                marginBottom: 20,
              }}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    if (error) setError('');
                    if (pin.length < 8) setPin(pin + String(n));
                    focusPinInput();
                  }}
                  style={{
                    padding: '12px 0',
                    background: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    borderRadius: 10,
                    fontSize: 18,
                    fontWeight: 700,
                    color: '#0F172A',
                    cursor: 'pointer',
                    transition: 'all 0.1s ease',
                  }}
                  onMouseDown={(e) => (e.currentTarget.style.background = '#E2E8F0')}
                  onMouseUp={(e) => (e.currentTarget.style.background = '#F8FAFC')}
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setPin('');
                  focusPinInput();
                }}
                style={{
                  padding: '12px 0',
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: 10,
                  fontSize: 13,
                  fontWeight: 800,
                  color: '#64748B',
                  cursor: 'pointer',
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
                style={{
                  padding: '12px 0',
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: 10,
                  fontSize: 18,
                  fontWeight: 700,
                  color: '#0F172A',
                  cursor: 'pointer',
                }}
              >
                0
              </button>
              <button
                type="button"
                onClick={() => {
                  if (error) setError('');
                  setPin((prev) => prev.slice(0, -1));
                  focusPinInput();
                }}
                style={{
                  padding: '12px 0',
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: 10,
                  fontSize: 16,
                  fontWeight: 700,
                  color: '#64748B',
                  cursor: 'pointer',
                }}
              >
                ⌫
              </button>
            </div>

            {/* Sign In Action Button */}
            <button
              type="button"
              disabled={!selectedStaff || pin.length < 4 || loading}
              onClick={() => submitPinLogin()}
              style={{
                width: '100%',
                padding: '14px 20px',
                background: !selectedStaff || pin.length < 4 || loading ? '#CBD5E1' : '#0284C7',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: 14,
                fontSize: 16,
                fontWeight: 800,
                cursor: !selectedStaff || pin.length < 4 || loading ? 'not-allowed' : 'pointer',
                boxShadow: !selectedStaff || pin.length < 4 || loading ? 'none' : '0 4px 14px rgba(2, 132, 199, 0.35)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                transition: 'all 0.15s ease',
              }}
            >
              <Icon name="check" size={20} />
              <span>{loading ? (lang === 'ta' ? 'உள்நுழைகிறது...' : 'Signing in...') : t('signIn')}</span>
            </button>

            {/* Demo accounts + Exit Demo: only while the shop is in trial (demo) mode */}
            {status?.trialMode && (
              <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px dashed #CBD5E1' }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: '#64748B', marginBottom: 8, textAlign: 'center' }}>
                  {lang === 'ta' ? 'மாதிரி கணக்குகள் (ஒரே அழுத்தில் உள்நுழைக)' : 'Demo accounts (one-click sign in)'}
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {DEMO_ACCOUNTS.map((acct) => {
                    const staff = activeStaffList.find((s) => s.id === acct.id);
                    if (!staff) return null;
                    const meta = roleMeta[staff.role] || roleMeta.employee;
                    return (
                      <button
                        key={acct.id}
                        type="button"
                        disabled={loading}
                        onClick={() => submitPinLogin(acct.pin, staff)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 14px',
                          borderRadius: 12,
                          border: '1px solid #BAE6FD',
                          background: '#F0F9FF',
                          color: '#0369A1',
                          fontWeight: 800,
                          fontSize: 13,
                          cursor: loading ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <span>{lang === 'ta' ? meta.labelTa : meta.labelEn}</span>
                        <span style={{ letterSpacing: '2px' }}>PIN {acct.pin}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowExitDemo((v) => !v);
                    setExitPin('');
                    setExitError('');
                  }}
                  style={{
                    display: 'block',
                    margin: '14px auto 0',
                    background: 'none',
                    border: 'none',
                    color: '#DC2626',
                    fontSize: 13,
                    fontWeight: 800,
                    textDecoration: 'underline',
                    cursor: 'pointer',
                  }}
                >
                  {lang === 'ta' ? 'மாதிரி கடையை முடித்து, என் உண்மையான கடையை அமை' : 'Exit Demo, set up my real shop'}
                </button>

                {showExitDemo && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: 14,
                      borderRadius: 12,
                      background: '#FEF2F2',
                      border: '1px solid #FECACA',
                      display: 'grid',
                      gap: 10,
                    }}
                  >
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#991B1B', lineHeight: 1.5 }}>
                      All demo data will be cleared. A backup copy of the demo is saved first. Enter the owner PIN to continue.
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#991B1B', lineHeight: 1.5 }}>
                      மாதிரி தரவு அனைத்தும் அழிக்கப்படும். முதலில் மாதிரி தரவின் நகல் சேமிக்கப்படும். தொடர உரிமையாளர் PIN உள்ளிடவும்.
                    </div>
                    <input
                      type="password"
                      inputMode="numeric"
                      value={exitPin}
                      onChange={(e) => {
                        setExitError('');
                        setExitPin(e.target.value.replace(/\D/g, '').slice(0, 8));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleExitDemo();
                        }
                      }}
                      placeholder={lang === 'ta' ? 'உரிமையாளர் PIN' : 'Owner PIN'}
                      style={{
                        padding: '10px 14px',
                        borderRadius: 10,
                        border: '1px solid #FCA5A5',
                        fontSize: 15,
                        fontWeight: 700,
                        letterSpacing: '4px',
                        outline: 'none',
                      }}
                    />
                    {exitError && (
                      <div style={{ color: '#DC2626', fontSize: 13, fontWeight: 700 }}>{exitError}</div>
                    )}
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => {
                          setShowExitDemo(false);
                          setExitPin('');
                          setExitError('');
                        }}
                        style={{
                          flex: 1,
                          padding: '10px 0',
                          borderRadius: 10,
                          border: '1px solid #CBD5E1',
                          background: '#FFFFFF',
                          color: '#475569',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {lang === 'ta' ? 'ரத்து' : 'Cancel'}
                      </button>
                      <button
                        type="button"
                        disabled={exitBusy || exitPin.length < 4}
                        onClick={handleExitDemo}
                        style={{
                          flex: 2,
                          padding: '10px 0',
                          borderRadius: 10,
                          border: 'none',
                          background: exitBusy || exitPin.length < 4 ? '#FCA5A5' : '#DC2626',
                          color: '#FFFFFF',
                          fontWeight: 800,
                          cursor: exitBusy || exitPin.length < 4 ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {exitBusy
                          ? lang === 'ta' ? 'அழிக்கிறது...' : 'Clearing...'
                          : lang === 'ta' ? 'உறுதி செய்து அழி' : 'Confirm and clear demo'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer
        style={{
          padding: '16px 32px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          color: '#94A3B8',
          fontSize: 12,
          fontWeight: 700,
        }}
      >
        <span>💧 {lang === 'ta' ? 'பாதுகாப்பான ஆஃப்லைன் மொத்த பில்லிங்' : 'Wholesale Bottled Water Billing System'}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#22C55E', display: 'inline-block' }} />
          {lang === 'ta' ? 'கடை சர்வர் இணைக்கப்பட்டுள்ளது' : 'Local Shop Database Online'}
        </span>
      </footer>
    </div>
  );
}
