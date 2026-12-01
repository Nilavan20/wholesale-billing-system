const moneyFmt = new Intl.NumberFormat('en-LK', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Formats Sri Lankan Rupees consistently as "Rs. X,XXX.XX" in both English and Tamil.
 * Never prefix units or can counts with currency.
 */
export function formatMoney(amount: number | string | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') return 'Rs. 0.00';
  const num = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(num)) return 'Rs. 0.00';
  const neg = num < 0;
  return `${neg ? '-' : ''}Rs. ${moneyFmt.format(Math.abs(num))}`;
}

export function formatColomboDateTime(isoOrStr: string | null | undefined): string {
  if (!isoOrStr) return '—';
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(isoOrStr)) {
    const [d, t] = isoOrStr.split(' ');
    return `${d} ${t.slice(0, 5)}`;
  }
  const d = new Date(isoOrStr);
  if (Number.isNaN(d.getTime())) return isoOrStr;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

/**
 * Normalizes Sri Lankan local phone numbers (e.g. 0771234567 -> 94771234567)
 * and builds a wa.me deep link with the prefilled message.
 */
export function buildWhatsAppUrl(phone: string | undefined | null, message: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  let intl = '';
  if (digits.length === 10 && digits.startsWith('0')) {
    intl = `94${digits.slice(1)}`;
  } else if (digits.length === 9 && digits.startsWith('7')) {
    intl = `94${digits}`;
  } else if (digits.length >= 10) {
    intl = digits;
  }
  const base = intl ? `https://wa.me/${intl}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}
