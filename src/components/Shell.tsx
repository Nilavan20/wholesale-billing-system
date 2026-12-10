import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { IconName, Role, Screen } from '../types';
import { Icon } from './Icon';
import { LanguageButton } from './LanguageButton';
import { Logo } from './Logo';
import { UpdateBanner } from './UpdateBanner';

export function Shell({
  screen,
  setScreen,
  role,
  name,
  shopName,
  businessId,
  trialMode,
  onLock,
  onLogout,
  goHome,
  children,
}: {
  screen: Screen;
  setScreen: (s: Screen) => void;
  role: Role;
  name: string;
  shopName?: string;
  businessId?: string | null;
  trialMode?: boolean;
  onLock: () => void;
  onLogout: () => void;
  goHome: () => void;
  children: React.ReactNode;
}) {
  const { t, lang, voice, setVoice } = useApp();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [serverOnline, setServerOnline] = useState(true);

  useEffect(() => {
    let active = true;
    const checkHealth = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) setServerOnline(false);
        return;
      }
      fetch('/api/health')
        .then((r) => {
          if (active) setServerOnline(r.ok);
        })
        .catch(() => {
          if (active) setServerOnline(false);
        });
    };
    checkHealth();
    const timer = window.setInterval(checkHealth, 30000);
    window.addEventListener('online', checkHealth);
    window.addEventListener('offline', checkHealth);
    const onResize = () => {
      if (window.innerWidth > 768) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', checkHealth);
      window.removeEventListener('offline', checkHealth);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const navigateAndCloseMobile = (next: Screen) => {
    setScreen(next);
    setMobileMenuOpen(false);
  };

  const navItems: Array<{ id: Screen; icon: IconName; label: string; labelTa: string; ownerOnly?: boolean }> = [
    { id: 'home', icon: 'home', label: 'Dashboard', labelTa: 'முகப்புப் பலகை' },
    { id: 'sale', icon: 'sale', label: 'New Bill / Sales', labelTa: 'புதிய பில் / விற்பனை' },
    { id: 'stock', icon: 'stock', label: 'Stock Management', labelTa: 'சரக்கு மேலாண்மை' },
    { id: 'payments', icon: 'wallet', label: 'Credit & Payments', labelTa: 'கடன் & வசூல்' },
    { id: 'customers', icon: 'users', label: 'Customers', labelTa: 'வாடிக்கையாளர்கள்' },
    { id: 'reports', icon: 'chart', label: 'Reports', labelTa: 'அறிக்கைகள்' },
    { id: 'staff', icon: 'shield', label: 'Staff Management', labelTa: 'பணியாளர் மேலாண்மை', ownerOnly: true },
    { id: 'shop', icon: 'store', label: 'Business Profile', labelTa: 'வணிக விவரங்கள்', ownerOnly: true },
    { id: 'audit', icon: 'receipt', label: 'Activity Log', labelTa: 'செயல்பாட்டுப் பதிவு', ownerOnly: true },
    { id: 'settings', icon: 'lock', label: 'Settings & Security', labelTa: 'அமைப்புகள் & பாதுகாப்பு' },
  ];

  const roleLabelsTa: Record<Role, string> = {
    owner: 'உரிமையாளர்',
    manager: 'மேலாளர்',
    employee: 'பணியாளர்',
  };

  const visibleNav = navItems.filter((item) => !item.ownerOnly || role === 'owner');
  const currentNav = navItems.find((item) => item.id === screen);
  const currentTitle = currentNav ? (lang === 'ta' ? currentNav.labelTa : currentNav.label) : '';

  return (
    <div
      className={`wbm-layout ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${mobileMenuOpen ? 'mobile-menu-open' : ''}`}
    >
      {mobileMenuOpen && (
        <div
          className="wbm-sidebar-backdrop"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* 1. Left Sidebar Navigation */}
      <aside className="wbm-sidebar">
        {/* Sidebar Brand Header */}
        <div className="wbm-sidebar-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <button
            type="button"
            className="wbm-brand-btn"
            onClick={() => {
              goHome();
              setMobileMenuOpen(false);
            }}
            title={lang === 'ta' ? 'முகப்புப் பலகைக்குச் செல்க' : 'Go to Dashboard'}
          >
            <Logo shopName={shopName} light={true} compact={sidebarCollapsed} />
          </button>
          {mobileMenuOpen && (
            <button
              type="button"
              className="wbm-mobile-close"
              aria-label={lang === 'ta' ? 'பட்டியலை மூடு' : 'Close menu'}
              onClick={() => setMobileMenuOpen(false)}
            >
              ✕
            </button>
          )}
        </div>

        {/* Sidebar Nav Items */}
        <nav className="wbm-sidebar-nav" aria-label="Main Navigation">
          <div className="wbm-nav-section-title">
            {t('mainMenu')}
          </div>
          {visibleNav.map((item) => {
            const isActive = screen === item.id;
            const itemTitle = lang === 'ta' ? item.labelTa : item.label;
            return (
              <button
                key={item.id}
                type="button"
                className={`wbm-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => navigateAndCloseMobile(item.id)}
                title={itemTitle}
              >
                <span className="wbm-nav-icon">
                  <Icon name={item.icon} size={18} />
                </span>
                <span className="wbm-nav-label">
                  {itemTitle}
                </span>
                {isActive && <span className="wbm-nav-indicator" />}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer Controls */}
        <div className="wbm-sidebar-footer">
          <div className="wbm-sidebar-tools">
            <LanguageButton />
            <button
              type="button"
              className={`wbm-tool-btn ${voice ? 'active' : ''}`}
              onClick={() => setVoice(!voice)}
              title={
                lang === 'ta'
                  ? voice
                    ? 'குரல் அறிவிப்பை நிறுத்து'
                    : 'குரல் அறிவிப்பை இயக்கு'
                  : voice
                    ? 'Mute voice audio'
                    : 'Enable voice'
              }
            >
              <Icon name="speaker" size={14} />
              <span>{voice ? t('voiceOnLabel') : t('voiceOffLabel')}</span>
            </button>
          </div>

          <div className="wbm-db-status">
            <span
              className="wbm-status-dot"
              style={serverOnline ? undefined : { background: '#EF4444', boxShadow: '0 0 6px #EF4444' }}
            />
            <span>{serverOnline ? t('localDbOnline') : t('localDbOffline')}</span>
          </div>
          <div className="wbm-app-version">
            {lang === 'ta' ? 'குடிநீர் வணிக மேலாளர் v1.0.4' : 'Water Business Manager v1.0.4'}
          </div>
        </div>
      </aside>

      {/* 2. Main Viewport */}
      <div className="wbm-main-container">
        {/* Top Header Bar */}
        <header className="wbm-topbar">
          <div className="wbm-topbar-left">
            <button
              type="button"
              className="wbm-menu-toggle"
              aria-label={t('toggleSidebar')}
              title={t('toggleSidebar')}
              onClick={() => {
                if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                  setMobileMenuOpen((prev) => !prev);
                } else {
                  setSidebarCollapsed((prev) => !prev);
                }
              }}
            >
              ☰
            </button>
            <div className="wbm-breadcrumb">
              <span className="wbm-page-indicator">💧</span>
              <h1 className="wbm-topbar-title">{currentTitle}</h1>
            </div>
            {businessId && (
              <span
                title={`Business ID: ${businessId}`}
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
                ID: {businessId.slice(0, 8)}
              </span>
            )}
            {trialMode && (
              <span className="wbm-badge-trial">
                {t('trialMode')}
              </span>
            )}
          </div>

          <div className="wbm-topbar-right">
            {/* User Session Info Badge */}
            <div className="wbm-user-card">
              <span className={`wbm-role-pill role-${role}`}>
                {lang === 'ta' ? roleLabelsTa[role] : role.toUpperCase()}
              </span>
              <span className="wbm-user-name">{name}</span>
            </div>

            {/* Lock Terminal Button */}
            <button
              type="button"
              className="wbm-btn-lock"
              onClick={onLock}
              title={t('lockScreen')}
            >
              <Icon name="lock" size={14} />
              <span>{t('lock')}</span>
            </button>

            {/* Sign Out Button */}
            <button
              type="button"
              className="wbm-btn-signout"
              onClick={onLogout}
              title={t('signOut')}
            >
              <Icon name="logout" size={14} />
              <span>{t('signOut')}</span>
            </button>
          </div>
        </header>

        <UpdateBanner />

        {/* Content Canvas */}
        <main className="wbm-canvas">
          {children}
        </main>
      </div>
    </div>
  );
}
