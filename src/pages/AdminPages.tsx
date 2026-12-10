import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import type { Role, ShopDetailsConfig, StaffUser, UpdateState } from '../types';
import { Icon } from '../components/Icon';

export function StaffPage({ token }: { token: string }) {
  const { lang, showToast } = useApp();
  const [staff, setStaff] = useState<StaffUser[]>([]);
  const [name, setName] = useState('');
  const [nameTa, setNameTa] = useState('');
  const [role, setRole] = useState<Role>('employee');
  const [pin, setPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [resetTarget, setResetTarget] = useState<StaffUser | null>(null);
  const [resetPinVal, setResetPinVal] = useState('');

  const loadStaff = () => {
    api
      .get<StaffUser[]>('/staff', token)
      .then((rows) => setStaff(Array.isArray(rows) ? rows : []))
      .catch((err) => showToast(err instanceof Error ? err.message : 'Failed to load staff', 'error'));
  };

  useEffect(() => {
    loadStaff();
  }, [token]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !/^\d{4,8}$/.test(pin)) {
      showToast(lang === 'ta' ? 'பெயர் மற்றும் 4-8 இலக்க PIN தேவை' : 'Name and 4-8 digit PIN required', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.post('/staff', { name: name.trim(), name_ta: nameTa.trim(), role, pin }, token);
      showToast(lang === 'ta' ? 'பணியாளர் சேர்க்கப்பட்டார்.' : 'Staff member added.', 'success');
      setName('');
      setNameTa('');
      setPin('');
      loadStaff();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add staff', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateStaff = async (member: StaffUser, patch: { role?: Role; is_active?: boolean }) => {
    try {
      await api.put(`/staff/${member.id}`, patch, token);
      showToast(lang === 'ta' ? 'பணியாளர் புதுப்பிக்கப்பட்டார்.' : 'Staff account updated.', 'success');
      loadStaff();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update staff', 'error');
    }
  };

  const handleResetPin = async () => {
    if (!resetTarget || !/^\d{4,8}$/.test(resetPinVal)) {
      showToast(lang === 'ta' ? '4-8 இலக்க PIN உள்ளிடவும்' : 'Enter a 4-8 digit PIN', 'error');
      return;
    }
    try {
      await api.post(`/staff/${resetTarget.id}/reset-pin`, { pin: resetPinVal }, token);
      showToast(
        lang === 'ta'
          ? 'PIN மாற்றப்பட்டது மற்றும் பழைய அமர்வுகள் நீக்கப்பட்டன.'
          : 'PIN reset and existing sessions revoked.',
        'success',
      );
      setResetTarget(null);
      setResetPinVal('');
      loadStaff();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to reset PIN', 'error');
    }
  };

  return (
    <div className="workflow-page inside-scroll">
      <div className="page-title compact">
        <div>
          <p className="eyebrow">{lang === 'ta' ? 'உரிமையாளர் மட்டும்' : 'OWNER ONLY'}</p>
          <h1>{lang === 'ta' ? 'பணியாளர்கள் & PIN மேலாண்மை' : 'Staff & PIN Management'}</h1>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.2fr)', gap: 16, alignItems: 'start' }}>
        <form className="workflow-card" data-tour="staff-create-form" onSubmit={handleCreate} style={{ display: 'grid', gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
            {lang === 'ta' ? 'புதிய பணியாளர் சேர்க்க' : 'Add Staff Account'}
          </h3>
          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>{lang === 'ta' ? 'பெயர் (English) *' : 'Name (English) *'}</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={lang === 'ta' ? 'எ.கா. Karthik' : 'e.g. Karthik'}
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
            />
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>{lang === 'ta' ? 'தமிழ் பெயர்' : 'Tamil Name'}</span>
            <input
              value={nameTa}
              onChange={(e) => setNameTa(e.target.value)}
              placeholder={lang === 'ta' ? 'எ.கா. கார்த்திக்' : 'e.g. Karthik (Tamil)'}
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
            />
          </label>
          <div className="form-row-2">
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
              <span>{lang === 'ta' ? 'பதவி' : 'Role'}</span>
              <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <option value="employee">{lang === 'ta' ? 'காசாளர் / பணியாளர்' : 'Cashier / Staff'}</option>
                <option value="manager">{lang === 'ta' ? 'மேலாளர்' : 'Manager'}</option>
                <option value="owner">{lang === 'ta' ? 'உரிமையாளர்' : 'Owner'}</option>
              </select>
            </label>
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
              <span>{lang === 'ta' ? 'PIN (4-8 எண்கள்) *' : 'PIN (4-8 digits) *'}</span>
              <input
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="4-8 digits"
                style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
              />
            </label>
          </div>
          <button type="submit" className="primary-action" disabled={saving} style={{ marginTop: 4 }}>
            <Icon name="plus" size={18} />
            <span>{saving ? '...' : lang === 'ta' ? 'பணியாளர் சேர்க்க' : 'Create Staff Account'}</span>
          </button>
        </form>

        <div className="workflow-card" style={{ display: 'grid', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
            {lang === 'ta' ? 'கடை பணியாளர்கள்' : 'Shop Staff Accounts'} ({staff.length})
          </h3>

          {resetTarget && (
            <div className="inline-confirm-bar">
              <span>
                {lang === 'ta' ? `${resetTarget.name} புதிய PIN:` : `New PIN for ${resetTarget.name}:`}
              </span>
              <div className="inline-confirm-actions">
                <input
                  type="password"
                  inputMode="numeric"
                  value={resetPinVal}
                  onChange={(e) => setResetPinVal(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="4-8 digits"
                  style={{ width: 110, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff' }}
                />
                <button
                  type="button"
                  onClick={handleResetPin}
                  style={{ padding: '6px 12px', borderRadius: 6, border: 'none', background: '#2864dc', color: '#fff', fontWeight: 800 }}
                >
                  {lang === 'ta' ? 'மாற்று' : 'Save PIN'}
                </button>
                <button type="button" className="btn-cancel" onClick={() => setResetTarget(null)}>
                  {lang === 'ta' ? 'ரத்து' : 'Cancel'}
                </button>
              </div>
            </div>
          )}

          {staff.map((m) => (
            <div
              key={m.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                padding: '12px 14px',
                borderRadius: 12,
                border: '1px solid #e2e8f0',
                background: m.is_active ? '#fff' : '#f8fafc',
                opacity: m.is_active ? 1 : 0.7,
              }}
            >
              <div>
                <b style={{ fontSize: 15 }}>
                  {lang === 'ta' && m.name_ta ? m.name_ta : m.name}
                </b>
                <small style={{ display: 'block', color: '#64748b', fontWeight: 700 }}>
                  {lang === 'ta'
                    ? `${m.role === 'owner' ? 'உரிமையாளர்' : m.role === 'manager' ? 'மேலாளர்' : 'பணியாளர்'} • ${m.is_active ? 'செயலில்' : 'முடக்கப்பட்டது'}${m.is_locked ? ' • பூட்டப்பட்டுள்ளது' : ''}`
                    : `${m.role.toUpperCase()} • ${m.is_active ? 'Active' : 'Disabled'}${m.is_locked ? ' • LOCKED' : ''}`}
                </small>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  value={m.role}
                  onChange={(e) => handleUpdateStaff(m, { role: e.target.value as Role })}
                  style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12, fontWeight: 700 }}
                >
                  <option value="employee">{lang === 'ta' ? 'பணியாளர்' : 'Employee'}</option>
                  <option value="manager">{lang === 'ta' ? 'மேலாளர்' : 'Manager'}</option>
                  <option value="owner">{lang === 'ta' ? 'உரிமையாளர்' : 'Owner'}</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setResetTarget(m);
                    setResetPinVal('');
                  }}
                  style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', fontSize: 12, fontWeight: 700 }}
                >
                  {lang === 'ta' ? 'PIN மாற்று' : 'Reset PIN'}
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateStaff(m, { is_active: !m.is_active })}
                  className={m.is_active ? 'btn-danger-outline' : 'btn-modify-large'}
                  style={{ padding: '6px 10px', fontSize: 12 }}
                >
                  {m.is_active ? (lang === 'ta' ? 'முடக்கு' : 'Disable') : lang === 'ta' ? 'இயக்கு' : 'Enable'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ShopDetailsPage({
  token,
  onShopUpdated,
}: {
  token: string;
  onShopUpdated?: (shop: ShopDetailsConfig) => void;
}) {
  const { lang, showToast } = useApp();
  const [form, setForm] = useState<ShopDetailsConfig>({
    name_en: '',
    name_ta: '',
    address_en: '',
    address_ta: '',
    phone: '',
    tax_id: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get<ShopDetailsConfig>('/shop-details', token)
      .then((data) => setForm(data))
      .catch(() => {});
  }, [token]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.put<ShopDetailsConfig>('/shop-details', form, token);
      setForm(updated);
      if (onShopUpdated) onShopUpdated(updated);
      showToast(
        lang === 'ta'
          ? 'கடை விவரங்கள் சேமிக்கப்பட்டன (புதிய பில்களுக்கு மட்டும்).'
          : 'Shop details saved for future invoices.',
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save shop details', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="workflow-page inside-scroll">
      <div className="page-title compact">
        <div>
          <p className="eyebrow">{lang === 'ta' ? 'உரிமையாளர் மட்டும்' : 'OWNER ONLY'}</p>
          <h1>{lang === 'ta' ? 'கடை விவரங்கள்' : 'Shop Details'}</h1>
        </div>
      </div>

      <form className="workflow-card narrow" data-tour="business-profile-form" onSubmit={handleSave} style={{ display: 'grid', gap: 14 }}>
        <p style={{ margin: 0, fontSize: 13, color: '#64748b', fontWeight: 700 }}>
          {lang === 'ta'
            ? 'இங்கே உள்ளிடும் கடை விவரங்கள் புதிய பில்களில் மட்டும் இடம்பெறும். பழைய பில்களின் நகல் மாறாது.'
            : 'Configured details appear on newly created invoices only. Historical invoice snapshots remain untouched.'}
        </p>

        <div className="form-row-2">
          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>Shop Name (English)</span>
            <input
              value={form.name_en}
              onChange={(e) => setForm({ ...form, name_en: e.target.value })}
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
            />
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>{lang === 'ta' ? 'கடை பெயர் (தமிழ்)' : 'Shop Name (Tamil)'}</span>
            <input
              value={form.name_ta}
              onChange={(e) => setForm({ ...form, name_ta: e.target.value })}
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
            />
          </label>
        </div>

        <div className="form-row-2">
          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>{lang === 'ta' ? 'முகவரி (English)' : 'Address (English)'}</span>
            <input
              value={form.address_en}
              onChange={(e) => setForm({ ...form, address_en: e.target.value })}
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
            />
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>{lang === 'ta' ? 'முகவரி (தமிழ்)' : 'Address (Tamil)'}</span>
            <input
              value={form.address_ta}
              onChange={(e) => setForm({ ...form, address_ta: e.target.value })}
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
            />
          </label>
        </div>

        <div className="form-row-2">
          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>{lang === 'ta' ? 'தொலைபேசி' : 'Phone'}</span>
            <input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
            />
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>{lang === 'ta' ? 'வரி எண் (Tax / VAT ID)' : 'Tax / VAT ID'}</span>
            <input
              value={form.tax_id}
              onChange={(e) => setForm({ ...form, tax_id: e.target.value })}
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
            />
          </label>
        </div>

        <button type="submit" className="primary-action" disabled={saving}>
          <Icon name="check" size={20} />
          <span>{saving ? '...' : lang === 'ta' ? 'கடை விவரங்களைச் சேமி' : 'Save Shop Details'}</span>
        </button>
      </form>

      <div className="workflow-card narrow" style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <b style={{ fontSize: 15, color: '#0F172A', display: 'block' }}>
            {lang === 'ta' ? 'தரவுத்தளப் பாதுகாப்பு & காப்புப்பிரதி' : 'Database Safety & Backup'}
          </b>
          <small style={{ color: '#64748B' }}>
            {lang === 'ta'
              ? 'உங்கள் முழு கடைத் தரவுத்தளத்தையும் (.db) பாதுகாப்பாகப் பதிவிறக்கவும்.'
              : 'Download a consistent snapshot of your shop SQLite database (.db).'}
          </small>
        </div>
        <button
          type="button"
          className="btn-modify-large"
          onClick={async () => {
            try {
              const res = await fetch('/api/backup/download', {
                headers: { Authorization: `Bearer ${token}` },
              });
              if (!res.ok) throw new Error('Backup download failed');
              const blob = await res.blob();
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `wholesale-billing-backup-${new Date().toISOString().slice(0, 10)}.db`;
              document.body.appendChild(a);
              a.click();
              a.remove();
              URL.revokeObjectURL(url);
              showToast(
                lang === 'ta' ? 'காப்புப்பிரதி பதிவிறக்கப்பட்டது.' : 'Database backup downloaded.',
                'success',
              );
            } catch {
              showToast(
                lang === 'ta' ? 'காப்புப்பிரதி பதிவிறக்க முடியவில்லை.' : 'Failed to download backup.',
                'error',
              );
            }
          }}
        >
          <Icon name="download" size={16} />
          <span>{lang === 'ta' ? 'காப்புப்பிரதி பதிவிறக்கு' : 'Download DB Backup'}</span>
        </button>
      </div>
    </div>
  );
}

export function AuditLogPage({ token }: { token: string }) {
  const { lang } = useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .get<any[]>('/audit-log?limit=200', token)
      .then((data) => setRows(Array.isArray(data) ? data : []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <div className="workflow-page inside-scroll">
      <div className="page-title compact">
        <div>
          <p className="eyebrow">{lang === 'ta' ? 'உரிமையாளர் மட்டும் • மாறாத பதிவு' : 'OWNER ONLY • APPEND-ONLY'}</p>
          <h1>{lang === 'ta' ? 'தணிக்கை பதிவு (Audit Log)' : 'Immutable Audit Log'}</h1>
        </div>
      </div>

      <div className="workflow-card" style={{ padding: 16 }}>
        {loading ? (
          <div style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>
            {lang === 'ta' ? 'செயல்பாட்டுப் பதிவு ஏற்றப்படுகிறது...' : 'Loading audit log...'}
          </div>
        ) : rows.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>
            {lang === 'ta' ? 'தணிக்கை பதிவுகள் எதுவும் இல்லை.' : 'No audit entries yet.'}
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ background: '#f1f5f9', borderBottom: '2px solid #cbd5e1', textAlign: 'left' }}>
                  <th style={{ padding: '8px 10px' }}>{lang === 'ta' ? 'நேரம்' : 'Timestamp'}</th>
                  <th style={{ padding: '8px 10px' }}>{lang === 'ta' ? 'பயனர்' : 'Actor'}</th>
                  <th style={{ padding: '8px 10px' }}>{lang === 'ta' ? 'செயல்' : 'Action'}</th>
                  <th style={{ padding: '8px 10px' }}>{lang === 'ta' ? 'பகுதி' : 'Entity'}</th>
                  <th style={{ padding: '8px 10px' }}>{lang === 'ta' ? 'காரணம் / விவரம்' : 'Reason / Details'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>{r.createdAt}</td>
                    <td style={{ padding: '8px 10px' }}>
                      <b>{r.actorName}</b> <small style={{ color: '#64748b' }}>({r.actorRole})</small>
                    </td>
                    <td style={{ padding: '8px 10px', fontWeight: 800, color: '#1d4ed8' }}>{r.action}</td>
                    <td style={{ padding: '8px 10px' }}>
                      {r.entityType} <small style={{ color: '#64748b' }}>#{r.entityId}</small>
                    </td>
                    <td style={{ padding: '8px 10px', color: '#475569' }}>{r.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function SettingsPage({
  token,
  role,
  staffName,
  lockMinutes,
  onLockMinutesChange,
  onLockNow,
  onReplayWalkthrough,
}: {
  token: string;
  role: Role;
  staffName: string;
  lockMinutes: number;
  onLockMinutesChange: (minutes: number) => void;
  onLockNow: () => void;
  onReplayWalkthrough?: () => void;
}) {
  const { lang, showToast } = useApp();
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [backups, setBackups] = useState<Array<{
    filename: string;
    sizeBytes: number;
    modifiedAt: string;
    kind?: string;
    verified?: boolean;
    createdAt?: string;
  }>>([]);
  const [backupBusinessName, setBackupBusinessName] = useState('');
  const [backupBusinessId, setBackupBusinessId] = useState<string | null>(null);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [refreshingBackups, setRefreshingBackups] = useState(false);
  const [selectedBackup, setSelectedBackup] = useState('');
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [localSync, setLocalSync] = useState<{
    businessId: string | null;
    deviceId: string;
    pendingCount: number;
    conflictCount: number;
    totalOutboxCount: number;
  } | null>(null);

  useEffect(() => {
    api
      .getLocalSyncStatus(token)
      .then((s) => setLocalSync(s))
      .catch(() => {});
  }, [token]);

  const fetchBackups = async () => {
    if (role !== 'owner') return;
    setRefreshingBackups(true);
    try {
      const res = await api.get<{
        backups: Array<{
          filename: string;
          sizeBytes: number;
          modifiedAt: string;
          kind?: string;
          verified?: boolean;
          createdAt?: string;
        }>;
        businessId?: string | null;
        businessName?: string;
      }>('/admin/backups', token);
      const list = Array.isArray(res.backups) ? res.backups : [];
      setBackups(list);
      setBackupBusinessId(res.businessId ?? null);
      setBackupBusinessName(res.businessName ?? '');
      if (list.length > 0 && !list.some((b) => b.filename === selectedBackup)) {
        setSelectedBackup(list[0].filename);
      }
    } catch {
      // ignore
    } finally {
      setRefreshingBackups(false);
    }
  };

  useEffect(() => {
    fetchBackups();
  }, [role, token]);

  const handleCreateManualBackup = async () => {
    if (creatingBackup) return;
    setCreatingBackup(true);
    try {
      await api.post('/admin/backups/create', { note: 'Owner manual backup' }, token);
      await fetchBackups();
      showToast(
        lang === 'ta' ? 'சரிபார்க்கப்பட்ட காப்புப் பிரதி உருவாக்கப்பட்டது!' : 'Verified backup created successfully.',
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create backup.', 'error');
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleRestoreBackup = async () => {
    if (!selectedBackup || restoringBackup) return;
    setRestoringBackup(true);
    try {
      await api.post('/admin/restore-backup', { filename: selectedBackup }, token);
      setConfirmRestore(false);
      showToast(
        lang === 'ta'
          ? 'காப்புப் பிரதி வெற்றிகரமாக மீட்டமைக்கப்பட்டது. ஆப் மறுதொடக்கம் ஆகிறது...'
          : 'Backup verified and restored safely. Restarting application...',
        'success',
      );
      if (window.electronUpdater?.relaunchApp) {
        await window.electronUpdater.relaunchApp();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Restore failed.', 'error');
      setRestoringBackup(false);
    }
  };

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.electronUpdater : undefined;
    if (!bridge) return;
    let active = true;
    bridge
      .getState()
      .then((s) => {
        if (active) setUpdateState(s);
      })
      .catch(() => {
        // ignore
      });
    const unsubscribe = bridge.onStateChange((next) => {
      if (active) setUpdateState(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleCheckForUpdates = async () => {
    const bridge = typeof window !== 'undefined' ? window.electronUpdater : undefined;
    if (!bridge || checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const res = await bridge.checkForUpdates();
      if (!res.ok && res.error) {
        showToast(res.error, 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update check failed.', 'error');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    const bridge = typeof window !== 'undefined' ? window.electronUpdater : undefined;
    if (!bridge || installingUpdate) return;
    setInstallingUpdate(true);
    try {
      const res = await bridge.restartAndInstall();
      if (!res.ok) {
        showToast(res.error || 'Could not install update.', 'error');
        setInstallingUpdate(false);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update installation failed.', 'error');
      setInstallingUpdate(false);
    }
  };
  const [defaultPrintFormat, setDefaultPrintFormat] = useState<'thermal' | 'a4'>(() => {
    try {
      return localStorage.getItem('wb_print_format') === 'a4' ? 'a4' : 'thermal';
    } catch {
      return 'thermal';
    }
  });
  const [defaultPrintLang, setDefaultPrintLang] = useState<'auto' | 'en' | 'ta'>(() => {
    try {
      const saved = localStorage.getItem('wb_print_lang');
      if (saved === 'en' || saved === 'ta') return saved;
    } catch {
      // ignore
    }
    return 'auto';
  });

  const handleDownloadBackup = async () => {
    if (downloadingBackup) return;
    setDownloadingBackup(true);
    try {
      const res = await fetch('/api/admin/backup', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Backup download failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `wholesale-billing-${today}.db`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(
        lang === 'ta' ? 'தரவுத்தள காப்புப் பிரதி பதிவிறக்கப்பட்டது.' : 'Database backup downloaded.',
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Backup failed', 'error');
    } finally {
      setDownloadingBackup(false);
    }
  };

  const handleChangeOwnPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,8}$/.test(currentPin)) {
      showToast(
        lang === 'ta' ? 'தற்போதைய PIN (4–8 இலக்கங்கள்) உள்ளிடவும்.' : 'Enter your current 4–8 digit PIN.',
        'error',
      );
      return;
    }
    if (!/^\d{4,8}$/.test(newPin)) {
      showToast(
        lang === 'ta' ? 'புதிய PIN 4 முதல் 8 இலக்கங்களாக இருக்க வேண்டும்.' : 'New PIN must be 4 to 8 digits.',
        'error',
      );
      return;
    }
    if (newPin !== confirmPin) {
      showToast(
        lang === 'ta' ? 'புதிய PIN இரண்டும் பொருந்தவில்லை.' : 'New PIN confirmation does not match.',
        'error',
      );
      return;
    }
    if (currentPin === newPin) {
      showToast(
        lang === 'ta' ? 'புதிய PIN பழைய PIN-இலிருந்து வேறுபட்டிருக்க வேண்டும்.' : 'New PIN must be different from current PIN.',
        'error',
      );
      return;
    }

    setSavingPin(true);
    try {
      await api.changeOwnPin(currentPin, newPin, token);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      showToast(
        lang === 'ta' ? 'உங்கள் PIN வெற்றிகரமாக மாற்றப்பட்டது!' : 'Your PIN has been updated successfully.',
        'success',
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : lang === 'ta'
            ? 'PIN மாற்ற முடியவில்லை.'
            : 'Could not update PIN.',
        'error',
      );
    } finally {
      setSavingPin(false);
    }
  };

  return (
    <div className="workflow-page inside-scroll">
      <div className="page-title compact">
        <div>
          <p className="eyebrow">{staffName} • {role.toUpperCase()}</p>
          <h1>{lang === 'ta' ? 'அமைப்புகள் & பாதுகாப்பு' : 'Settings & Security'}</h1>
        </div>
      </div>

      <div style={{ display: 'grid', gap: 16, maxWidth: 680 }}>
        {/* 1. Change Own PIN */}
        <form className="workflow-card" data-tour="settings-security-section" onSubmit={handleChangeOwnPin} style={{ display: 'grid', gap: 12 }}>
          <h3 style={{ margin: 0 }}>
            🔐 {lang === 'ta' ? 'எனது PIN எண்ணை மாற்று' : 'Change My PIN'}
          </h3>
          <p style={{ margin: 0, fontSize: 13, color: '#64748B' }}>
            {lang === 'ta'
              ? 'உள்நுழைவு மற்றும் திரைப் பூட்டைத் திறக்கப் பயன்படும் உங்கள் 4–8 இலக்க PIN எண்ணை மாற்றவும்.'
              : 'Update your personal 4–8 digit PIN used for sign-in and unlocking the terminal.'}
          </p>

          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>{lang === 'ta' ? 'தற்போதைய PIN *' : 'Current PIN *'}</span>
            <input
              type="password"
              inputMode="numeric"
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder="••••"
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
            />
          </label>

          <div className="form-row-2">
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
              <span>{lang === 'ta' ? 'புதிய PIN (4–8 இலக்கங்கள்) *' : 'New PIN (4–8 digits) *'}</span>
              <input
                type="password"
                inputMode="numeric"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="••••"
                style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
              />
            </label>
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
              <span>{lang === 'ta' ? 'புதிய PIN உறுதிப்படுத்தல் *' : 'Confirm New PIN *'}</span>
              <input
                type="password"
                inputMode="numeric"
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="••••"
                style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1' }}
              />
            </label>
          </div>

          <button type="submit" className="primary-action" disabled={savingPin}>
            <Icon name="check" size={18} />
            <span>{savingPin ? '...' : lang === 'ta' ? 'PIN மாற்றத்தைச் சேமி' : 'Update My PIN'}</span>
          </button>
        </form>

        {/* 2. Screen Lock & Inactivity Timeout */}
        <div className="workflow-card" style={{ display: 'grid', gap: 12 }}>
          <h3 style={{ margin: 0 }}>
            🔒 {lang === 'ta' ? 'தானியங்கி திரைப் பூட்டு' : 'Terminal Lock & Auto-Lock'}
          </h3>
          <p style={{ margin: 0, fontSize: 13, color: '#64748B' }}>
            {lang === 'ta'
              ? 'செயலற்ற நேரத்திற்குப் பிறகு முனையம் தானாகப் பூட்டப்படும். எந்த நேரத்திலும் Ctrl+L அழுத்திப் பூட்டலாம்.'
              : 'Automatically lock the terminal after inactivity to protect sales and ledgers. Press Ctrl+L anytime to lock immediately.'}
          </p>

          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700, flex: 1, minWidth: 220 }}>
              <span>{lang === 'ta' ? 'தானியங்கி பூட்டு நேரம்' : 'Auto-Lock After Inactivity'}</span>
              <select
                value={String(lockMinutes)}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  onLockMinutesChange(next);
                  e.currentTarget.blur();
                  showToast(
                    lang === 'ta' ? 'பூட்டு நேரம் புதுப்பிக்கப்பட்டது.' : 'Auto-lock preference saved.',
                    'success',
                  );
                }}
                style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff' }}
              >
                <option value="1">{lang === 'ta' ? '1 நிமிடம்' : '1 minute'}</option>
                <option value="5">{lang === 'ta' ? '5 நிமிடங்கள்' : '5 minutes'}</option>
                <option value="10">{lang === 'ta' ? '10 நிமிடங்கள் (இயல்புநிலை)' : '10 minutes (Default)'}</option>
                <option value="15">{lang === 'ta' ? '15 நிமிடங்கள்' : '15 minutes'}</option>
                <option value="30">{lang === 'ta' ? '30 நிமிடங்கள்' : '30 minutes'}</option>
                <option value="0">{lang === 'ta' ? 'முடக்கப்பட்டது (கைமுறை பூட்டு மட்டும்)' : 'Disabled (Manual lock only)'}</option>
              </select>
            </label>

            <button
              type="button"
              className="btn-modify-large"
              style={{ marginTop: 20, background: '#0F172A' }}
              onClick={onLockNow}
            >
              <Icon name="lock" size={16} />
              <span>{lang === 'ta' ? 'இப்போது பூட்டு (Ctrl+L)' : 'Lock Terminal Now (Ctrl+L)'}</span>
            </button>
          </div>
        </div>

        {/* 3. Printer & Invoice Defaults */}
        <div className="workflow-card" style={{ display: 'grid', gap: 12 }}>
          <h3 style={{ margin: 0 }}>
            🖨️ {lang === 'ta' ? 'அச்சுப்பொறி & பில் அமைப்புகள்' : 'Printer & Invoice Defaults'}
          </h3>
          <p style={{ margin: 0, fontSize: 13, color: '#64748B' }}>
            {lang === 'ta'
              ? 'புதிய பில்களை அச்சிடும் போது இயல்பாகப் பயன்படுத்தப்படும் காகித அளவு மற்றும் மொழியைத் தேர்ந்தெடுக்கவும்.'
              : 'Choose the default receipt paper size and invoice language used when printing new bills.'}
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 12 }}>
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
              <span>{lang === 'ta' ? 'இயல்புநிலை காகித அளவு' : 'Default Receipt Format'}</span>
              <select
                value={defaultPrintFormat}
                onChange={(e) => {
                  const next = e.target.value === 'a4' ? 'a4' : 'thermal';
                  setDefaultPrintFormat(next);
                  try {
                    localStorage.setItem('wb_print_format', next);
                  } catch {
                    // ignore
                  }
                  e.currentTarget.blur();
                  showToast(lang === 'ta' ? 'அச்சு வடிவம் சேமிக்கப்பட்டது.' : 'Printer format saved.', 'success');
                }}
                style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff' }}
              >
                <option value="thermal">{lang === 'ta' ? '80mm தெர்மல் ரசீது' : '80mm Thermal POS'}</option>
                <option value="a4">{lang === 'ta' ? 'A4 முழுப் பில்' : 'A4 Full Invoice'}</option>
              </select>
            </label>

            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
              <span>{lang === 'ta' ? 'இயல்புநிலை பில் மொழி' : 'Default Invoice Language'}</span>
              <select
                value={defaultPrintLang}
                onChange={(e) => {
                  const val = e.target.value;
                  const next: 'auto' | 'en' | 'ta' = val === 'en' || val === 'ta' ? val : 'auto';
                  setDefaultPrintLang(next);
                  try {
                    if (next === 'auto') {
                      localStorage.removeItem('wb_print_lang');
                    } else {
                      localStorage.setItem('wb_print_lang', next);
                    }
                  } catch {
                    // ignore
                  }
                  e.currentTarget.blur();
                  showToast(lang === 'ta' ? 'பில் மொழி சேமிக்கப்பட்டது.' : 'Invoice language saved.', 'success');
                }}
                style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff' }}
              >
                <option value="auto">{lang === 'ta' ? 'ஆப் மொழியைப் பின்பற்று' : 'Follow App Language'}</option>
                <option value="en">English</option>
                <option value="ta">தமிழ் (Tamil)</option>
              </select>
            </label>
          </div>
        </div>

        {/* 4. Owner Database Backup */}
        {role === 'owner' && (
          <div className="workflow-card" data-tour="settings-backup-section" style={{ display: 'grid', gap: 12 }}>
            <h3 style={{ margin: 0 }}>
              💾 {lang === 'ta' ? 'தரவுத்தள காப்புப் பிரதி (Backup)' : 'Database Backup'}
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: '#64748B' }}>
              {lang === 'ta'
                ? 'உங்கள் அனைத்து விற்பனை, சரக்கு மற்றும் வாடிக்கையாளர் கணக்குகளின் பாதுகாப்பான நகலைப் பதிவிறக்கவும். டெஸ்க்டாப் ஆப் தினசரி தானியங்கி நகலையும் data/backups/ கோப்புறையில் சேமிக்கிறது.'
                : 'Download a safe snapshot of all sales, stock batches, and customer ledgers. The desktop app also saves automatic daily backups in data/backups/.'}
            </p>
            <div style={{ display: 'grid', gap: 4, fontSize: 12.5, color: '#334155', padding: '10px 12px', borderRadius: 8, background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
              <div>
                <strong>{lang === 'ta' ? 'தற்போதைய வணிகம்: ' : 'Current Business: '}</strong>
                <span>{backupBusinessName || '—'}</span>
                {backupBusinessId && <code style={{ marginLeft: 8, fontSize: 11 }}>{backupBusinessId.slice(0, 8)}</code>}
              </div>
              <div>
                <strong>{lang === 'ta' ? 'கிடைக்கும் காப்புப் பிரதிகள்: ' : 'Available Backups: '}</strong>
                <span>{backups.length}</span>
              </div>
              {backups[0] && (
                <div>
                  <strong>{lang === 'ta' ? 'சமீபத்திய காப்புப் பிரதி: ' : 'Most Recent Backup: '}</strong>
                  <span>{new Date(backups[0].createdAt || backups[0].modifiedAt).toLocaleString()}</span>
                  <span> ({Math.max(1, Math.round(backups[0].sizeBytes / 1024))} KB) — </span>
                  <span style={{ color: backups[0].verified !== false ? '#15803D' : '#B91C1C', fontWeight: 700 }}>
                    {backups[0].verified !== false ? 'Verified' : 'Unverified'}
                  </span>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                className="btn-modify-large"
                style={{ background: '#0F766E' }}
                disabled={creatingBackup}
                onClick={handleCreateManualBackup}
              >
                <Icon name="check" size={16} />
                <span>
                  {creatingBackup
                    ? lang === 'ta'
                      ? 'உருவாக்குகிறது...'
                      : 'Creating Backup...'
                    : lang === 'ta'
                      ? 'இப்போது காப்புப் பிரதி எடு'
                      : 'Create Backup'}
                </span>
              </button>
              <button
                type="button"
                className="btn-modify-large"
                style={{ background: '#334155' }}
                disabled={refreshingBackups}
                onClick={fetchBackups}
              >
                <span>
                  {refreshingBackups
                    ? lang === 'ta'
                      ? 'புதுப்பிக்கிறது...'
                      : 'Refreshing...'
                    : lang === 'ta'
                      ? 'பட்டியலைப் புதுப்பி'
                      : 'Refresh Backup List'}
                </span>
              </button>
              <button
                type="button"
                className="btn-modify-large"
                style={{ background: '#0284C7' }}
                disabled={downloadingBackup}
                onClick={handleDownloadBackup}
              >
                <Icon name="check" size={16} />
                <span>
                  {downloadingBackup
                    ? lang === 'ta'
                      ? 'தயாராகிறது...'
                      : 'Preparing backup...'
                    : lang === 'ta'
                      ? 'காப்புப் பிரதி பதிவிறக்கு (.db)'
                      : 'Download Backup (.db)'}
                </span>
              </button>
            </div>

            {backups.length > 0 && (
              <div style={{ marginTop: 8, paddingTop: 12, borderTop: '1px dashed #CBD5E1', display: 'grid', gap: 8 }}>
                <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
                  <span>{lang === 'ta' ? 'உள்ளூர் காப்புப் பிரதியிலிருந்து மீட்டமை' : 'Restore from Local Backup'}</span>
                  <select
                    value={selectedBackup}
                    onChange={(e) => {
                      setSelectedBackup(e.target.value);
                      setConfirmRestore(false);
                    }}
                    style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff' }}
                  >
                    {backups.map((b) => (
                      <option key={b.filename} value={b.filename}>
                        {b.filename} ({Math.max(1, Math.round(b.sizeBytes / 1024))} KB){b.verified === false ? ' [UNVERIFIED]' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {!confirmRestore ? (
                  <div>
                    <button
                      type="button"
                      className="btn-modify-large"
                      style={{ background: '#B45309' }}
                      disabled={restoringBackup || !selectedBackup}
                      onClick={() => setConfirmRestore(true)}
                    >
                      <span>
                        {lang === 'ta' ? 'தேர்ந்தெடுத்த நகலை மீட்டமை' : 'Restore Backup'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div style={{ padding: 10, borderRadius: 8, background: '#FFFBEB', border: '1px solid #FDE68A', display: 'grid', gap: 8 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: '#92400E' }}>
                      {lang === 'ta'
                        ? 'எச்சரிக்கை: இது தற்போதைய வணிகத் தரவைத் தேர்ந்தெடுத்த காப்புப் பிரதியால் மாற்றும் (மாற்றுவதற்கு முன் தானியங்கி பாதுகாப்பு நகல் எடுக்கப்படும்). தொடரலாமா?'
                        : 'Warning: Restoring replaces your current business database with the selected backup (a safety backup of your current data is taken automatically first). Confirm restore?'}
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="btn-modify-large"
                        style={{ background: '#B91C1C' }}
                        disabled={restoringBackup}
                        onClick={handleRestoreBackup}
                      >
                        <span>{restoringBackup ? 'Restoring...' : 'Confirm & Restore Now'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn-modify-large"
                        style={{ background: '#475569' }}
                        disabled={restoringBackup}
                        onClick={() => setConfirmRestore(false)}
                      >
                        <span>{lang === 'ta' ? 'ரத்து' : 'Cancel'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 5. Software Updates & About */}
        <div className="workflow-card" style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <h3 style={{ margin: 0 }}>
              🔄 {lang === 'ta' ? 'மென்பொருள் புதுப்பிப்புகள் (Updates)' : 'Software Updates & Version'}
            </h3>
            <span
              style={{
                padding: '4px 10px',
                borderRadius: 999,
                background: '#F1F5F9',
                color: '#334155',
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              v{updateState?.currentVersion ?? '1.0.0'}
            </span>
          </div>

          {!window.electronUpdater ? (
            <p style={{ margin: 0, fontSize: 13, color: '#64748B' }}>
              {lang === 'ta'
                ? 'தானியங்கி புதுப்பிப்புகள் நிறுவப்பட்ட Windows டெஸ்க்டாப் செயலியில் மட்டுமே கிடைக்கும்.'
                : 'Automatic updates are available when running the installed Windows desktop application.'}
            </p>
          ) : (
            <>
              <div style={{ fontSize: 13, color: '#475569', display: 'grid', gap: 6 }}>
                <div>
                  <strong>{lang === 'ta' ? 'நிலை:' : 'Status:'}</strong>{' '}
                  {updateState?.status === 'checking' &&
                    (lang === 'ta' ? 'புதுப்பிப்புகளைச் சரிபார்க்கிறது...' : 'Checking GitHub Releases for updates...')}
                  {updateState?.status === 'not-available' &&
                    (lang === 'ta' ? 'நீங்கள் சமீபத்திய பதிப்பைப் பயன்படுத்துகிறீர்கள்.' : 'You are running the latest version.')}
                  {(updateState?.status === 'available' || updateState?.status === 'downloading') &&
                    (lang === 'ta'
                      ? `புதிய பதிப்பு v${updateState.availableVersion ?? ''} பதிவிறக்கப்படுகிறது (${updateState.downloadPercent}%)`
                      : `Downloading v${updateState.availableVersion ?? ''} (${updateState.downloadPercent}%)`)}
                  {updateState?.status === 'downloaded' &&
                    (lang === 'ta'
                      ? `பதிப்பு v${updateState.availableVersion ?? ''} நிறுவத் தயாராக உள்ளது.`
                      : `Version v${updateState.availableVersion ?? ''} is downloaded and ready to install.`)}
                  {updateState?.status === 'error' &&
                    (updateState.error || (lang === 'ta' ? 'புதுப்பிப்புச் சரிபார்ப்பு தோல்வியடைந்தது.' : 'Update check failed.'))}
                  {(!updateState || updateState.status === 'idle') &&
                    (updateState?.isPackaged === false
                      ? lang === 'ta'
                        ? 'டெவலப்மெண்ட் பயன்முறை (நிறுவப்பட்ட ஆப்பில் மட்டுமே தானியங்கி புதுப்பிப்பு இயங்கும்).'
                        : 'Development mode (automatic updates activate in the installed NSIS build).'
                      : lang === 'ta'
                        ? 'புதுப்பிப்புகளைச் சரிபார்க்க தயாராக உள்ளது.'
                        : 'Ready to check for updates.')}
                </div>
                {updateState?.lastCheckedAt && (
                  <div style={{ fontSize: 12, color: '#64748B' }}>
                    {lang === 'ta' ? 'கடைசியாகச் சரிபார்த்தது:' : 'Last checked:'}{' '}
                    {new Date(updateState.lastCheckedAt).toLocaleString()}
                  </div>
                )}
              </div>

              {(updateState?.status === 'available' || updateState?.status === 'downloading') && (
                <div style={{ width: '100%', height: 8, borderRadius: 999, background: '#E2E8F0', overflow: 'hidden' }}>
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

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700 }}>
                  <span>{lang === 'ta' ? 'புதுப்பிப்பு சேனல்:' : 'Release Channel:'}</span>
                  <select
                    value={updateState?.channel ?? 'stable'}
                    onChange={async (e) => {
                      const next = e.target.value === 'beta' ? 'beta' : 'stable';
                      const updated = await window.electronUpdater?.setChannel(next);
                      if (updated) setUpdateState(updated);
                      showToast(
                        next === 'beta'
                          ? 'Switched to Beta pre-release channel.'
                          : 'Switched to Stable release channel.',
                        'success',
                      );
                    }}
                    style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff' }}
                  >
                    <option value="stable">{lang === 'ta' ? 'நிலையானது (Stable)' : 'Stable (Recommended)'}</option>
                    <option value="beta">{lang === 'ta' ? 'பீட்டா (Beta)' : 'Beta (Pre-release)'}</option>
                  </select>
                </label>

                <span style={{ fontSize: 12, fontWeight: 700, color: updateState?.manifestSigningEnabled ? '#059669' : '#64748B' }}>
                  {updateState?.manifestSigningEnabled
                    ? '🔐 Ed25519 Manifest Verification: Active'
                    : '🛡️ HTTPS + SHA-512 Verification Active'}
                </span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  className="btn-modify-large"
                  style={{ background: '#0F172A' }}
                  disabled={checkingUpdate || updateState?.status === 'checking' || updateState?.status === 'downloading'}
                  onClick={handleCheckForUpdates}
                >
                  <span>
                    {checkingUpdate || updateState?.status === 'checking'
                      ? lang === 'ta'
                        ? 'சரிபார்க்கிறது...'
                        : 'Checking...'
                      : lang === 'ta'
                        ? 'புதுப்பிப்புகளைச் சரிபார்'
                        : 'Check for Updates'}
                  </span>
                </button>

                {updateState?.status === 'downloaded' && (
                  <button
                    type="button"
                    className="btn-modify-large"
                    style={{ background: '#059669' }}
                    disabled={installingUpdate}
                    onClick={handleInstallUpdate}
                  >
                    <span>
                      {installingUpdate
                        ? lang === 'ta'
                          ? 'காப்புப் பிரதி எடுக்கிறது...'
                          : 'Backing up & Restarting...'
                        : lang === 'ta'
                          ? `v${updateState.availableVersion ?? ''} நிறுவ மறுதொடக்கம் செய்`
                          : `Restart & Install v${updateState.availableVersion ?? ''}`}
                    </span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {/* 6. Interactive Walkthrough Replay (All Roles) */}
        {onReplayWalkthrough && (
          <div className="workflow-card" style={{ display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0 }}>
              {lang === 'ta' ? 'வழிகாட்டி பயிற்சி (Walkthrough)' : 'Guided Walkthrough'}
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: '#64748B' }}>
              {lang === 'ta'
                ? 'உங்கள் பதவிக்குரிய வழிகாட்டி பயிற்சியை மாதிரித் தரவுடன் எப்போது வேண்டுமானாலும் மீண்டும் பார்க்கலாம். உங்கள் உண்மையான கடை தரவு பாதிக்கப்படாது.'
                : 'Replay the role-specific interactive tour using temporary sample data. Your real business records are never modified.'}
            </p>
            <div>
              <button
                type="button"
                className="btn-modify-large"
                style={{ background: '#0284C7' }}
                onClick={onReplayWalkthrough}
              >
                <Icon name="check" size={16} />
                <span>
                  {lang === 'ta' ? 'எனது பயிற்சியை மீண்டும் தொடங்கு' : 'Replay My Walkthrough'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* 7. Local Sync Readiness (Offline-First Preparation) */}
        {localSync && (
          <div className="workflow-card" style={{ display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0 }}>
              {lang === 'ta' ? 'உள்ளூர் ஒத்திசைவு நிலை (Sync Readiness)' : 'Device & Local Sync Readiness'}
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: '#64748B' }}>
              {lang === 'ta'
                ? 'ஆஃப்லைன்-முதல் உள்ளூர் பயன்முறை. கிளவுட் ஒத்திசைவு இன்னும் இயக்கப்படவில்லை; அனைத்து மாற்றங்களும் இந்தக் கணினியில் பாதுகாப்பாகப் பதிவு செய்யப்படுகின்றன.'
                : 'Offline-first local mode. Cloud synchronization is not available yet; all business changes are queued safely on this PC.'}
            </p>
            <div style={{ display: 'grid', gap: 6, fontSize: 12.5, color: '#334155' }}>
              <div>
                <strong>{lang === 'ta' ? 'சாதன ID (Device ID): ' : 'Device ID: '}</strong>
                <code style={{ fontFamily: 'var(--font-mono, monospace)' }}>{localSync.deviceId}</code>
              </div>
              <div>
                <strong>{lang === 'ta' ? 'வணிக ID (Business ID): ' : 'Business ID: '}</strong>
                <code style={{ fontFamily: 'var(--font-mono, monospace)' }}>{localSync.businessId || '—'}</code>
              </div>
              <div>
                <strong>{lang === 'ta' ? 'நிலுவையில் உள்ள உள்ளூர் செயல்பாடுகள்: ' : 'Pending Local Operations: '}</strong>
                <span>{localSync.pendingCount}</span>
                {localSync.conflictCount > 0 && (
                  <span style={{ marginLeft: 12, color: '#B45309', fontWeight: 700 }}>
                    ({localSync.conflictCount} {lang === 'ta' ? 'முரண்பாடுகள்' : 'conflicts'})
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
