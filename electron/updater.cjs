const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');
const { PUBLIC_KEY_PEM } = require('./updater-public-key.cjs');

const GITHUB_OWNER = 'Nilavan20';
const GITHUB_REPO = 'wholesale-billing-system';
const APPROVED_UPDATE_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

function sanitizeUrlForLog(rawUrl) {
  try {
    const u = new URL(String(rawUrl));
    return `${u.protocol}//${u.hostname}${u.pathname}`;
  } catch {
    return '[invalid-url]';
  }
}

function assertApprovedUpdateUrl(rawUrl) {
  const u = new URL(String(rawUrl));
  if (u.protocol !== 'https:') {
    throw new Error(`ERR_UNAPPROVED_UPDATE_HOST: Non-HTTPS update URL rejected (${u.protocol}).`);
  }
  if (!APPROVED_UPDATE_HOSTS.has(u.hostname.toLowerCase())) {
    throw new Error(`ERR_UNAPPROVED_UPDATE_HOST: Unapproved update host rejected (${u.hostname}).`);
  }
  return u;
}

function formatUpdaterError(err) {
  const raw = err && err.message ? String(err.message) : String(err || 'Update check failed');
  const lower = raw.toLowerCase();
  if (
    lower.includes('err_manifest_signature') ||
    lower.includes('err_manifest_toctou') ||
    lower.includes('err_unapproved_update_host')
  ) {
    return 'Update could not be verified. Installation blocked.';
  }
  if (lower.includes('enospc') || lower.includes('no space left')) {
    return 'Update failed because there is not enough free disk space.';
  }
  if (lower.includes('401') || lower.includes('403') || lower.includes('unauthorized')) {
    return 'Update server rejected access (authentication required).';
  }
  if (
    lower.includes('err_connection_reset') ||
    lower.includes('econnreset') ||
    lower.includes('err_internet_disconnected') ||
    lower.includes('err_network_changed') ||
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('etimedout') ||
    lower.includes('eai_again') ||
    lower.includes('aborted') ||
    lower.includes('network')
  ) {
    return 'Update failed because the internet connection was interrupted. Working offline normally.';
  }
  if (lower.includes('404') || lower.includes('no published versions')) {
    return 'No published releases found yet on GitHub.';
  }
  return 'Update check failed. Please verify your internet connection and try again.';
}

function normalizeReleaseNotes(notes) {
  if (!notes) return null;
  if (typeof notes === 'string') return notes;
  if (Array.isArray(notes)) {
    return notes
      .map((item) => (item && typeof item.note === 'string' ? item.note : ''))
      .filter(Boolean)
      .join('\n');
  }
  return null;
}

function verifyEd25519Signature(manifestBuffer, signatureBase64, publicKeyPem) {
  if (!publicKeyPem || !publicKeyPem.trim()) return true;
  const sigBuf = Buffer.from(String(signatureBase64 || '').trim(), 'base64');
  if (sigBuf.length === 0) return false;
  return crypto.verify(null, manifestBuffer, publicKeyPem, sigBuf);
}

async function defaultFetchBuffer(url, logFn) {
  assertApprovedUpdateUrl(url);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Water-Business-Manager-Updater' },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
      });
      let finalHost = '';
      try {
        if (res.url) finalHost = new URL(res.url).hostname;
      } catch {
        // ignore
      }
      if (finalHost && !APPROVED_UPDATE_HOSTS.has(finalHost.toLowerCase())) {
        throw new Error(`ERR_UNAPPROVED_UPDATE_HOST: Redirected to unapproved host (${finalHost}).`);
      }
      if (typeof logFn === 'function') {
        logFn('INFO', `fetch ${sanitizeUrlForLog(url)} -> status=${res.status} host=${finalHost || 'direct'}`);
      }
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} fetching ${sanitizeUrlForLog(url)}`);
        err.status = res.status;
        throw err;
      }
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastErr = err;
      if (err && (err.status === 404 || err.status === 401 || err.status === 403)) {
        throw err;
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }
  throw lastErr;
}

async function resolveManifestUrlsForChannel(channel, fetchImpl) {
  const ymlFile = channel === 'beta' ? 'beta.yml' : 'latest.yml';
  if (channel !== 'beta') {
    const base = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest/download`;
    return {
      manifestUrl: `${base}/${ymlFile}`,
      sigUrl: `${base}/${ymlFile}.sig`,
    };
  }

  // For beta channel, find the newest prerelease/release containing beta.yml via GitHub API
  const apiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=10`;
  const rawJson = await fetchImpl(apiUrl);
  const releases = JSON.parse(rawJson.toString('utf8'));
  for (const rel of Array.isArray(releases) ? releases : []) {
    if (rel.draft) continue;
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const manifestAsset = assets.find((a) => a.name === ymlFile);
    const sigAsset = assets.find((a) => a.name === `${ymlFile}.sig`);
    if (manifestAsset) {
      return {
        manifestUrl: manifestAsset.browser_download_url,
        sigUrl: sigAsset ? sigAsset.browser_download_url : null,
      };
    }
  }
  const err = new Error('No published versions on beta channel');
  err.status = 404;
  throw err;
}

function loadSavedChannel(configPath) {
  if (!configPath) return 'stable';
  try {
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (parsed && parsed.channel === 'beta') return 'beta';
    }
  } catch {
    // fallback to stable
  }
  return 'stable';
}

function saveChannel(configPath, channel) {
  if (!configPath) return;
  try {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify({ channel }, null, 2), 'utf8');
  } catch {
    // ignore persistence failure
  }
}

function createUpdaterController({
  app,
  ipcMain,
  autoUpdater,
  getMainWindow,
  beforeInstall,
  publicKeyPem = PUBLIC_KEY_PEM,
  fetchBuffer = defaultFetchBuffer,
  configPath,
}) {
  const currentVersion = typeof app.getVersion === 'function' ? app.getVersion() : '1.0.0';
  const isPackaged = Boolean(app.isPackaged);
  const resolvedConfigPath =
    configPath ||
    (typeof app.getPath === 'function'
      ? path.join(app.getPath('userData'), 'updater-config.json')
      : null);

  let currentChannel = loadSavedChannel(resolvedConfigPath);
  const manifestSigningEnabled = Boolean(publicKeyPem && publicKeyPem.trim());

  function logUpdater(level, message) {
    if (!resolvedConfigPath) return;
    try {
      const logsDir = path.join(path.dirname(resolvedConfigPath), 'logs');
      fs.mkdirSync(logsDir, { recursive: true });
      const logFile = path.join(logsDir, 'updater.log');
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > 262144) {
        fs.writeFileSync(logFile, '', 'utf8');
      }
      fs.appendFileSync(logFile, `[${new Date().toISOString()}] [${level}] ${String(message)}\n`, 'utf8');
    } catch {
      // never fail update logic due to diagnostic logging
    }
  }

  let state = {
    status: 'idle',
    currentVersion,
    availableVersion: null,
    releaseNotes: null,
    downloadPercent: 0,
    transferredBytes: 0,
    totalBytes: 0,
    postponed: false,
    lastCheckedAt: null,
    error: null,
    isPackaged,
    channel: currentChannel,
    manifestSigningEnabled,
  };

  let checkInFlight = false;
  let lastManualCheck = false;
  let postponedVersion = null;
  let startupTimer = null;

  function applyChannelToAutoUpdater(channel) {
    autoUpdater.channel = channel === 'beta' ? 'beta' : 'latest';
    autoUpdater.allowPrerelease = channel === 'beta';
  }

  function emitState() {
    const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
    if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
      win.webContents.send('updater:state', { ...state });
    }
  }

  function updateState(patch) {
    state = { ...state, ...patch };
    emitState();
    return { ...state };
  }

  // Configure electron-updater security & behavior defaults.
  // When Ed25519 manifest signing is enabled, disable autoDownload so we can
  // verify autoUpdater's updateInfo matches the signed manifest before downloading (anti-TOCTOU).
  autoUpdater.autoDownload = !manifestSigningEnabled;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  applyChannelToAutoUpdater(currentChannel);

  autoUpdater.on('checking-for-update', () => {
    updateState({
      status: 'checking',
      error: null,
      lastCheckedAt: new Date().toISOString(),
    });
  });

  autoUpdater.on('update-available', (info) => {
    const nextVersion = info && info.version ? String(info.version) : null;
    const isSamePostponed = Boolean(nextVersion && postponedVersion === nextVersion && !lastManualCheck);
    updateState({
      status: 'available',
      availableVersion: nextVersion,
      releaseNotes: normalizeReleaseNotes(info && info.releaseNotes),
      downloadPercent: 0,
      transferredBytes: 0,
      totalBytes: 0,
      postponed: isSamePostponed,
      error: null,
    });
  });

  autoUpdater.on('update-not-available', () => {
    updateState({
      status: 'not-available',
      availableVersion: null,
      releaseNotes: null,
      downloadPercent: 0,
      transferredBytes: 0,
      totalBytes: 0,
      postponed: false,
      error: null,
      lastCheckedAt: new Date().toISOString(),
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    const percent =
      progress && typeof progress.percent === 'number'
        ? Math.max(0, Math.min(100, Math.round(progress.percent)))
        : 0;
    updateState({
      status: 'downloading',
      downloadPercent: percent,
      transferredBytes: Number((progress && progress.transferred) || 0),
      totalBytes: Number((progress && progress.total) || 0),
      error: null,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    const nextVersion = info && info.version ? String(info.version) : state.availableVersion;
    const shouldStayPostponed = Boolean(nextVersion && postponedVersion === nextVersion && !lastManualCheck);
    updateState({
      status: 'downloaded',
      availableVersion: nextVersion,
      releaseNotes: normalizeReleaseNotes(info && info.releaseNotes) || state.releaseNotes,
      downloadPercent: 100,
      postponed: shouldStayPostponed,
      error: null,
    });
  });

  autoUpdater.on('error', (err) => {
    updateState({
      status: 'error',
      error: formatUpdaterError(err),
    });
  });

  async function verifyRemoteManifestIfEnabled() {
    if (!manifestSigningEnabled) return null;
    logUpdater('INFO', `verifyRemoteManifestIfEnabled channel=${currentChannel}`);
    const { manifestUrl, sigUrl } = await resolveManifestUrlsForChannel(currentChannel, (u) =>
      fetchBuffer(u, logUpdater),
    );
    if (!sigUrl) {
      throw new Error('ERR_MANIFEST_SIGNATURE_MISSING: Update manifest signature (.sig) not found.');
    }
    const [manifestBytes, sigBytes] = await Promise.all([
      fetchBuffer(manifestUrl, logUpdater),
      fetchBuffer(sigUrl, logUpdater),
    ]);
    const valid = verifyEd25519Signature(manifestBytes, sigBytes.toString('utf8'), publicKeyPem);
    logUpdater('INFO', `signature verification result=${valid}`);
    if (!valid) {
      throw new Error('ERR_MANIFEST_SIGNATURE_INVALID: Update manifest Ed25519 signature verification failed.');
    }
    const parsed = yaml.load(manifestBytes.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || !parsed.version || !parsed.path) {
      throw new Error('ERR_MANIFEST_SIGNATURE_INVALID: Parsed manifest is missing required fields.');
    }
    return parsed;
  }

  function assertUpdateInfoMatchesSignedManifest(updateInfo, signedManifest) {
    if (!signedManifest || !updateInfo) return;
    if (String(updateInfo.version || '') !== String(signedManifest.version || '')) {
      throw new Error(
        `ERR_MANIFEST_TOCTOU_MISMATCH: Expected signed version ${signedManifest.version}, got ${updateInfo.version}.`,
      );
    }
    if (
      signedManifest.path != null &&
      String(updateInfo.path || '') !== String(signedManifest.path)
    ) {
      throw new Error(
        `ERR_MANIFEST_TOCTOU_MISMATCH: Expected signed path ${signedManifest.path}, got ${updateInfo.path}.`,
      );
    }
    const signedFiles = Array.isArray(signedManifest.files) ? signedManifest.files : [];
    const infoFiles = Array.isArray(updateInfo.files) ? updateInfo.files : [];
    if (signedFiles.length !== infoFiles.length) {
      throw new Error('ERR_MANIFEST_TOCTOU_MISMATCH: File count mismatch against signed manifest.');
    }
    for (let i = 0; i < signedFiles.length; i++) {
      if (String(infoFiles[i].url || '') !== String(signedFiles[i].url || '')) {
        throw new Error('ERR_MANIFEST_TOCTOU_MISMATCH: File URL mismatch against signed manifest.');
      }
      if (
        signedFiles[i].size != null &&
        Number(infoFiles[i].size) !== Number(signedFiles[i].size)
      ) {
        throw new Error('ERR_MANIFEST_TOCTOU_MISMATCH: File size mismatch against signed manifest.');
      }
      if (String(infoFiles[i].sha512 || '') !== String(signedFiles[i].sha512 || '')) {
        throw new Error('ERR_MANIFEST_TOCTOU_MISMATCH: File SHA-512 mismatch against signed manifest.');
      }
    }
  }

  async function checkForUpdates({ manual = false } = {}) {
    if (!isPackaged) {
      return {
        ok: false,
        error: 'Automatic updates are only available in the installed Windows desktop app.',
      };
    }

    if (checkInFlight) {
      return { ok: true };
    }

    if (state.status === 'downloaded' && manual) {
      postponedVersion = null;
      updateState({ postponed: false });
      return { ok: true };
    }

    checkInFlight = true;
    lastManualCheck = Boolean(manual);
    if (manual) {
      postponedVersion = null;
      updateState({ postponed: false, error: null });
    }

    try {
      const signedManifest = await verifyRemoteManifestIfEnabled();
      const result = await autoUpdater.checkForUpdates();
      if (manifestSigningEnabled && signedManifest && result && result.updateInfo) {
        assertUpdateInfoMatchesSignedManifest(result.updateInfo, signedManifest);
        if (state.status === 'available' && typeof autoUpdater.downloadUpdate === 'function') {
          await autoUpdater.downloadUpdate();
        }
      }
      return { ok: true };
    } catch (err) {
      logUpdater('ERROR', `checkForUpdates failed: ${err && err.message ? err.message : String(err)}`);
      const msg = formatUpdaterError(err);
      updateState({ status: 'error', error: msg });
      return { ok: false, error: msg };
    } finally {
      checkInFlight = false;
    }
  }

  function setChannel(nextChannel) {
    const normalized = nextChannel === 'beta' ? 'beta' : 'stable';
    currentChannel = normalized;
    saveChannel(resolvedConfigPath, normalized);
    applyChannelToAutoUpdater(normalized);
    postponedVersion = null;
    return updateState({
      channel: normalized,
      postponed: false,
      error: null,
      status: state.status === 'downloaded' ? 'downloaded' : 'idle',
    });
  }

  function postponeUpdate() {
    if (state.availableVersion) {
      postponedVersion = state.availableVersion;
    }
    return updateState({ postponed: true });
  }

  async function restartAndInstall() {
    if (state.status !== 'downloaded') {
      return { ok: false, error: 'No downloaded update is ready to install.' };
    }

    if (typeof beforeInstall === 'function') {
      const prep = await beforeInstall({
        currentVersion: state.currentVersion,
        availableVersion: state.availableVersion,
      });
      if (!prep || prep.ok !== true) {
        const msg =
          (prep && prep.error) ||
          'Pre-update database backup failed. Update aborted to protect your data.';
        updateState({ error: msg });
        return { ok: false, error: msg };
      }
    }

    autoUpdater.quitAndInstall(false, true);
    return { ok: true };
  }

  function registerIpc() {
    ipcMain.handle('updater:get-state', () => ({ ...state }));
    ipcMain.handle('updater:check', () => checkForUpdates({ manual: true }));
    ipcMain.handle('updater:postpone', () => postponeUpdate());
    ipcMain.handle('updater:install', () => restartAndInstall());
    ipcMain.handle('updater:set-channel', (_event, channel) => setChannel(channel));
  }

  function scheduleStartupCheck(delayMs = 4000) {
    if (!isPackaged) return;
    if (startupTimer) clearTimeout(startupTimer);
    startupTimer = setTimeout(() => {
      checkForUpdates({ manual: false }).catch(() => {
        // Offline / GitHub unreachable must never crash or block startup
      });
    }, delayMs);
  }

  function dispose() {
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
  }

  return {
    getState: () => ({ ...state }),
    checkForUpdates,
    setChannel,
    postponeUpdate,
    restartAndInstall,
    registerIpc,
    scheduleStartupCheck,
    dispose,
  };
}

module.exports = {
  APPROVED_UPDATE_HOSTS,
  createUpdaterController,
  formatUpdaterError,
  sanitizeUrlForLog,
  assertApprovedUpdateUrl,
  verifyEd25519Signature,
};
