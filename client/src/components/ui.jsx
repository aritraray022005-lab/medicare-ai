import React from 'react';
import { AlertCircle, CheckCircle, Info, AlertTriangle, Inbox, Eye, EyeOff, Lock } from 'lucide-react';
import { useRole, themeClass, AUTH_PANEL } from './roleTheme';
import { LogoMark } from './Logo';

const ALERT_ICON = { error: AlertCircle, success: CheckCircle, warning: AlertTriangle, info: Info };

/** Consistent feedback banner. tone: error | success | warning | info */
export const Alert = ({ tone = 'info', title, children, className = '' }) => {
  // Callers pass things like {error}{extra && ...}; treat '', null and false as "nothing to show".
  const hasContent = React.Children.toArray(children).some((c) => c !== '' && c !== null && c !== false);
  if (!hasContent && !title) return null;
  const Icon = ALERT_ICON[tone] || Info;
  return (
    <div className={`alert alert-${tone} ${className}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon size={18} className="alert-icon" aria-hidden="true" />
      <div className="alert-body">
        {title && <strong className="alert-title">{title}</strong>}
        {hasContent && <div>{children}</div>}
      </div>
    </div>
  );
};

/** Small status pill. tone: success | warning | danger | info | neutral */
export const Badge = ({ tone = 'neutral', icon: Icon, children }) => (
  <span className={`badge badge-${tone}`}>
    {Icon && <Icon size={12} aria-hidden="true" />}
    {children}
  </span>
);

/** Page / panel heading with optional action buttons on the right. */
export const PageHead = ({ title, subtitle, actions }) => (
  <div className="page-head">
    <div className="page-head-text">
      <h2>{title}</h2>
      {subtitle && <p>{subtitle}</p>}
    </div>
    {actions && <div className="page-head-actions">{actions}</div>}
  </div>
);

/** Grid wrapper + card for headline numbers. */
export const StatGrid = ({ children }) => <div className="stat-grid">{children}</div>;
export const StatCard = ({ icon: Icon, label, value, hint, tone = 'primary', onClick }) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className={`stat-card tone-${tone}${onClick ? ' clickable' : ''}`}>
      {Icon && (
        <span className="stat-icon"><Icon size={20} aria-hidden="true" /></span>
      )}
      <span className="stat-body">
        <span className="stat-value">{value}</span>
        <span className="stat-label">{label}</span>
        {hint && <span className="stat-hint">{hint}</span>}
      </span>
    </Tag>
  );
};

/** Segmented control that scrolls sideways on small screens. */
export const SubTabs = ({ tabs, active, onChange }) => (
  <div className="subtabs" role="tablist">
    {tabs.map(({ id, label, icon: Icon, count }) => (
      <button
        key={id}
        type="button"
        role="tab"
        aria-selected={active === id}
        onClick={() => onChange(id)}
        className={`subtab${active === id ? ' active' : ''}`}
      >
        {Icon && <Icon size={14} aria-hidden="true" />}
        {label}
        {count !== undefined && count !== null && <span className="subtab-count">{count}</span>}
      </button>
    ))}
  </div>
);

export const EmptyState = ({ icon: Icon = Inbox, title, children }) => (
  <div className="empty-state">
    <Icon size={34} aria-hidden="true" />
    <p className="empty-title">{title}</p>
    {children && <p className="empty-text">{children}</p>}
  </div>
);

/** Shared frame for every login / register / verify / reset page: brand panel + form card. */
export const AuthShell = ({ logo, badge: BadgeIcon, badgeText, title, subtitle, wide = false, children, footer }) => {
  const role = useRole();
  const panel = AUTH_PANEL[role];
  return (
    <div className={`auth-layout ${themeClass(role)} animate-fade-in`}>
      <aside className="auth-aside" aria-hidden="true">
        <div className="auth-aside-brand">
          <span className="mark"><LogoMark size={28} /></span>
          <span>MEDICARE AI</span>
        </div>
        <div>
          <h2>{panel.heading}</h2>
          <p className="lead">{panel.lead}</p>
        </div>
        <ul className="auth-points">
          {panel.points.map(({ icon: Icon, title: t, sub }) => (
            <li key={t}>
              <span className="pt-icon"><Icon size={18} /></span>
              <span><b>{t}</b><span className="sub">{sub}</span></span>
            </li>
          ))}
        </ul>
      </aside>

      <div className="auth-main">
        <div className={`auth-card${wide ? ' auth-card-wide' : ''}`}>
          <div className="auth-head">
            {logo}
            {badgeText && (
              <span className="auth-badge">
                {BadgeIcon && <BadgeIcon size={14} aria-hidden="true" />} {badgeText}
              </span>
            )}
            <h1 className="auth-title">{title}</h1>
            {subtitle && <p className="auth-subtitle">{subtitle}</p>}
          </div>
          {children}
          {footer && <div className="auth-footer">{footer}</div>}
        </div>
      </div>
    </div>
  );
};

/** Password input with a show/hide toggle and optional strength meter. */
const strength = (pw) => {
  let n = 0;
  if (pw.length >= 8) n++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) n++;
  if (/\d/.test(pw)) n++;
  if (/[^A-Za-z0-9]/.test(pw)) n++;
  return pw ? Math.max(1, n) : 0;
};
const STRENGTH_LABEL = ['', 'Weak', 'Fair', 'Good', 'Strong'];

export const PasswordField = ({ id = 'password', name = 'password', label = 'Password', value, onChange, placeholder = 'Create a strong password', autoComplete = 'new-password', meter = false, minLength = 8, required = true, className = 'input-group' }) => {
  const [show, setShow] = React.useState(false);
  const score = meter ? strength(value || '') : 0;
  return (
    <div className={className}>
      <label className="input-label" htmlFor={id}>{label}</label>
      <div className="input-wrap">
        <span className="input-icon" aria-hidden="true"><Lock size={18} /></span>
        <input
          type={show ? 'text' : 'password'} id={id} name={name} autoComplete={autoComplete}
          className="input-field input-with-icon has-toggle" placeholder={placeholder}
          value={value} onChange={onChange} required={required} minLength={minLength}
        />
        <button type="button" className="input-toggle" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {meter && value ? (
        <>
          <div className="pw-meter" data-score={score} aria-hidden="true"><i /><i /><i /><i /></div>
          <div className="pw-meter-label">Password strength: {STRENGTH_LABEL[score]}</div>
        </>
      ) : null}
    </div>
  );
};
