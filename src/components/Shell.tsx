import React from 'react';
import { useApp } from '../context/AppContext';
import type { IconName, Role, Screen } from '../types';
import { Icon } from './Icon';
import { LanguageButton } from './LanguageButton';
import { Logo } from './Logo';

export function Shell({
  screen,
  setScreen,
  role,
  name,
  shopName,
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
  trialMode?: boolean;
  onLock: () => void;
  onLogout: () => void;
  goHome: () => void;
  children: React.ReactNode;
}) {
  const { t, lang, voice, setVoice } = useApp();

  const navItems: Array<{ id: Screen; icon: IconName; label: string; labelTa: string; ownerOnly?: boolean }> = [
    { id: 'home', icon: 'home', label: 'Dashboard', labelTa: 'முகப்பு' },
    { id: 'sale', icon: 'sale', label: 'New Bill / Sales', labelTa: 'விற்பனை & பில்' },
    { id: 'stock', icon: 'stock', label: 'Stock Management', labelTa: 'சரக்கு மேலாண்மை' },
    { id: 'payments', icon: 'wallet', label: 'Credit & Payments', labelTa: 'கடன் & கட்டணம்' },
    { id: 'customers', icon: 'users', label: 'Customers', labelTa: 'வாடிக்கையாளர்கள்' },
    { id: 'reports', icon: 'chart', label: 'Reports', labelTa: 'அறிக்கைகள்' },
    { id: 'staff', icon: 'shield', label: 'Staff Management', labelTa: 'பணியாளர்கள்', ownerOnly: true },
    { id: 'shop', icon: 'store', label: 'Business Profile', labelTa: 'கடை விவரங்கள்', ownerOnly: true },
    { id: 'audit', icon: 'receipt', label: 'Activity Log', labelTa: 'தணிக்கை பதிவு', ownerOnly: true },
  ];

  const visibleNav = navItems.filter((item) => !item.ownerOnly || role === 'owner');
  const currentNav = navItems.find((item) => item.id === screen);
  const currentTitle = currentNav ? (lang === 'ta' ? currentNav.labelTa : currentNav.label) : '';

  return (
    <div className="wbm-layout">
      {/* 1. Left Sidebar Navigation */}
      <aside className="wbm-sidebar">
        {/* Sidebar Brand Header */}
        <div className="wbm-sidebar-header">
          <button type="button" className="wbm-brand-btn" onClick={goHome} title="Go to Dashboard">
            <Logo shopName={shopName} light={true} />
          </button>
        </div>

        {/* Sidebar Nav Items */}
        <nav className="wbm-sidebar-nav" aria-label="Main Navigation">
          <div className="wbm-nav-section-title">
            {lang === 'ta' ? 'முதன்மை மெனு' : 'MAIN MENU'}
          </div>
          {visibleNav.map((item) => {
            const isActive = screen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`wbm-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => setScreen(item.id)}
              >
                <span className="wbm-nav-icon">
                  <Icon name={item.icon} size={18} />
                </span>
                <span className="wbm-nav-label">
                  {lang === 'ta' ? item.labelTa : item.label}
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
              title={voice ? 'Mute voice audio' : 'Enable voice'}
            >
              <Icon name="speaker" size={14} />
              <span>{voice ? 'Voice ON' : 'Voice OFF'}</span>
            </button>
          </div>

          <div className="wbm-db-status">
            <span className="wbm-status-dot" />
            <span>{lang === 'ta' ? 'கடை தரவுத்தளம் தயார்' : 'Local Shop DB Online'}</span>
          </div>
          <div className="wbm-app-version">
            Water Business Manager v1.0.0
          </div>
        </div>
      </aside>

      {/* 2. Main Viewport */}
      <div className="wbm-main-container">
        {/* Top Header Bar */}
        <header className="wbm-topbar">
          <div className="wbm-topbar-left">
            <div className="wbm-breadcrumb">
              <span className="wbm-page-indicator">💧</span>
              <h1 className="wbm-topbar-title">{currentTitle}</h1>
            </div>
            {trialMode && (
              <span className="wbm-badge-trial">
                {lang === 'ta' ? 'மாதிரி முறை' : 'Trial Mode'}
              </span>
            )}
          </div>

          <div className="wbm-topbar-right">
            {/* User Session Info Badge */}
            <div className="wbm-user-card">
              <span className={`wbm-role-pill role-${role}`}>
                {role.toUpperCase()}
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
              <span>{lang === 'ta' ? 'பூட்டு' : 'Lock'}</span>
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

        {/* Content Canvas */}
        <main className="wbm-canvas">
          {children}
        </main>
      </div>
    </div>
  );
}
