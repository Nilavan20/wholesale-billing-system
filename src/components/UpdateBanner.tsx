import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { UpdateState } from '../types';

export function UpdateBanner() {
  const { lang, showToast } = useApp();
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.electronUpdater : undefined;
    if (!bridge) return;

    let mounted = true;
    bridge
      .getState()
      .then((initial) => {
        if (mounted) setUpdateState(initial);
      })
      .catch(() => {
        // ignore IPC startup race
      });

    const unsubscribe = bridge.onStateChange((next) => {
      if (mounted) setUpdateState(next);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  if (!updateState || updateState.postponed) return null;

  const isDownloading =
    updateState.status === 'available' || updateState.status === 'downloading';
  const isReady = updateState.status === 'downloaded';

  if (!isDownloading && !isReady) return null;

  const handleRestartAndInstall = async () => {
    const bridge = window.electronUpdater;
    if (!bridge || installing) return;
    setInstalling(true);
    try {
      const res = await bridge.restartAndInstall();
      if (!res.ok) {
        showToast(res.error || 'Could not start update installation.', 'error');
        setInstalling(false);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update installation failed.', 'error');
      setInstalling(false);
    }
  };

  const handlePostpone = async () => {
    const bridge = window.electronUpdater;
    if (!bridge) return;
    try {
      const next = await bridge.postponeUpdate();
      setUpdateState(next);
    } catch {
      // ignore
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        padding: '10px 20px',
        background: isReady ? '#ECFDF5' : '#EFF6FF',
        borderBottom: isReady ? '1px solid #A7F3D0' : '1px solid #BFDBFE',
        color: isReady ? '#065F46' : '#1E40AF',
        fontSize: 13,
        fontWeight: 700,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        <span>{isReady ? '✅' : '⬇️'}</span>
        <span>
          {isReady
            ? lang === 'ta'
              ? `புதிய பதிப்பு v${updateState.availableVersion} தயாராக உள்ளது (தற்போதையது v${updateState.currentVersion}).`
              : `Update v${updateState.availableVersion} is ready to install (current: v${updateState.currentVersion}).`
            : lang === 'ta'
              ? `புதிய பதிப்பு v${updateState.availableVersion ?? ''} பதிவிறக்கப்படுகிறது... ${updateState.downloadPercent}%`
              : `Downloading update v${updateState.availableVersion ?? ''} in background... ${updateState.downloadPercent}%`}
        </span>
      </div>

      {isDownloading && (
        <div
          style={{
            width: 140,
            height: 8,
            borderRadius: 999,
            background: '#DBEAFE',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${updateState.downloadPercent}%`,
              height: '100%',
              background: '#0284C7',
              transition: 'width 0.2s ease',
            }}
          />
        </div>
      )}

      {isReady && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            disabled={installing}
            onClick={handlePostpone}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #A7F3D0',
              background: '#FFFFFF',
              color: '#065F46',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {lang === 'ta' ? 'பின்னர் நினைவூட்டு' : 'Remind Me Later'}
          </button>
          <button
            type="button"
            disabled={installing}
            onClick={handleRestartAndInstall}
            style={{
              padding: '6px 14px',
              borderRadius: 8,
              border: 'none',
              background: '#059669',
              color: '#FFFFFF',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {installing
              ? lang === 'ta'
                ? 'காப்புப் பிரதி எடுக்கிறது...'
                : 'Backing up & Restarting...'
              : lang === 'ta'
                ? 'மறுதொடக்கம் செய்து புதுப்பி'
                : 'Restart to Update'}
          </button>
        </div>
      )}
    </div>
  );
}
