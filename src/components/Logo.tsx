import { useApp } from '../context/AppContext';
import { Icon } from './Icon';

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
      <span
        className="logo-mark"
        style={{
          background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
          color: '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 10,
          width: compact ? 34 : 42,
          height: compact ? 34 : 42,
          boxShadow: '0 2px 6px rgba(2, 132, 199, 0.3)',
        }}
      >
        <Icon name="bottle" size={compact ? 18 : 24} />
      </span>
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
