import type { IconName } from '../types';
import { Icon } from './Icon';

export function Metric({
  icon,
  label,
  value,
  tone = 'blue',
  negative = false,
  active = false,
  onClick,
}: {
  icon: IconName;
  label: string;
  value: string;
  tone?: 'blue' | 'green' | 'red' | 'purple';
  negative?: boolean;
  active?: boolean;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span className="metric-icon">
        <Icon name={icon} size={22} />
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <small>{label}</small>
        <strong className="tabular-nums" style={negative ? { color: '#dc2626' } : undefined}>
          {value}
        </strong>
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`metric-card ${tone}`}
        aria-pressed={active}
        style={{
          textAlign: 'left',
          cursor: 'pointer',
          width: '100%',
          border: active ? '2px solid #0284C7' : undefined,
          boxShadow: active ? '0 0 0 3px rgba(2, 132, 199, 0.12)' : undefined,
          transition: 'all 0.15s ease',
        }}
      >
        {content}
      </button>
    );
  }

  return <div className={`metric-card ${tone}`}>{content}</div>;
}
