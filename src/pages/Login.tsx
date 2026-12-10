import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api, ApiError, type AuthStatusResponse } from '../services/api';
import type { IconName, Role, StaffUser } from '../types';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { LanguageButton } from '../components/LanguageButton';

const roleMeta: Record<Role, { labelEn: string; labelTa: string; badgeBg: string; badgeText: string; icon: IconName }> = {
  owner: { labelEn: 'Owner', labelTa: 'உரிமையாளர்', badgeBg: '#F3E8FF', badgeText: '#6D28D9', icon: 'crown' },
  manager: { labelEn: 'Manager', labelTa: 'மேலாளர்', badgeBg: '#E0F2FE', badgeText: '#0369A1', icon: 'box' },
  employee: { labelEn: 'Cashier / Staff', labelTa: 'பணியாளர்', badgeBg: '#FEF3C7', badgeText: '#B45309', icon: 'hand' },
};

function getInitials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function Login({
  onLogin,
}: {
  onLogin: (session: {
    token: string;
    id: string;
    role: Role;
    name: string;
    trialMode?: boolean;
    onboardingCompleted?: boolean;
    tutorialActive?: boolean;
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

  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 860 : false,
  );

  // First-Run Setup & New Business state
  const [setupMode, setSetupMode] = useState<'custom' | 'trial'>('custom');
  const [creatingBusiness, setCreatingBusiness] = useState(false);
  const [ownerName, setOwnerName] = useState('');
  const [shopNameEn, setShopNameEn] = useState('');
  const [shopNameTa, setShopNameTa] = useState('');
  const [phone, setPhone] = useState('');
  const [setupPin, setSetupPin] = useState('');
  const [setupPinConfirm, setSetupPinConfirm] = useState('');
  const [trialCreds, setTrialCreds] = useState<Array<{ name: string; role: Role; pin: string }> | null>(null);
  const [confirmResetTrial, setConfirmResetTrial] = useState(false);

  const focusPinInput = () => {
    requestAnimationFrame(() => {
      pinInputRef.current?.focus();
    });
  };

  useEffect(() => {
    const onResize = () => setIsCompactViewport(window.innerWidth < 860);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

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

  const activeStaffList = (status?.staff ?? []).filter((s) => s.is_active);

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
        onboardingCompleted: result.user.onboarding_completed,
        tutorialActive: result.tutorialActive ?? status?.tutorialActive,
      });
    } catch (err) {
      setPin('');
      focusPinInput();
      if (err instanceof ApiError && err.status === 423) {
        setError(
          lang === 'ta'
            ? 'அதிக தவறான முயற்சிகள். கணக்கு தற்காலிகமாக பூட்டப்பட்டுள்ளது.'
            : 'Too many failed attempts. Account temporarily locked.',
        );
        loadStatus();
      } else {
        setError(
          err instanceof Error
            ? err.message
            : lang === 'ta'
              ? 'தவறான PIN எண்'
              : 'Incorrect PIN. Please try again.',
        );
      }
    } finally {
      setLoading(false);
    }
  };

  // Global keyboard shortcuts when signed out on standard login
  useEffect(() => {
    if (!status?.initialized) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return;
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
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (activeStaffList.length > 1) {
          e.preventDefault();
          const idx = activeStaffList.findIndex((s) => s.id === selectedStaff?.id);
          const nextIdx =
            e.key === 'ArrowDown'
              ? (idx + 1) % activeStaffList.length
              : (idx - 1 + activeStaffList.length) % activeStaffList.length;
          setSelectedStaff(activeStaffList[nextIdx]);
          setPin('');
          setError('');
          focusPinInput();
        }
      } else if (e.key === 'Enter') {
        if (selectedStaff && pin.length >= 4 && !loading) {
          submitPinLogin();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [status?.initialized, selectedStaff, pin, loading, activeStaffList]);

  const handleBootstrapTrial = async () => {
    setLoading(true);
    setError('');
    try {
      const seeded = await api.bootstrapTrial();
      setTrialCreds(seeded.staff);
      showToast(
        lang === 'ta' ? 'மாதிரி கடை தயாரானது!' : 'Demo shop initialized. Select an account to sign in.',
        'success',
      );
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize demo shop');
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrapOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerName.trim() || !shopNameEn.trim()) {
      setError(
        lang === 'ta'
          ? 'உரிமையாளர் பெயர் மற்றும் கடை பெயர் தேவை'
          : 'Owner name and business name are required.',
      );
      return;
    }
    if (!/^\d{4,8}$/.test(setupPin)) {
      setError(
        lang === 'ta'
          ? 'PIN 4 முதல் 8 இலக்க எண்களாக இருக்க வேண்டும்'
          : 'Owner PIN must be 4 to 8 numeric digits.',
      );
      return;
    }
    if (setupPin !== setupPinConfirm) {
      setError(
        lang === 'ta'
          ? 'PIN இரண்டும் பொருந்தவில்லை'
          : 'PIN confirmation does not match.',
      );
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
      showToast(
        lang === 'ta' ? 'கடை வெற்றிகரமாக அமைக்கப்பட்டது!' : 'Business account created successfully.',
        'success',
      );
      onLogin({
        token: result.access_token,
        id: result.user.id,
        role: result.user.role,
        name: result.user.name,
        trialMode: false,
        onboardingCompleted: result.user.onboarding_completed ?? false,
        tutorialActive: false,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerName.trim() || !shopNameEn.trim()) {
      setError(
        lang === 'ta'
          ? 'உரிமையாளர் பெயர் மற்றும் வணிகப் பெயர் தேவை'
          : 'Owner name and business name are required.',
      );
      return;
    }
    if (!/^\d{4,8}$/.test(setupPin)) {
      setError(
        lang === 'ta'
          ? 'PIN 4 முதல் 8 இலக்க எண்களாக இருக்க வேண்டும்'
          : 'Owner PIN must be 4 to 8 numeric digits.',
      );
      return;
    }
    if (setupPin !== setupPinConfirm) {
      setError(
        lang === 'ta'
          ? 'PIN இரண்டும் பொருந்தவில்லை'
          : 'PIN confirmation does not match.',
      );
      return;
    }

    setLoading(true);
    setError('');
    try {
      const result = await api.createBusiness({
        nameEn: shopNameEn.trim(),
        nameTa: shopNameTa.trim(),
        phone: phone.trim(),
        ownerName: ownerName.trim(),
        pin: setupPin,
      });
      showToast(
        lang === 'ta' ? 'புதிய வணிகம் உருவாக்கப்பட்டது!' : 'New business workspace created.',
        'success',
      );
      onLogin({
        token: result.access_token,
        id: result.user.id,
        role: result.user.role,
        name: result.user.name,
        trialMode: false,
        onboardingCompleted: result.user.onboarding_completed ?? false,
        tutorialActive: false,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create business');
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchBusiness = async (businessId: string) => {
    if (!businessId || businessId === status?.activeBusinessId) return;
    setLoading(true);
    setError('');
    setPin('');
    try {
      await api.switchBusiness(businessId);
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch business');
    } finally {
      setLoading(false);
    }
  };

  const shopDisplayName =
    lang === 'ta'
      ? status?.shopNameTa || status?.shopNameEn || undefined
      : status?.shopNameEn || undefined;

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '10px 12px',
    borderRadius: 10,
    border: '1px solid #CBD5E1',
    fontSize: 14,
    color: '#0F172A',
    background: '#FFFFFF',
    outline: 'none',
    boxSizing: 'border-box',
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: '#F1F5F9',
        display: 'flex',
        flexDirection: 'column',
        fontFamily:
          '"Nunito Variable", "Noto Sans Tamil Variable", "Noto Sans Tamil", -apple-system, BlinkMacSystemFont, sans-serif',
      }}
    >
      {/* Top Utility Bar */}
      <header
        style={{
          height: 56,
          padding: '0 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#FFFFFF',
          borderBottom: '1px solid #E2E8F0',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Logo compact shopName={shopDisplayName} />
          <span style={{ fontWeight: 800, fontSize: 15, color: '#0F172A' }}>
            {shopDisplayName || 'Water Business Manager'}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <LanguageButton />
          <button
            type="button"
            onClick={() => setVoice(!voice)}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #CBD5E1',
              background: voice ? '#F0F9FF' : '#FFFFFF',
              color: voice ? '#0284C7' : '#475569',
              fontWeight: 700,
              fontSize: 12,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              cursor: 'pointer',
            }}
          >
            <Icon name="speaker" size={15} />
            <span>{voice ? t('on') : t('off')}</span>
          </button>
        </div>
      </header>

      {/* Main Split-Pane Workspace */}
      <main
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: isCompactViewport ? '16px 12px' : '24px 24px',
        }}
      >
        {loadingStatus ? (
          <div
            style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 18,
              padding: '36px 48px',
              textAlign: 'center',
              boxShadow: '0 12px 30px rgba(15, 23, 42, 0.06)',
            }}
          >
            <div style={{ color: '#0284C7', marginBottom: 10, display: 'flex', justifyContent: 'center' }}>
              <Icon name="bottle" size={30} />
            </div>
            <p style={{ color: '#475569', fontWeight: 700, margin: 0, fontSize: 14 }}>
              {lang === 'ta' ? 'கடை தரவுத்தளத்துடன் இணைகிறது...' : 'Connecting to local shop database...'}
            </p>
          </div>
        ) : (
          <div
            style={{
              width: '100%',
              maxWidth: !status?.initialized ? 520 : isCompactViewport ? 460 : 780,
              background: '#FFFFFF',
              borderRadius: 20,
              border: '1px solid #E2E8F0',
              boxShadow: '0 20px 50px rgba(15, 23, 42, 0.08)',
              overflow: 'hidden',
            }}
          >
            {/* AUTHENTICATION / FIRST-RUN SETUP PANEL */}
            <section
              style={{
                padding: isCompactViewport ? '20px 18px' : !status?.initialized ? '30px 32px' : '26px 28px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
              }}
            >
              {!status?.initialized ? (
                /* ================= FIRST-RUN OWNER SETUP ================= */
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 800,
                        color: '#0369A1',
                        background: '#E0F2FE',
                        padding: '4px 10px',
                        borderRadius: 999,
                      }}
                    >
                      {lang === 'ta' ? 'படி 1 / 2 · கடை அமைப்பு' : 'STEP 1 OF 2 · BUSINESS SETUP'}
                    </span>
                  </div>

                  <h1 style={{ fontSize: 22, fontWeight: 800, color: '#0F172A', margin: '0 0 4px' }}>
                    {lang === 'ta' ? 'வணக்கம்! கடையைத் தொடங்குங்கள்' : 'Welcome! Set Up Your Shop'}
                  </h1>
                  <p style={{ color: '#64748B', fontSize: 13, margin: '0 0 18px', lineHeight: 1.45 }}>
                    {lang === 'ta'
                      ? 'உங்கள் உரிமையாளர் கணக்கை உருவாக்கவும் அல்லது மாதிரி கடையுடன் சோதிக்கவும்.'
                      : 'Create your Owner account and business profile so receipts, stock, and staff permissions are ready.'}
                  </p>

                  {/* Mode Switcher */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
                      background: '#F1F5F9',
                      borderRadius: 10,
                      padding: 4,
                      marginBottom: 18,
                      gap: 4,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSetupMode('custom');
                        setError('');
                      }}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: 'none',
                        background: setupMode === 'custom' ? '#FFFFFF' : 'transparent',
                        color: setupMode === 'custom' ? '#0284C7' : '#64748B',
                        fontWeight: 800,
                        fontSize: 13,
                        boxShadow: setupMode === 'custom' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                      }}
                    >
                      <Icon name="store" size={15} />
                      <span>{lang === 'ta' ? 'தனிப்பயன் கடை' : 'Custom Shop'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSetupMode('trial');
                        setError('');
                      }}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: 'none',
                        background: setupMode === 'trial' ? '#FFFFFF' : 'transparent',
                        color: setupMode === 'trial' ? '#0284C7' : '#64748B',
                        fontWeight: 800,
                        fontSize: 13,
                        boxShadow: setupMode === 'trial' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                      }}
                    >
                      <Icon name="box" size={15} />
                      <span>{lang === 'ta' ? 'மாதிரி கடை (Demo)' : 'Quick Demo Setup'}</span>
                    </button>
                  </div>

                  {setupMode === 'trial' ? (
                    <div style={{ display: 'grid', gap: 16 }}>
                      <div
                        style={{
                          background: '#F0FDF4',
                          border: '1px solid #BBF7D0',
                          borderRadius: 12,
                          padding: '14px 16px',
                          fontSize: 13,
                          color: '#166534',
                        }}
                      >
                        <div style={{ fontWeight: 800, marginBottom: 6 }}>
                          {lang === 'ta' ? 'உடனடி மாதிரி தரவு அடங்கும்:' : 'Includes pre-configured sample data:'}
                        </div>
                        <ul style={{ margin: '0 0 0 18px', padding: 0, lineHeight: 1.6, color: '#15803D' }}>
                          <li>{lang === 'ta' ? '500ml, 1L, 1.5L, 5L & 19L குடிநீர் பொருட்கள்' : '500ml, 1L, 1.5L, 5L & 19L bottled water products'}</li>
                          <li>{lang === 'ta' ? 'மாதிரி வாடிக்கையாளர்கள் மற்றும் சரக்கு' : 'Sample wholesale customers & opening stock'}</li>
                          <li>{lang === 'ta' ? '3 பணியாளர் கணக்குகள் (உரிமையாளர், மேலாளர், பணியாளர்)' : '3 staff accounts (Owner, Manager, Cashier)'}</li>
                        </ul>
                      </div>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleBootstrapTrial}
                        style={{
                          width: '100%',
                          padding: '12px 18px',
                          background: '#0284C7',
                          color: '#FFFFFF',
                          border: 'none',
                          borderRadius: 12,
                          fontSize: 14,
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                        }}
                      >
                        <Icon name="check" size={18} />
                        <span>
                          {loading
                            ? lang === 'ta'
                              ? 'தயாராகிறது...'
                              : 'Initializing...'
                            : lang === 'ta'
                              ? 'மாதிரி கடையை ஏற்று'
                              : 'Launch Demo Shop & Continue'}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleBootstrapOwner} style={{ display: 'grid', gap: 12 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
                        <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
                          <span>{lang === 'ta' ? 'உரிமையாளர் பெயர் *' : 'Owner Name *'}</span>
                          <input
                            value={ownerName}
                            onChange={(e) => setOwnerName(e.target.value)}
                            placeholder={lang === 'ta' ? 'எ.கா. சுரேஷ்' : 'e.g. Suresh Nathan'}
                            style={inputStyle}
                          />
                        </label>
                        <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
                          <span>{lang === 'ta' ? 'கடை பெயர் *' : 'Business / Shop Name *'}</span>
                          <input
                            value={shopNameEn}
                            onChange={(e) => setShopNameEn(e.target.value)}
                            placeholder={lang === 'ta' ? 'எ.கா. Pure Water' : 'e.g. Pure Life Water'}
                            style={inputStyle}
                          />
                        </label>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
                        <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
                          <span>{lang === 'ta' ? 'தமிழ் கடை பெயர் (விருப்பம்)' : 'Shop Name (Tamil, optional)'}</span>
                          <input
                            value={shopNameTa}
                            onChange={(e) => setShopNameTa(e.target.value)}
                            placeholder={lang === 'ta' ? 'பில்லில் அச்சிட' : 'Printed on Tamil bills'}
                            style={inputStyle}
                          />
                        </label>
                        <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
                          <span>{lang === 'ta' ? 'தொலைபேசி (விருப்பம்)' : 'Phone (optional)'}</span>
                          <input
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="077 123 4567"
                            style={inputStyle}
                          />
                        </label>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
                        <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
                          <span>{lang === 'ta' ? 'உரிமையாளர் PIN (4-8 எண்கள்) *' : 'Owner PIN (4–8 digits) *'}</span>
                          <input
                            type="password"
                            inputMode="numeric"
                            value={setupPin}
                            onChange={(e) => setSetupPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                            placeholder="4 to 8 digits"
                            style={inputStyle}
                          />
                        </label>
                        <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: '#334155' }}>
                          <span>{lang === 'ta' ? 'PIN உறுதி *' : 'Confirm PIN *'}</span>
                          <input
                            type="password"
                            inputMode="numeric"
                            value={setupPinConfirm}
                            onChange={(e) => setSetupPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 8))}
                            placeholder={lang === 'ta' ? 'PIN மீண்டும் உள்ளிடுக' : 'Repeat PIN'}
                            style={inputStyle}
                          />
                        </label>
                      </div>

                      {error && (
                        <div
                          style={{
                            padding: '9px 12px',
                            borderRadius: 10,
                            background: '#FEF2F2',
                            border: '1px solid #FECACA',
                            color: '#DC2626',
                            fontSize: 12,
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                          }}
                        >
                          <Icon name="warning" size={15} />
                          <span>{error}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={loading}
                        style={{
                          marginTop: 4,
                          padding: '12px 18px',
                          background: '#0284C7',
                          color: '#FFFFFF',
                          border: 'none',
                          borderRadius: 12,
                          fontSize: 14,
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {loading
                          ? lang === 'ta'
                            ? 'உருவாக்குகிறது...'
                            : 'Creating account...'
                          : lang === 'ta'
                            ? 'உரிமையாளர் கணக்கை உருவாக்கு'
                            : 'Create Owner Account & Continue'}
                      </button>
                    </form>
                  )}
                </div>
              ) : (
                /* ================= STANDARD DESKTOP SIGN IN (USERS LEFT / LOGIN RIGHT) ================= */
                <>
                  {/* Active Business Switcher Bar */}
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '8px 12px',
                      marginBottom: 16,
                      borderRadius: 10,
                      background: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: '#475569' }}>
                        {lang === 'ta' ? 'வணிகம்:' : 'Business:'}
                      </span>
                      <select
                        value={status.activeBusinessId || ''}
                        onChange={(e) => handleSwitchBusiness(e.target.value)}
                        disabled={loading || creatingBusiness}
                        aria-label="Select business workspace"
                        style={{
                          padding: '5px 8px',
                          borderRadius: 7,
                          border: '1px solid #CBD5E1',
                          background: '#FFFFFF',
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: '#0F172A',
                        }}
                      >
                        {(status.businesses || []).map((b) => (
                          <option key={b.businessId} value={b.businessId}>
                            {lang === 'ta' && b.nameTa ? b.nameTa : b.nameEn}
                          </option>
                        ))}
                      </select>
                      {status.activeBusinessId && (
                        <span
                          title={`Business ID: ${status.activeBusinessId}${status.deviceId ? ` | Device ID: ${status.deviceId}` : ''}`}
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: '#0369A1',
                            background: '#E0F2FE',
                            border: '1px solid #BAE6FD',
                            borderRadius: 999,
                            padding: '2px 8px',
                            fontFamily: 'var(--font-mono, monospace)',
                          }}
                        >
                          ID: {status.activeBusinessId.slice(0, 8)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingBusiness((v) => !v);
                        setError('');
                      }}
                      style={{
                        padding: '5px 10px',
                        borderRadius: 7,
                        border: '1px solid #CBD5E1',
                        background: creatingBusiness ? '#E2E8F0' : '#FFFFFF',
                        color: '#0F172A',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {creatingBusiness
                        ? lang === 'ta'
                          ? 'உள்நுழைவுக்குத் திரும்பு'
                          : 'Back to Sign In'
                        : lang === 'ta'
                          ? '+ புதிய வணிகம்'
                          : '+ New Business'}
                    </button>
                  </div>

                  {creatingBusiness ? (
                    <form onSubmit={handleCreateBusiness} style={{ display: 'grid', gap: 12 }}>
                      <div style={{ fontSize: 15, fontWeight: 800, color: '#0F172A' }}>
                        {lang === 'ta' ? 'புதிய வணிகத்தை உருவாக்கவும்' : 'Create New Business Workspace'}
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                          {lang === 'ta' ? 'வணிகப் பெயர்' : 'Business Name'} *
                        </label>
                        <input
                          style={inputStyle}
                          value={shopNameEn}
                          onChange={(e) => setShopNameEn(e.target.value)}
                          placeholder="e.g. Thivi Water Branch 2"
                          required
                        />
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: isCompactViewport ? '1fr' : '1fr 1fr', gap: 10 }}>
                        <div>
                          <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                            {lang === 'ta' ? 'உரிமையாளர் பெயர்' : 'Owner Name'} *
                          </label>
                          <input
                            style={inputStyle}
                            value={ownerName}
                            onChange={(e) => setOwnerName(e.target.value)}
                            placeholder="Owner name"
                            required
                          />
                        </div>
                        <div>
                          <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                            {lang === 'ta' ? 'தொலைபேசி' : 'Phone'}
                          </label>
                          <input
                            style={inputStyle}
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="Optional"
                          />
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: isCompactViewport ? '1fr' : '1fr 1fr', gap: 10 }}>
                        <div>
                          <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                            {lang === 'ta' ? 'உரிமையாளர் PIN (4–8 எண்கள்)' : 'Owner PIN (4–8 digits)'} *
                          </label>
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={8}
                            style={inputStyle}
                            value={setupPin}
                            onChange={(e) => setSetupPin(e.target.value.replace(/\D/g, ''))}
                            required
                          />
                        </div>
                        <div>
                          <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                            {lang === 'ta' ? 'PIN உறுதிப்படுத்துக' : 'Confirm PIN'} *
                          </label>
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={8}
                            style={inputStyle}
                            value={setupPinConfirm}
                            onChange={(e) => setSetupPinConfirm(e.target.value.replace(/\D/g, ''))}
                            required
                          />
                        </div>
                      </div>
                      {error && (
                        <div style={{ color: '#DC2626', fontSize: 12.5, fontWeight: 700 }}>{error}</div>
                      )}
                      <button
                        type="submit"
                        disabled={loading}
                        style={{
                          padding: '10px 14px',
                          borderRadius: 10,
                          border: 'none',
                          background: '#0284C7',
                          color: '#FFFFFF',
                          fontWeight: 800,
                          fontSize: 14,
                          cursor: 'pointer',
                        }}
                      >
                        {loading
                          ? lang === 'ta'
                            ? 'உருவாக்கப்படுகிறது...'
                            : 'Creating...'
                          : lang === 'ta'
                            ? 'புதிய வணிகத்தை உருவாக்கு'
                            : 'Create Business Workspace'}
                      </button>
                    </form>
                  ) : (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: isCompactViewport ? '1fr' : 'minmax(250px, 1fr) minmax(290px, 1.05fr)',
                        gap: isCompactViewport ? 18 : 26,
                        alignItems: 'stretch',
                      }}
                    >
                  {/* LEFT COLUMN: Staff Accounts */}
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      borderRight: isCompactViewport ? 'none' : '1px solid #E2E8F0',
                      paddingRight: isCompactViewport ? 0 : 24,
                    }}
                  >
                    <div style={{ marginBottom: 14 }}>
                      <h1 style={{ fontSize: 21, fontWeight: 800, color: '#0F172A', margin: '0 0 3px' }}>
                        {lang === 'ta' ? 'மீண்டும் வருக' : 'Welcome back'}
                      </h1>
                      <p style={{ color: '#64748B', fontSize: 12.5, margin: 0 }}>
                        {lang === 'ta'
                          ? 'உங்கள் பணியாளர் கணக்கைத் தேர்ந்தெடுக்கவும்'
                          : 'Select your staff account on the left'}
                      </p>
                    </div>

                    {trialCreds && (
                      <div
                        style={{
                          marginBottom: 12,
                          padding: '9px 11px',
                          borderRadius: 10,
                          background: '#FFFBEB',
                          border: '1px solid #FDE68A',
                          fontSize: 11.5,
                          color: '#92400E',
                        }}
                      >
                        <strong style={{ display: 'block', marginBottom: 3 }}>
                          {lang === 'ta' ? 'மாதிரி கணக்கு PIN-கள்:' : 'Demo Account PINs:'}
                        </strong>
                        {trialCreds.map((c) => (
                          <div key={c.name}>
                            {c.name} ({c.role}): <strong>{c.pin}</strong>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Staff Selector Cards */}
                    <div
                      style={{
                        display: 'grid',
                        gap: 8,
                        maxHeight: isCompactViewport ? 180 : 300,
                        overflowY: 'auto',
                        alignContent: 'start',
                        flex: 1,
                      }}
                    >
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
                              padding: '10px 12px',
                              borderRadius: 12,
                              border: isSelected ? '2px solid #0284C7' : '1px solid #E2E8F0',
                              background: isSelected ? '#F0F9FF' : '#FFFFFF',
                              cursor: 'pointer',
                              textAlign: 'left',
                              transition: 'all 0.12s ease',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <span
                                style={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: 10,
                                  background: isSelected ? '#0284C7' : '#E2E8F0',
                                  color: isSelected ? '#FFFFFF' : '#334155',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontWeight: 800,
                                  fontSize: 12,
                                }}
                              >
                                {getInitials(staff.name)}
                              </span>
                              <div>
                                <div style={{ fontWeight: 800, fontSize: 14, color: '#0F172A' }}>
                                  {lang === 'ta' && staff.name_ta ? staff.name_ta : staff.name}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                                  <span
                                    style={{
                                      fontSize: 11,
                                      fontWeight: 800,
                                      padding: '1px 7px',
                                      borderRadius: 999,
                                      background: meta.badgeBg,
                                      color: meta.badgeText,
                                    }}
                                  >
                                    {lang === 'ta' ? meta.labelTa : meta.labelEn}
                                  </span>
                                  {staff.is_locked && (
                                    <span style={{ fontSize: 11, fontWeight: 700, color: '#DC2626' }}>
                                      {lang === 'ta' ? 'பூட்டப்பட்டது' : 'Locked'}
                                    </span>
                                  )}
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
                  </div>

                  {/* RIGHT COLUMN: PIN Input, Keypad & Sign In */}
                  <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                    {selectedStaff && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginBottom: 10,
                          padding: '6px 10px',
                          borderRadius: 10,
                          background: '#F8FAFC',
                          border: '1px solid #E2E8F0',
                          fontSize: 12.5,
                          color: '#334155',
                          fontWeight: 700,
                        }}
                      >
                        <span>
                          {lang === 'ta' ? 'கணக்கு:' : 'Signing in as:'}{' '}
                          <strong style={{ color: '#0F172A' }}>
                            {lang === 'ta' && selectedStaff.name_ta ? selectedStaff.name_ta : selectedStaff.name}
                          </strong>
                        </span>
                        <span style={{ fontSize: 11, color: '#0284C7', fontWeight: 800 }}>PIN</span>
                      </div>
                    )}

                  {/* PIN Input */}
                  <div style={{ marginBottom: 12 }}>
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
                        boxShadow: pinFocused ? '0 0 0 3px rgba(2, 132, 199, 0.12)' : 'none',
                        borderRadius: 12,
                        padding: '8px 12px',
                        cursor: 'text',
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
                          }
                        }}
                        placeholder={lang === 'ta' ? 'PIN உள்ளிடவும் (4-8 எண்கள்)' : 'Enter PIN (4–8 digits)'}
                        style={{
                          flex: 1,
                          border: 'none',
                          outline: 'none',
                          background: 'transparent',
                          fontSize: 16,
                          fontWeight: 800,
                          letterSpacing: showPin ? '0.15em' : '0.3em',
                          color: '#0F172A',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPin((v) => !v)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#64748B',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                          padding: '2px 6px',
                        }}
                      >
                        {showPin ? (lang === 'ta' ? 'மறை' : 'Hide') : lang === 'ta' ? 'காட்டு' : 'Show'}
                      </button>
                    </div>
                  </div>

                  {error && (
                    <div
                      style={{
                        marginBottom: 12,
                        padding: '8px 12px',
                        borderRadius: 10,
                        background: '#FEF2F2',
                        border: '1px solid #FECACA',
                        color: '#DC2626',
                        fontSize: 12,
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <Icon name="warning" size={15} />
                      <span>{error}</span>
                    </div>
                  )}

                  {/* Compact Numeric Keypad */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, marginBottom: 12 }}>
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                      <button
                        key={digit}
                        type="button"
                        onClick={() => {
                          setError('');
                          setPin((prev) => (prev.length < 8 ? prev + digit : prev));
                          focusPinInput();
                        }}
                        style={{
                          padding: '9px 0',
                          background: '#F8FAFC',
                          border: '1px solid #E2E8F0',
                          borderRadius: 8,
                          fontSize: 15,
                          fontWeight: 800,
                          color: '#0F172A',
                          cursor: 'pointer',
                        }}
                      >
                        {digit}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPin('');
                        setError('');
                        focusPinInput();
                      }}
                      style={{
                        padding: '9px 0',
                        background: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        borderRadius: 8,
                        fontSize: 12,
                        fontWeight: 800,
                        color: '#64748B',
                        cursor: 'pointer',
                      }}
                    >
                      {lang === 'ta' ? 'அழி' : 'Clear'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setPin((prev) => (prev.length < 8 ? prev + '0' : prev));
                        focusPinInput();
                      }}
                      style={{
                        padding: '9px 0',
                        background: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        borderRadius: 8,
                        fontSize: 15,
                        fontWeight: 800,
                        color: '#0F172A',
                        cursor: 'pointer',
                      }}
                    >
                      0
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setPin((prev) => prev.slice(0, -1));
                        focusPinInput();
                      }}
                      style={{
                        padding: '9px 0',
                        background: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        borderRadius: 8,
                        fontSize: 15,
                        fontWeight: 700,
                        color: '#64748B',
                        cursor: 'pointer',
                      }}
                    >
                      ⌫
                    </button>
                  </div>

                  {/* Sign In Button */}
                  <button
                    type="button"
                    disabled={!selectedStaff || pin.length < 4 || loading}
                    onClick={() => submitPinLogin()}
                    style={{
                      width: '100%',
                      padding: '12px 18px',
                      background: !selectedStaff || pin.length < 4 || loading ? '#CBD5E1' : '#0284C7',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: 12,
                      fontSize: 15,
                      fontWeight: 800,
                      cursor: !selectedStaff || pin.length < 4 || loading ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                    }}
                  >
                    <Icon name="check" size={18} />
                    <span>{loading ? (lang === 'ta' ? 'உள்நுழைகிறது...' : 'Signing in...') : t('signIn')}</span>
                  </button>

                  {status?.trialMode && (
                    <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px dashed #CBD5E1' }}>
                      {!confirmResetTrial ? (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => setConfirmResetTrial(true)}
                          style={{
                            width: '100%',
                            padding: '9px 12px',
                            background: '#FFFBEB',
                            color: '#B45309',
                            border: '1px solid #FDE68A',
                            borderRadius: 10,
                            fontSize: 12,
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {lang === 'ta'
                            ? 'டெமோவை நீக்கி உண்மையான கடையை உருவாக்கு'
                            : 'Exit Demo & Create Your Own Shop'}
                        </button>
                      ) : (
                        <div
                          style={{
                            padding: 10,
                            borderRadius: 10,
                            background: '#FEF2F2',
                            border: '1px solid #FECACA',
                            display: 'grid',
                            gap: 8,
                          }}
                        >
                          <div style={{ fontSize: 12, fontWeight: 700, color: '#991B1B' }}>
                            {lang === 'ta'
                              ? 'அனைத்து டெமோ தரவும் அழிக்கப்பட்டு புதிய கடை அமைப்பு திரை திறக்கப்படும்.'
                              : 'This will clear all demo data and open setup for your real shop.'}
                          </div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button
                              type="button"
                              disabled={loading}
                              onClick={async () => {
                                setLoading(true);
                                setError('');
                                try {
                                  await api.resetTrial();
                                  setConfirmResetTrial(false);
                                  setPin('');
                                  setTrialCreds(null);
                                  setSetupMode('custom');
                                  await loadStatus();
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Failed to reset demo shop');
                                } finally {
                                  setLoading(false);
                                }
                              }}
                              style={{
                                flex: 1,
                                padding: '8px 10px',
                                background: '#DC2626',
                                color: '#FFFFFF',
                                border: 'none',
                                borderRadius: 8,
                                fontSize: 12,
                                fontWeight: 800,
                                cursor: 'pointer',
                              }}
                            >
                              {lang === 'ta' ? 'ஆம், புதிய கடை அமை' : 'Yes, Reset & Create Shop'}
                            </button>
                            <button
                              type="button"
                              disabled={loading}
                              onClick={() => setConfirmResetTrial(false)}
                              style={{
                                padding: '8px 10px',
                                background: '#FFFFFF',
                                color: '#475569',
                                border: '1px solid #CBD5E1',
                                borderRadius: 8,
                                fontSize: 12,
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {lang === 'ta' ? 'ரத்து' : 'Cancel'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  </div>
                </div>
                  )}
                </>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
