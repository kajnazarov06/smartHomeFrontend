import { Children, cloneElement, forwardRef, useId } from 'react';
import { AlertCircle, AlertTriangle, Clock3, Lock } from 'lucide-react';
import { ROLE } from '../lib/permissions';
import { describeError } from '../api/client';

export function Spinner({ className = '' }) {
  return <span className={`spinner ${className}`} aria-hidden="true" />;
}

/** variant: primary | secondary | text | danger | danger-outline | danger-text */
export const Button = forwardRef(function Button(
  { variant = 'secondary', loading = false, block = false, className = '', children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`btn btn-${variant} ${block ? 'btn-block' : ''} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
});

export const IconButton = forwardRef(function IconButton({ label, subtle, className = '', children, ...rest }, ref) {
  return (
    <button ref={ref} type="button" className={`icon-btn ${subtle ? 'subtle' : ''} ${className}`} aria-label={label} {...rest}>
      {children}
    </button>
  );
});

/** `locked`: shown but not usable for lack of a permission (stays focusable so its `Locked` tooltip can be read). */
export function Toggle({ checked, onChange, label, disabled, locked = false, ...rest }) {
  return (
    <button
      type="button"
      role="switch"
      className="toggle"
      aria-checked={!!checked}
      aria-label={locked ? `${label}, locked` : label}
      aria-disabled={locked || undefined}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!locked) onChange?.(!checked);
      }}
      {...rest}
    />
  );
}

/**
 * A single action the user can see but not use: its one child (rendered with `aria-disabled`) gets a hover/focus
 * tooltip saying whom to ask. `icon` adds a small lock before it.
 */
export function Locked({ hint, icon = false, className = '', children }) {
  const tipId = useId();
  const child = Children.only(children);
  return (
    <span className={`tip-wrap locked ${className}`}>
      {icon && <Lock size={14} className="lock-icon" aria-hidden="true" />}
      {cloneElement(child, { 'aria-describedby': tipId })}
      <span id={tipId} className="tooltip" role="tooltip">
        {hint}
      </span>
    </span>
  );
}

/** "Owner" / "Member" next to the user's name. */
export function RoleBadge({ role }) {
  if (!role) return null;
  return <span className={`badge badge-role ${role === ROLE.OWNER ? 'owner' : ''}`}>{role === ROLE.OWNER ? 'Owner' : 'Member'}</span>;
}

/** Round avatar with the first letter of a name. */
export function Initial({ name, size }) {
  return (
    <span className="avatar initial" style={size ? { width: size, height: size } : undefined} aria-hidden="true">
      {(name || '?').charAt(0).toUpperCase()}
    </span>
  );
}

export const TextField = forwardRef(function TextField({ label, error, hint, className = '', id, ...rest }, ref) {
  const autoId = useId();
  const inputId = id || autoId;
  const describedBy = error ? `${inputId}-err` : hint ? `${inputId}-hint` : undefined;
  return (
    <div className="field">
      {label && (
        <label htmlFor={inputId} className="label">
          {label}
        </label>
      )}
      <input
        ref={ref}
        id={inputId}
        className={`input ${error ? 'err' : ''} ${className}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...rest}
      />
      {error ? (
        <span id={`${inputId}-err`} className="field-error">
          {error}
        </span>
      ) : hint ? (
        <span id={`${inputId}-hint`} className="hint">
          {hint}
        </span>
      ) : null}
    </div>
  );
});

export function SelectField({ label, children, id, ...rest }) {
  const autoId = useId();
  const selectId = id || autoId;
  return (
    <div className="field">
      <label htmlFor={selectId} className="label">
        {label}
      </label>
      <select id={selectId} className="select" {...rest}>
        {children}
      </select>
    </div>
  );
}

/** status: online | offline | pairing | error */
export function StatusBadge({ status, children }) {
  const text = children ?? { online: 'Online', offline: 'Offline', pairing: 'Pairing', error: 'Error' }[status];
  return (
    <span className={`badge badge-${status}`}>
      <span className="badge-dot" aria-hidden="true" />
      {text}
    </span>
  );
}

/** 0–4 bars; 1 bar or less shows in the warning colour. */
export function WifiIndicator({ bars = 0, offline = false }) {
  const weak = !offline && bars <= 1 && bars > 0;
  const on = weak ? 'var(--warn)' : 'var(--text)';
  const off = 'var(--muted-fill)';
  const label = offline || bars === 0 ? 'No Wi-Fi signal' : `${weak ? 'Weak Wi-Fi, ' : 'Wi-Fi '}${bars} of 4 bars`;
  const shown = offline ? 0 : bars;
  const rects = [
    [0, 11, 5],
    [5, 7.5, 8.5],
    [10, 4, 12],
    [15, 0, 16],
  ];
  return (
    <svg width="18" height="16" viewBox="0 0 18 16" role="img" aria-label={label} style={{ flex: 'none' }}>
      <title>{label}</title>
      {rects.map(([x, y, h], i) => (
        <rect key={x} x={x} y={y} width="3" height={h} rx="1" fill={i < shown ? on : off} />
      ))}
    </svg>
  );
}

/** Re-runs a short fade whenever the value changes (live updates, no layout shift). */
export function FadeValue({ value, className = '', ...rest }) {
  return (
    <span key={String(value)} className={`fade-value ${className}`} {...rest}>
      {value}
    </span>
  );
}

export function Skeleton({ width, height, radius, style, className = '' }) {
  return <div className={`sk ${className}`} style={{ width, height, borderRadius: radius, ...style }} aria-hidden="true" />;
}

export function LogoMark({ size = 18, strokeWidth = 2 }) {
  return <Clock3 size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}

/** Logo + "Smart Home" for the top bar; wrap it in a Link or a span with class `brand`. */
export function BrandName() {
  return (
    <>
      <span className="brand-mark">
        <LogoMark />
      </span>
      Smart Home
    </>
  );
}

/** Large logo above the sign-in / sign-up / boot-error cards. */
export function AuthLogo() {
  return (
    <div className="auth-logo">
      <span className="mark">
        <LogoMark size={30} strokeWidth={1.75} />
      </span>
      <div className="t">Smart Home</div>
    </div>
  );
}

const BANNER_ICON = { error: AlertCircle, warn: AlertTriangle };

/** tone: error | warn | info. Error and warn are announced (role="alert"). */
export function Banner({ tone = 'error', children }) {
  const Icon = BANNER_ICON[tone];
  return (
    <div className={`banner banner-${tone}`} role={Icon ? 'alert' : undefined}>
      {Icon && <Icon size={18} aria-hidden="true" />}
      <span>{children}</span>
    </div>
  );
}

/**
 * Empty or message state: optional `icon` (shown in a round badge) or `media` (shown as is), a title, a line of
 * text and an `action`. `card={false}` when it sits inside another card.
 */
export function EmptyState({ icon, media, title, text, action, card = true, className = '', style }) {
  return (
    <div className={`${card ? 'card ' : ''}empty ${className}`} style={style}>
      {icon && <span className="empty-icon">{icon}</span>}
      {media}
      {(title || text) && (
        <div>
          {title && <div className="empty-title">{title}</div>}
          {text && <div className="empty-text">{text}</div>}
        </div>
      )}
      {action}
    </div>
  );
}

/** A load error: `title`, the error's text and Try again. */
export function ErrorState({ title, error, onRetry, ...rest }) {
  return (
    <EmptyState
      title={title}
      text={describeError(error)}
      action={
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      }
      {...rest}
    />
  );
}
