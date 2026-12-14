import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import { Mail, Lock, Eye, EyeOff } from 'lucide-react';
import Logo from './Logo';
import { AuthShell, Alert } from './ui';
import { useAuth } from '../context/AuthContext';

/**
 * Login screen shared by Patient, Doctor, Organization and Admin so every
 * portal looks and behaves the same. Only the copy / endpoints differ.
 */
const LoginForm = ({
  endpoint,
  redirectTo,
  portalIcon,
  portalLabel,
  title,
  subtitle,
  emailLabel = 'Email Address',
  emailPlaceholder = 'you@example.com',
  submitLabel = 'Sign In',
  forgotTo,
  registerTo,
  registerPrompt = "Don't have an account?",
  registerLabel = 'Register here',
  verifyEmailPath, // organizations: link shown when the email is not verified yet
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { refresh } = useAuth();

  const [formData, setFormData] = useState({ email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [unverifiedEmail, setUnverifiedEmail] = useState('');

  const handleChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setUnverifiedEmail('');
    try {
      const response = await axios.post(endpoint, formData, { withCredentials: true });
      if (response.data.status === 'success') {
        await refresh();
        navigate(location.state?.from || redirectTo, { replace: true });
      }
    } catch (err) {
      setError(err.response?.data?.msg || err.response?.data?.message || 'Login failed. Please check your credentials.');
      if (verifyEmailPath && err.response?.data?.needsEmailVerification) {
        setUnverifiedEmail(err.response?.data?.email || formData.email);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      logo={<Logo size={64} />}
      badge={portalIcon}
      badgeText={portalLabel}
      title={title}
      subtitle={subtitle}
      footer={
        registerTo && (
          <>
            {registerPrompt}{' '}
            <Link to={registerTo}>{registerLabel}</Link>
          </>
        )
      }
    >
      <Alert tone="error">
        {error}
        {unverifiedEmail && (
          <div style={{ marginTop: '0.5rem' }}>
            <Link to={`${verifyEmailPath}?email=${encodeURIComponent(unverifiedEmail)}`} style={{ fontWeight: 700, textDecoration: 'underline' }}>
              Verify your email address now &rarr;
            </Link>
          </div>
        )}
      </Alert>

      <form onSubmit={handleSubmit} className="flex flex-col">
        <div className="input-group">
          <label className="input-label" htmlFor="email">{emailLabel}</label>
          <div className="input-wrap">
            <span className="input-icon" aria-hidden="true"><Mail size={18} /></span>
            <input
              type="email" id="email" name="email" autoComplete="username"
              className="input-field input-with-icon" placeholder={emailPlaceholder}
              value={formData.email} onChange={handleChange} required
            />
          </div>
        </div>

        <div className="input-group">
          <label className="input-label" htmlFor="password">Password</label>
          <div className="input-wrap">
            <span className="input-icon" aria-hidden="true"><Lock size={18} /></span>
            <input
              type={showPassword ? 'text' : 'password'} id="password" name="password" autoComplete="current-password"
              className="input-field input-with-icon has-toggle" placeholder="Enter your password"
              value={formData.password} onChange={handleChange} required
            />
            <button type="button" className="input-toggle" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </div>

        {forgotTo && (
          <div className="flex justify-end mb-4" style={{ marginTop: '-0.25rem' }}>
            <Link to={forgotTo} className="text-primary text-sm font-medium hover:underline">Forgot password?</Link>
          </div>
        )}

        <button type="submit" className="btn btn-primary btn-lg w-full" disabled={loading}>
          {loading ? 'Signing in…' : submitLabel}
        </button>
      </form>
    </AuthShell>
  );
};

export default LoginForm;
