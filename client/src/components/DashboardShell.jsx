import React from 'react';
import { LogOut } from 'lucide-react';
import { useRole, themeClass } from './roleTheme';

/**
 * Shared layout for every role's dashboard (patient, doctor, organization, admin).
 *
 * Desktop: sticky sidebar (identity card + vertical nav).
 * Mobile : compact identity card, then a sticky horizontally-scrollable tab bar,
 *          so content starts right away instead of below a tall sidebar.
 *
 * identity: { avatar: ReactNode, title: string, subtitle?: string, badges?: ReactNode }
 * tabs    : [{ id, label, icon: LucideIcon, badge?: number|string, onSelect?: () => void }]
 * actions : [{ key, label, icon, onClick, tone?: 'success' }]   (extra buttons below the tabs)
 */
const DashboardShell = ({
  identity,
  tabs = [],
  activeTab,
  onTabChange,
  actions = [],
  onLogout,
  logoutLabel = 'Sign out',
  children,
}) => {
  const role = useRole();
  return (
  <div className={`container dash-page ${themeClass(role)} animate-fade-in`}>
    <div className="dash-layout">
      <aside className="dash-side">
        <div className="card dash-identity">
          <div className="dash-avatar">{identity?.avatar}</div>
          <div className="dash-identity-text">
            <h3 className="dash-title">{identity?.title}</h3>
            {identity?.subtitle && <p className="dash-subtitle">{identity.subtitle}</p>}
            {identity?.badges && <div className="dash-badges">{identity.badges}</div>}
          </div>
        </div>

        <nav className="dash-nav" aria-label="Dashboard sections">
          {tabs.map(({ id, label, icon: Icon, badge, onSelect }) => (
            <button
              key={id}
              type="button"
              onClick={() => (onSelect ? onSelect() : onTabChange(id))}
              className={`dash-nav-item${activeTab === id ? ' active' : ''}`}
              aria-current={activeTab === id ? 'page' : undefined}
            >
              {Icon && <Icon size={18} aria-hidden="true" />}
              <span className="dash-nav-label">{label}</span>
              {badge ? <span className="dash-nav-badge">{badge}</span> : null}
            </button>
          ))}

          {actions.map(({ key, label, icon: Icon, onClick, tone }) => (
            <button
              key={key}
              type="button"
              onClick={onClick}
              className={`dash-nav-item dash-nav-action${tone ? ` tone-${tone}` : ''}`}
            >
              {Icon && <Icon size={18} aria-hidden="true" />}
              <span className="dash-nav-label">{label}</span>
            </button>
          ))}

          {onLogout && (
            <button type="button" onClick={onLogout} className="dash-nav-item dash-nav-logout">
              <LogOut size={18} aria-hidden="true" />
              <span className="dash-nav-label">{logoutLabel}</span>
            </button>
          )}
        </nav>
      </aside>

      <main className="dash-main">{children}</main>
    </div>
  </div>
  );
};

export default DashboardShell;
