import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import Logo from './Logo';

/**
 * One landing-page layout for the Doctor and Organization portals so both look identical.
 * features: [{ icon, title, desc }]
 */
const PortalLanding = ({ badgeIcon: BadgeIcon, badge, titleLead = 'MEDICARE AI', titleAccent, lead, loginTo, loginLabel, registerTo, registerLabel, featuresTitle, features = [] }) => (
  <div className="animate-fade-in">
    <section className="hero portal-hero">
      <div className="container portal-hero-inner">
        <Logo size={80} text={false} />
        {badge && (
          <span className="pill">
            {BadgeIcon && <BadgeIcon size={16} aria-hidden="true" />} {badge}
          </span>
        )}
        <h1 className="display portal-title">
          {titleLead} <span className="gradient-text">{titleAccent}</span>
        </h1>
        <p className="portal-lead">{lead}</p>
        <div className="portal-cta">
          <Link to={loginTo} className="btn btn-primary btn-lg">{loginLabel}</Link>
          <Link to={registerTo} className="btn btn-outline btn-lg">{registerLabel} <ArrowRight size={18} /></Link>
        </div>
      </div>
    </section>

    {features.length > 0 && (
      <section className="container portal-features">
        <h2 className="display portal-features-title">{featuresTitle}</h2>
        <div className="portal-feature-grid">
          {features.map(({ icon: Icon, title, desc }) => (
            <div key={title} className="feat-card portal-feature">
              <span className="portal-feature-icon"><Icon size={22} aria-hidden="true" /></span>
              <h3>{title}</h3>
              <p>{desc}</p>
            </div>
          ))}
        </div>
      </section>
    )}
  </div>
);

export default PortalLanding;
