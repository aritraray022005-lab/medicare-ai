import React from 'react';
import { AlertCircle, CheckCircle, Info, AlertTriangle, Inbox } from 'lucide-react';

const ALERT_ICON = { error: AlertCircle, success: CheckCircle, warning: AlertTriangle, info: Info };

/** Consistent feedback banner. tone: error | success | warning | info */
export const Alert = ({ tone = 'info', title, children, className = '' }) => {
  if (!children && !title) return null;
  const Icon = ALERT_ICON[tone] || Info;
  return (
    <div className={`alert alert-${tone} ${className}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon size={18} className="alert-icon" aria-hidden="true" />
      <div className="alert-body">
        {title && <strong className="alert-title">{title}</strong>}
        {children && <div>{children}</div>}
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

/** Shared frame for every login / register / verify / reset page. */
export const AuthShell = ({ logo, badge: BadgeIcon, badgeText, title, subtitle, wide = false, children, footer }) => (
  <div className="auth-layout animate-fade-in">
    <div className={`auth-card${wide ? ' auth-card-wide' : ''}`}>
      <div className="auth-head">
        {logo}
        {badgeText && (
          <span className="auth-badge">
            {BadgeIcon && <BadgeIcon size={15} aria-hidden="true" />} {badgeText}
          </span>
        )}
        <h2 className="auth-title">{title}</h2>
        {subtitle && <p className="auth-subtitle">{subtitle}</p>}
      </div>
      {children}
      {footer && <div className="auth-footer">{footer}</div>}
    </div>
  </div>
);
