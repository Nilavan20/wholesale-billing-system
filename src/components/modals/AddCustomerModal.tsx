import { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { api } from '../../services/api';
import type { Customer, Role } from '../../types';
import { Icon } from '../Icon';

export function AddCustomerModal({
  isOpen,
  onClose,
  token,
  role = 'employee',
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  role?: Role;
  onSuccess: (customer: Customer) => void;
}) {
  const { lang, showToast, speak } = useApp();
  const [name, setName] = useState('');
  const [nameTa, setNameTa] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [creditLimit, setCreditLimit] = useState('0');
  const [customerType, setCustomerType] = useState<'' | 'wholesale' | 'retail'>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const isManagerOrOwner = role === 'owner' || role === 'manager';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError(lang === 'ta' ? 'வாடிக்கையாளர் பெயர் தேவை' : 'Customer name is required');
      return;
    }
    if (!customerType) {
      setError(lang === 'ta' ? 'மொத்த (Wholesale) அல்லது சில்லறை (Retail) என்பதைத் தேர்ந்தெடுக்கவும்' : 'Please mark the customer as Wholesale or Retail');
      return;
    }
    if (phone && !/^0\d{9}$/.test(phone)) {
      setError(lang === 'ta' ? 'தொலைபேசி எண் சரியாக 10 இலக்கங்கள் (0 உடன் தொடங்க வேண்டும்)' : 'Phone number must be exactly 10 digits, starting with 0 (e.g. 0771234567)');
      return;
    }
    if (!address.trim()) {
      setError(lang === 'ta' ? 'முகவரி கட்டாயம் தேவை' : 'Address is required');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const created = await api.post<Customer>(
        '/customers/create',
        {
          name: name.trim(),
          name_ta: nameTa.trim(),
          phone,
          address: address.trim(),
          customer_type: customerType,
          credit_limit: isManagerOrOwner ? Number(creditLimit) || 0 : 0,
        },
        token,
      );
      speak('Customer added', 'வாடிக்கையாளர் சேர்க்கப்பட்டார்');
      showToast(
        lang === 'ta' ? `${created.name} சேர்க்கப்பட்டார்.` : `Customer ${created.name} added.`,
        'success',
      );
      window.dispatchEvent(new CustomEvent('demo-customer-added'));
      onSuccess(created);
      setName('');
      setNameTa('');
      setPhone('');
      setAddress('');
      setCustomerType('');
      setCreditLimit('0');
      onClose();
      window.dispatchEvent(new CustomEvent('refresh-customer-data'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add customer');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-dialog" style={{ maxWidth: 480 }}>
        <div className="modal-header">
          <h3>{lang === 'ta' ? 'புதிய வாடிக்கையாளர் சேர்க்க' : 'Add New Customer'}</h3>
          <button type="button" className="modal-close-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        <form data-tour="cust-form" onSubmit={handleSubmit} style={{ display: 'grid', gap: 12, marginTop: 12 }}>
          {error && (
            <div className="error-box" style={{ marginTop: 0 }}>
              <Icon name="warning" size={18} />
              <span>{error}</span>
            </div>
          )}

          <div style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>{lang === 'ta' ? 'வாடிக்கையாளர் வகை *' : 'Customer Type *'}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              {([
                ['wholesale', lang === 'ta' ? 'மொத்தம் (Wholesale)' : 'Wholesale'],
                ['retail', lang === 'ta' ? 'சில்லறை (Retail)' : 'Retail'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setCustomerType(value);
                    setError(null);
                  }}
                  style={{
                    flex: 1,
                    padding: '10px 12px',
                    borderRadius: 8,
                    fontSize: 14,
                    fontWeight: 800,
                    cursor: 'pointer',
                    border: customerType === value ? '2px solid #0284c7' : '1px solid #cbd5e1',
                    background: customerType === value ? '#f0f9ff' : '#ffffff',
                    color: customerType === value ? '#0284c7' : '#475569',
                  }}
                >
                  {customerType === value ? '✓ ' : ''}
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>{lang === 'ta' ? 'வாடிக்கையாளர் பெயர் (English) *' : 'Customer Name (English) *'}</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={lang === 'ta' ? 'எ.கா. Murugan Stores' : 'e.g. Murugan Stores'}
              autoFocus
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 14 }}
            />
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>{lang === 'ta' ? 'தமிழ் பெயர் (விருப்பம்)' : 'Tamil Name (Optional)'}</span>
            <input
              value={nameTa}
              onChange={(e) => setNameTa(e.target.value)}
              placeholder={lang === 'ta' ? 'எ.கா. முருகன் ஸ்டோர்ஸ்' : 'e.g. Murugan Stores (Tamil)'}
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 14 }}
            />
          </label>

          <div className="form-row-2">
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
              <span>{lang === 'ta' ? 'தொலைபேசி' : 'Phone'}</span>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                inputMode="numeric"
                maxLength={10}
                placeholder="0771234567"
                style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 14 }}
              />
            </label>

            {isManagerOrOwner && (
              <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
                <span>{lang === 'ta' ? 'கடன் வரம்பு (Rs.)' : 'Credit Limit (Rs.)'}</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(e.target.value)}
                  style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 14 }}
                />
              </label>
            )}
          </div>

          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>
            <span>{lang === 'ta' ? 'முகவரி *' : 'Address *'}</span>
            <input
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={lang === 'ta' ? 'கடை முகவரி' : 'Shop address'}
              style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 14 }}
            />
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
            <button type="button" className="btn-cancel" onClick={onClose} style={{ padding: '10px 16px' }}>
              {lang === 'ta' ? 'ரத்து' : 'Cancel'}
            </button>
            <button type="submit" className="btn-primary" disabled={saving} style={{ padding: '10px 18px' }}>
              <Icon name="check" size={16} />
              <span>{saving ? '...' : lang === 'ta' ? 'வாடிக்கையாளரைச் சேமி' : 'Save Customer'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
