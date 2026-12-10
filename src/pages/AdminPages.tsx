import { useEffect, useState } from 'react';
import { Clock, Database, Download, KeyRound, Lock, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import type { Role, ShopDetailsConfig, StaffUser } from '../types';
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
        <form className="workflow-card" onSubmit={handleCreate} style={{ display: 'grid', gap: 12 }}>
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

      <form className="workflow-card narrow" onSubmit={handleSave} style={{ display: 'grid', gap: 14 }}>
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
}: {
  token: string;
  role: Role;
  staffName: string;
  lockMinutes: number;
  onLockMinutesChange: (minutes: number) => void;
  onLockNow: () => void;
}) {
  const { lang, showToast } = useApp();
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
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

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
          gap: 18,
          width: '100%',
          alignItems: 'stretch',
        }}
      >
        {/* 1. Change Own PIN */}
        <form
          className="workflow-card"
          onSubmit={handleChangeOwnPin}
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 14,
            margin: 0,
            padding: 20,
          }}
        >
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  background: '#e0f2fe',
                  color: '#0284c7',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <KeyRound size={19} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 16 }}>
                  {lang === 'ta' ? 'எனது PIN எண்ணை மாற்று' : 'Change My PIN'}
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#64748B' }}>
                  {lang === 'ta'
                    ? 'உள்நுழைவு மற்றும் திரைப் பூட்டைத் திறக்கப் பயன்படும் 4–8 இலக்க PIN.'
                    : 'Update your personal 4–8 digit PIN for sign-in and screen unlock.'}
                </p>
              </div>
            </div>

            <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700, color: '#1e293b' }}>
              <span>{lang === 'ta' ? 'தற்போதைய PIN *' : 'Current PIN *'}</span>
              <input
                type="password"
                inputMode="numeric"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="••••"
                style={{ height: 42, padding: '0 12px', borderRadius: 10, border: '1px solid #cbd5e1' }}
              />
            </label>

            <div className="form-row-2">
              <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700, color: '#1e293b' }}>
                <span>{lang === 'ta' ? 'புதிய PIN (4–8 இலக்கங்கள்) *' : 'New PIN (4–8 digits) *'}</span>
                <input
                  type="password"
                  inputMode="numeric"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="••••"
                  style={{ height: 42, padding: '0 12px', borderRadius: 10, border: '1px solid #cbd5e1' }}
                />
              </label>
              <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700, color: '#1e293b' }}>
                <span>{lang === 'ta' ? 'புதிய PIN உறுதிப்படுத்தல் *' : 'Confirm New PIN *'}</span>
                <input
                  type="password"
                  inputMode="numeric"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="••••"
                  style={{ height: 42, padding: '0 12px', borderRadius: 10, border: '1px solid #cbd5e1' }}
                />
              </label>
            </div>
          </div>

          <button type="submit" className="primary-action" disabled={savingPin} style={{ marginTop: 4 }}>
            <Icon name="check" size={18} />
            <span>{savingPin ? '...' : lang === 'ta' ? 'PIN மாற்றத்தைச் சேமி' : 'Update My PIN'}</span>
          </button>
        </form>

        {/* 2. Screen Lock & Inactivity Timeout */}
        <div
          className="workflow-card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 14,
            margin: 0,
            padding: 20,
          }}
        >
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  background: '#f1f5f9',
                  color: '#0f172a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Clock size={19} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 16 }}>
                  {lang === 'ta' ? 'தானியங்கி திரைப் பூட்டு' : 'Terminal Lock & Auto-Lock'}
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#64748B' }}>
                  {lang === 'ta'
                    ? 'செயலற்ற நேரத்திற்குப் பிறகு தானாகப் பூட்டப்படும். Ctrl+L அழுத்தி உடனே பூட்டலாம்.'
                    : 'Auto-lock after inactivity to protect sales and ledgers. Press Ctrl+L anytime.'}
                </p>
              </div>
            </div>

            <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700, color: '#1e293b' }}>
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
                style={{
                  height: 42,
                  padding: '0 12px',
                  borderRadius: 10,
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                }}
              >
                <option value="1">{lang === 'ta' ? '1 நிமிடம்' : '1 minute'}</option>
                <option value="5">{lang === 'ta' ? '5 நிமிடங்கள்' : '5 minutes'}</option>
                <option value="10">{lang === 'ta' ? '10 நிமிடங்கள் (இயல்புநிலை)' : '10 minutes (Default)'}</option>
                <option value="15">{lang === 'ta' ? '15 நிமிடங்கள்' : '15 minutes'}</option>
                <option value="30">{lang === 'ta' ? '30 நிமிடங்கள்' : '30 minutes'}</option>
                <option value="0">{lang === 'ta' ? 'முடக்கப்பட்டது (கைமுறை பூட்டு மட்டும்)' : 'Disabled (Manual lock only)'}</option>
              </select>
            </label>
          </div>

          <button
            type="button"
            className="primary-action"
            style={{ background: '#0F172A', marginTop: 4 }}
            onClick={onLockNow}
          >
            <Lock size={17} />
            <span>{lang === 'ta' ? 'இப்போது பூட்டு (Ctrl+L)' : 'Lock Terminal Now (Ctrl+L)'}</span>
          </button>
        </div>

        {/* 3. Printer & Invoice Defaults */}
        <div
          className="workflow-card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 14,
            margin: 0,
            padding: 20,
          }}
        >
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  background: '#ecfdf5',
                  color: '#059669',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Printer size={19} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 16 }}>
                  {lang === 'ta' ? 'அச்சுப்பொறி & பில் அமைப்புகள்' : 'Printer & Invoice Defaults'}
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#64748B' }}>
                  {lang === 'ta'
                    ? 'புதிய பில்களை அச்சிடும் போது பயன்படும் காகித அளவு மற்றும் மொழி.'
                    : 'Default receipt paper size and invoice language for new bills.'}
                </p>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 12 }}>
              <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700, color: '#1e293b' }}>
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
                  style={{
                    height: 42,
                    padding: '0 12px',
                    borderRadius: 10,
                    border: '1px solid #cbd5e1',
                    background: '#fff',
                  }}
                >
                  <option value="thermal">{lang === 'ta' ? '80mm தெர்மல் ரசீது' : '80mm Thermal POS'}</option>
                  <option value="a4">{lang === 'ta' ? 'A4 முழுப் பில்' : 'A4 Full Invoice'}</option>
                </select>
              </label>

              <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 700, color: '#1e293b' }}>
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
                  style={{
                    height: 42,
                    padding: '0 12px',
                    borderRadius: 10,
                    border: '1px solid #cbd5e1',
                    background: '#fff',
                  }}
                >
                  <option value="auto">{lang === 'ta' ? 'ஆப் மொழியைப் பின்பற்று' : 'Follow App Language'}</option>
                  <option value="en">English</option>
                  <option value="ta">தமிழ் (Tamil)</option>
                </select>
              </label>
            </div>
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: 10,
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              fontSize: 12.5,
              color: '#475569',
            }}
          >
            {lang === 'ta'
              ? 'மாற்றங்கள் உடனடியாகச் சேமிக்கப்பட்டு அடுத்த பில் அச்சில் பயன்படுத்தப்படும்.'
              : 'Changes are saved immediately and applied on the next invoice print.'}
          </div>
        </div>

        {/* 4. Owner Database Backup */}
        {role === 'owner' && (
          <div
            className="workflow-card"
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 14,
              margin: 0,
              padding: 20,
            }}
          >
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    background: '#eff6ff',
                    color: '#2563eb',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Database size={19} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16 }}>
                    {lang === 'ta' ? 'தரவுத்தள காப்புப் பிரதி (Backup)' : 'Encrypted Database Backup'}
                  </h3>
                  <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#64748B' }}>
                    {lang === 'ta'
                      ? 'அனைத்து விற்பனை, சரக்கு மற்றும் வாடிக்கையாளர் கணக்குகளின் பாதுகாப்பான நகல்.'
                      : 'Safe encrypted snapshot of all sales, stock batches, and customer ledgers.'}
                  </p>
                </div>
              </div>

              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  fontSize: 12.5,
                  color: '#475569',
                  lineHeight: 1.5,
                }}
              >
                {lang === 'ta'
                  ? 'தினசரி இரவு 11:00 மணிக்கு backups/ கோப்புறையில் தானியங்கி காப்புப் பிரதியும் சேமிக்கப்படுகிறது.'
                  : 'Automatic nightly encrypted backups are also saved in the backups/ folder at 11:00 PM.'}
              </div>
            </div>

            <button
              type="button"
              className="primary-action"
              style={{ background: '#0284C7' }}
              disabled={downloadingBackup}
              onClick={handleDownloadBackup}
            >
              <Download size={17} />
              <span>
                {downloadingBackup
                  ? lang === 'ta'
                    ? 'தயாராகிறது...'
                    : 'Preparing backup...'
                  : lang === 'ta'
                    ? 'காப்புப் பிரதி பதிவிறக்கு (.db)'
                    : 'Download Encrypted Backup (.db)'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
