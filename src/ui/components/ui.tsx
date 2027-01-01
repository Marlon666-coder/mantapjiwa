import type { CSSProperties, ReactNode } from 'react';

export function Panel({ children, style, className }: { children: ReactNode; style?: CSSProperties; className?: string }) {
  return (
    <div
      className={className}
      style={{
        background: 'var(--panel)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        backdropFilter: 'blur(12px)',
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function Button({
  children,
  onClick,
  variant = 'default',
  disabled,
  style,
  full,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  style?: CSSProperties;
  full?: boolean;
  title?: string;
}) {
  const bg =
    variant === 'primary'
      ? 'linear-gradient(135deg, var(--accent), var(--accent2))'
      : variant === 'danger'
        ? 'rgba(255,82,104,0.14)'
        : variant === 'ghost'
          ? 'transparent'
          : 'rgba(255,255,255,0.06)';
  const color = variant === 'primary' ? '#05121a' : variant === 'danger' ? 'var(--danger)' : 'var(--text)';
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={{
        background: bg,
        color,
        border: variant === 'ghost' ? '1px solid var(--border)' : variant === 'danger' ? '1px solid rgba(255,82,104,0.4)' : '1px solid var(--border)',
        padding: '11px 18px',
        borderRadius: 10,
        fontFamily: 'var(--head)',
        fontWeight: 600,
        fontSize: 16,
        letterSpacing: '0.04em',
        textTransform: 'uppercase',
        width: full ? '100%' : undefined,
        opacity: disabled ? 0.45 : 1,
        transition: 'transform 0.12s ease, filter 0.12s ease',
        ...style,
      }}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLButtonElement).style.transform = 'scale(0.97)';
      }}
      onPointerUp={(e) => {
        (e.currentTarget as HTMLButtonElement).style.transform = '';
      }}
      onPointerLeave={(e) => {
        (e.currentTarget as HTMLButtonElement).style.transform = '';
      }}
    >
      {children}
    </button>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  style?: CSSProperties;
}) {
  return (
    <div style={{ display: 'flex', gap: 4, background: 'rgba(0,0,0,0.3)', padding: 4, borderRadius: 10, ...style }}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          style={{
            flex: 1,
            padding: '8px 10px',
            borderRadius: 7,
            background: value === o.value ? 'linear-gradient(135deg, var(--accent), var(--accent2))' : 'transparent',
            color: value === o.value ? '#05121a' : 'var(--muted)',
            fontFamily: 'var(--head)',
            fontWeight: 600,
            fontSize: 14,
            letterSpacing: '0.03em',
            textTransform: 'uppercase',
            whiteSpace: 'nowrap',
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({ value, min, max, step, onChange, label, format }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; label: string; format?: (v: number) => string }) {
  return (
    <label style={{ display: 'block' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--muted)', marginBottom: 6 }}>
        <span>{label}</span>
        <span className="mono" style={{ color: 'var(--text)' }}>{format ? format(value) : value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ width: '100%', accentColor: 'var(--accent)' }}
      />
    </label>
  );
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button onClick={() => onChange(!value)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '10px 0', color: 'var(--text)' }}>
      <span style={{ fontSize: 14, color: 'var(--muted)' }}>{label}</span>
      <span
        style={{
          width: 44,
          height: 26,
          borderRadius: 13,
          background: value ? 'var(--accent)' : 'rgba(255,255,255,0.12)',
          position: 'relative',
          transition: 'background 0.2s ease',
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: 3,
            left: value ? 21 : 3,
            width: 20,
            height: 20,
            borderRadius: '50%',
            background: '#fff',
            transition: 'left 0.2s ease',
          }}
        />
      </span>
    </button>
  );
}

export function ScreenHeader({ title, onBack, right }: { title: string; onBack: () => void; right?: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20 }}>
      <Button variant="ghost" onClick={onBack} style={{ padding: '8px 14px' }}>
        ← Back
      </Button>
      <h1 style={{ fontSize: 30, flex: 1 }}>{title}</h1>
      {right}
    </div>
  );
}

export function StatBar({ label, left, right, leftColor, rightColor }: { label: string; left: number; right: number; leftColor: string; rightColor: string }) {
  const total = left + right || 1;
  const lp = (left / total) * 100;
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
        <span className="mono">{left}</span>
        <span style={{ color: 'var(--muted)', fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</span>
        <span className="mono">{right}</span>
      </div>
      <div style={{ display: 'flex', height: 6, borderRadius: 3, overflow: 'hidden', background: 'rgba(255,255,255,0.08)' }}>
        <div style={{ width: `${lp}%`, background: leftColor }} />
        <div style={{ width: `${100 - lp}%`, background: rightColor }} />
      </div>
    </div>
  );
}
