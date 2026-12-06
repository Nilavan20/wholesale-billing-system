import { useApp } from '../context/AppContext';

export function Logo({
  compact = false,
  shopName,
  light = false,
}: {
  compact?: boolean;
  shopName?: string;
  light?: boolean;
}) {
  const { lang } = useApp();
  const title = shopName || (lang === 'ta' ? 'குடிநீர் வணிக மேலாளர்' : 'Water Business Manager');
  const subtitle = lang === 'ta' ? 'பாட்டில் குடிநீர் & பில்லிங் அமைப்பு' : 'Bottled Water & Billing System';

  return (
    <div className={`logo ${compact ? 'compact' : ''}`}>
      <img
        className="logo-mark"
        src="/logo.png"
        alt=""
        width={compact ? 34 : 42}
        height={compact ? 34 : 42}
        style={{ borderRadius: 10, objectFit: 'cover' }}
      />
      {!compact && (
        <div style={{ display: 'flex', flexDirection: 'column', textAlign: 'left' }}>
          <strong
            style={{
              color: light ? '#FFFFFF' : '#0F172A',
              fontSize: 17,
              fontWeight: 800,
              letterSpacing: '-0.01em',
            }}
          >
            {title}
          </strong>
          <small
            style={{
              color: light ? '#38BDF8' : '#0284C7',
              fontSize: 11,
              fontWeight: 600,
              marginTop: 1,
            }}
          >
            {subtitle}
          </small>
        </div>
      )}
    </div>
  );
}
