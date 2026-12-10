import { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { api } from '../../services/api';
import type { Product, Role } from '../../types';
import { Icon } from '../Icon';

export interface AddProductPreset {
  slotKey?: string;
  name: string;
  nameTa: string;
  sku: string;
  unit: 'bottle' | 'can' | 'case' | 'pack' | 'unit';
  isReturnable: boolean;
}

export function AddProductModal({
  isOpen,
  onClose,
  token,
  role,
  preset,
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  role: Role;
  preset?: AddProductPreset | null;
  onSuccess: (product: Product) => void;
}) {
  const { lang, showToast, speak } = useApp();
  const [name, setName] = useState('');
  const [nameTa, setNameTa] = useState('');
  const [sku, setSku] = useState('');
  const [unit, setUnit] = useState<'bottle' | 'can' | 'case' | 'pack' | 'unit'>('bottle');
  const [sellingPrice, setSellingPrice] = useState('');
  const [buyingCost, setBuyingCost] = useState('');
  const [discountPerUnit, setDiscountPerUnit] = useState('');
  const [openingQty, setOpeningQty] = useState('0');
  const [lowStockLimit, setLowStockLimit] = useState('10');
  // Explicit returnable flag — NEVER auto-checked just because unit === 'can' or name has 'can'!
  const [isReturnable, setIsReturnable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (preset) {
      setName(preset.name);
      setNameTa(preset.nameTa);
      setSku(preset.sku);
      setUnit(preset.unit);
      setIsReturnable(preset.isReturnable);
    } else {
      setName('');
      setNameTa('');
      setSku('');
      setUnit('bottle');
      setIsReturnable(false);
    }
    // Selling price, buying cost, and opening qty are deliberately empty / 0 so staff enters real figures!
    setSellingPrice('');
    setDiscountPerUnit('');
    setBuyingCost('');
    setDiscountPerUnit('');
    setOpeningQty('0');
    setLowStockLimit('10');
  }, [isOpen, preset]);

  if (!isOpen || (role !== 'owner' && role !== 'manager')) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError(lang === 'ta' ? 'பொருள் பெயர் தேவை' : 'Product name is required');
      return;
    }

    const qtyNum = Number(openingQty) || 0;
    if (!Number.isInteger(qtyNum) || qtyNum < 0) {
      setError(lang === 'ta' ? 'சரியான ஆரம்ப கையிருப்பு எண்ணிக்கை தேவை' : 'Opening quantity must be a whole number >= 0');
      return;
    }

    const priceVal = sellingPrice.trim() === '' ? null : Number(sellingPrice);
    if (priceVal !== null && (isNaN(priceVal) || priceVal < 0)) {
      setError(lang === 'ta' ? 'சரியான விற்பனை விலை உள்ளிடவும்' : 'Enter a valid selling price');
      return;
    }

    const discountVal = discountPerUnit.trim() === '' ? 0 : Number(discountPerUnit);
    if (isNaN(discountVal) || discountVal < 0) {
      setError(lang === 'ta' ? 'சரியான தள்ளுபடி உள்ளிடவும்' : 'Enter a valid discount');
      return;
    }
    if (priceVal !== null && discountVal > priceVal) {
      setError(lang === 'ta' ? 'தள்ளுபடி விற்பனை விலையை விட அதிகமாக இருக்கக் கூடாது' : 'Discount per unit cannot be more than the selling price');
      return;
    }

    const costVal = buyingCost.trim() === '' ? null : Number(buyingCost);
    if (costVal !== null && (isNaN(costVal) || costVal < 0)) {
      setError(lang === 'ta' ? 'சரியான அடக்க விலை உள்ளிடவும்' : 'Enter a valid buying cost');
      return;
    }

    const discountVal = discountPerUnit.trim() === '' ? 0 : Number(discountPerUnit);
    if (isNaN(discountVal) || discountVal < 0) {
      setError(lang === 'ta' ? 'சரியான தள்ளுபடி தொகை உள்ளிடவும்' : 'Enter a valid discount amount');
      return;
    }
    if (priceVal !== null && discountVal > priceVal) {
      setError(
        lang === 'ta'
          ? 'ஒரு பொருளுக்கான தள்ளுபடி விற்பனை விலையை விட அதிகமாக இருக்க முடியாது'
          : 'Discount per unit cannot exceed selling price',
      );
      return;
    }

    if (qtyNum > 0 && costVal === null) {
      setError(
        lang === 'ta'
          ? 'ஆரம்ப கையிருப்பு சேர்க்க அடக்க விலை தேவை'
          : 'Buying cost is required when adding opening stock quantity',
      );
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const created = await api.post<Product>(
        '/products/create',
        {
          slot_key: preset?.slotKey || undefined,
          name: name.trim(),
          ta: nameTa.trim() || name.trim(),
          sku: sku.trim() || undefined,
          unit,
          selling_price: priceVal,
          discount: discountVal,
          buying_price: costVal,
          discount: discountVal,
          opening_qty: qtyNum,
          low_stock_limit: Number(lowStockLimit) || 10,
          is_returnable: isReturnable,
        },
        token,
      );
      speak('Product created', 'புதிய பொருள் சேர்க்கப்பட்டது');
      showToast(
        lang === 'ta' ? `${created.ta || created.name} சேர்க்கப்பட்டது.` : `Product "${created.name}" created.`,
        'success',
      );
      onSuccess(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create product');
    } finally {
      setSaving(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    padding: '10px 12px',
    borderRadius: 10,
    border: '1.5px solid #CBD5E1',
    background: '#F8FAFC',
    fontSize: 14,
    color: '#0F172A',
    fontWeight: 600,
    width: '100%',
    boxSizing: 'border-box',
  };

  const labelStyle: React.CSSProperties = {
    display: 'grid',
    gap: 5,
    fontSize: 12.5,
    fontWeight: 700,
    color: '#334155',
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-dialog" style={{ maxWidth: 560, borderRadius: 16, padding: 24 }}>
        <div
          className="modal-header"
          style={{
            paddingBottom: 14,
            borderBottom: '1px solid #E2E8F0',
            alignItems: 'flex-start',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: '#E0F2FE',
                color: '#0284C7',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Icon name={unit === 'can' ? 'can' : 'bottle'} size={22} />
            </span>
            <div>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#0F172A' }}>
                {preset
                  ? lang === 'ta'
                    ? `பொருள் அமைப்பு: ${preset.nameTa}`
                    : `Set Up ${preset.name}`
                  : lang === 'ta'
                    ? 'புதிய பொருள் சேர்க்க'
                    : 'Add New Product'}
              </h3>
              <p style={{ margin: '2px 0 0 0', fontSize: 12.5, color: '#64748B', fontWeight: 500 }}>
                {lang === 'ta'
                  ? 'விற்பனை விலை, கொள்முதல் விலை மற்றும் ஆரம்ப கையிருப்பை அமைக்கவும்'
                  : 'Configure selling price, buying cost, and opening inventory'}
              </p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 14, marginTop: 16 }}>
          {error && (
            <div className="error-box" style={{ marginTop: 0 }}>
              <Icon name="warning" size={18} />
              <span>{error}</span>
            </div>
          )}

          <div
            style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 12,
              padding: 14,
              display: 'grid',
              gap: 12,
            }}
          >
            <div className="form-row-2">
              <label style={labelStyle}>
                <span>{lang === 'ta' ? 'பெயர் (English) *' : 'Product Name (English) *'}</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={lang === 'ta' ? 'எ.கா. 1.5 L குடிநீர்' : 'e.g. 1.5 L Water'}
                  autoFocus={!preset}
                  style={inputStyle}
                />
              </label>
              <label style={labelStyle}>
                <span>{lang === 'ta' ? 'தமிழ் பெயர்' : 'Tamil Name'}</span>
                <input
                  value={nameTa}
                  onChange={(e) => setNameTa(e.target.value)}
                  placeholder={lang === 'ta' ? 'எ.கா. 1.5 லிட்டர் தண்ணீர்' : 'e.g. 1.5 L Water (Tamil)'}
                  style={inputStyle}
                />
              </label>
            </div>

            <div className="form-row-2">
              <label style={labelStyle}>
                <span>{lang === 'ta' ? 'SKU குறியீடு' : 'SKU Code'}</span>
                <input
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder={lang === 'ta' ? 'எ.கா. SKU-1.5L' : 'e.g. SKU-1.5L'}
                  style={inputStyle}
                />
              </label>
              <label style={labelStyle}>
                <span>{lang === 'ta' ? 'விற்பனை அலகு (Unit)' : 'Sold By (Unit)'}</span>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as typeof unit)}
                  style={inputStyle}
                >
                  <option value="bottle">{lang === 'ta' ? 'போத்தல் (Bottle)' : 'Bottle'}</option>
                  <option value="can">{lang === 'ta' ? 'கேன் (Can)' : 'Can'}</option>
                  <option value="case">{lang === 'ta' ? 'பெட்டி (Case)' : 'Case'}</option>
                  <option value="pack">{lang === 'ta' ? 'பேக் (Pack)' : 'Pack'}</option>
                  <option value="unit">{lang === 'ta' ? 'அலகு (Unit)' : 'Unit'}</option>
                </select>
              </label>
            </div>
          </div>

          <div
            style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 12,
              padding: 14,
              display: 'grid',
              gap: 12,
            }}
          >
            <div className="form-row-2">
              <label style={labelStyle}>
                <span>{lang === 'ta' ? 'விற்பனை விலை (Rs.)' : 'Selling Price (Rs.)'}</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  placeholder={lang === 'ta' ? 'விலையை உள்ளிடவும்' : 'Enter selling price'}
                  autoFocus={Boolean(preset)}
                  style={inputStyle}
                />
              </label>
              <label style={labelStyle}>
                <span>{lang === 'ta' ? 'அடிப்படை அடக்க விலை (Rs.)' : 'Default Buying Cost (Rs.)'}</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={buyingCost}
                  onChange={(e) => setBuyingCost(e.target.value)}
                  placeholder={lang === 'ta' ? 'அடக்க விலை' : 'Enter buying cost'}
                  style={inputStyle}
                />
              </label>
            </div>

            <label style={labelStyle}>
              <span>{lang === 'ta' ? 'ஒரு பொருளுக்கான தள்ளுபடி (Rs.)' : 'Discount per unit (Rs.)'}</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={discountPerUnit}
                onChange={(e) => setDiscountPerUnit(e.target.value)}
                placeholder={lang === 'ta' ? '0 (தள்ளுபடி இல்லை)' : '0 (no discount)'}
                style={inputStyle}
              />
              <small style={{ color: '#64748b', fontWeight: 600 }}>
                {lang === 'ta'
                  ? 'விற்பனையின் போது தானாக சேர்க்கப்படும்; பில்லில் மொத்த தள்ளுபடி மட்டும் காட்டப்படும்.'
                  : 'Applied automatically when sold. The invoice shows only the total discount.'}
              </small>
            </label>
            <div className="form-row-2">
              <label style={labelStyle}>
                <span>{lang === 'ta' ? 'ஆரம்ப கையிருப்பு' : 'Opening Stock Qty'}</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={openingQty}
                  onChange={(e) => setOpeningQty(e.target.value)}
                  style={inputStyle}
                />
              </label>
              <label style={labelStyle}>
                <span>{lang === 'ta' ? 'குறைந்த இருப்பு எச்சரிக்கை' : 'Low Stock Limit'}</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={lowStockLimit}
                  onChange={(e) => setLowStockLimit(e.target.value)}
                  style={inputStyle}
                />
              </label>
            </div>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 14px',
              background: '#F8FAFC',
              borderRadius: 10,
              border: '1px solid #E2E8F0',
              fontSize: 13,
              fontWeight: 700,
              color: '#0F172A',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={isReturnable}
              onChange={(e) => setIsReturnable(e.target.checked)}
              style={{ width: 17, height: 17 }}
            />
            <span>
              {lang === 'ta'
                ? 'திருப்பித் தரும் கேன் கணக்கில் சேர்க்க (Customer Returnable Can)'
                : 'Track as Customer Returnable Can (only filled returnable cans)'}
            </span>
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
            <button type="button" className="btn-cancel" onClick={onClose} style={{ padding: '10px 18px', borderRadius: 10 }}>
              {lang === 'ta' ? 'ரத்து' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={saving}
              style={{
                padding: '10px 20px',
                borderRadius: 10,
                background: '#0284C7',
                border: 'none',
                color: '#FFFFFF',
                fontWeight: 800,
              }}
            >
              <Icon name="check" size={16} />
              <span>{saving ? '...' : lang === 'ta' ? 'சேமித்து இயக்கு' : 'Save & Activate'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
