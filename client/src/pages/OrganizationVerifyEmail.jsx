import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import axios from 'axios';
import { Mail, RefreshCw } from 'lucide-react';
import Logo from '../components/Logo';
import { AuthShell, Alert } from '../components/ui';
import { useAuth } from '../context/AuthContext';

const RESEND_COOLDOWN_SECONDS = 60;

const OrganizationVerifyEmail = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { refresh } = useAuth();

  const emailParam = searchParams.get('email') || '';
  const registered = searchParams.get('registered') === 'true';
  // The server tells us whether the registration email was really delivered.
  const emailFailed = registered && searchParams.get('emailSent') === 'false';

  const [email, setEmail] = useState(emailParam);
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(
    registered && !emailFailed ? 'Registration successful! A verification code has been sent to your email.' : ''
  );
  const [warning, setWarning] = useState(
    emailFailed ? "Your account was created, but we couldn't send the verification email. Tap “Resend code” to try again." : ''
  );
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => setCooldown((c) => c - 1), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const clearMessages = () => { setError(''); setSuccess(''); setWarning(''); };

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!email) { setError('Email address is required.'); return; }
    if (!otp || otp.trim().length !== 6) { setError('Please enter a valid 6-digit code.'); return; }

    setLoading(true);
    clearMessages();
    try {
      const response = await axios.post(
        '/api/organizations/auth/verify-email',
        { email: email.trim().toLowerCase(), otp: otp.trim() },
        { withCredentials: true }
      );
      if (response.data.status === 'success') {
        await refresh();
        navigate('/organization/dashboard', { replace: true });
      }
    } catch (err) {
      setError(err.response?.data?.msg || err.response?.data?.message || 'Verification failed. Please check the code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!email) { setError('Email is required to resend the code.'); return; }
    if (cooldown > 0) return;

    setResending(true);
    clearMessages();
    try {
      const response = await axios.post('/api/organizations/auth/resend-verification-otp', {
        email: email.trim().toLowerCase(),
      });
      if (response.data.status === 'success') {
        setSuccess('A new 6-digit code has been sent to your email. Check your spam folder if you can’t see it.');
        setCooldown(RESEND_COOLDOWN_SECONDS);
      }
    } catch (err) {
      setError(err.response?.data?.msg || err.response?.data?.message || 'Failed to resend the code.');
      // Delivery problems are usually temporary; allow a retry after a short pause.
      if (err.response?.status === 503) setCooldown(15);
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthShell
      logo={<Logo size={64} />}
      badge={Mail}
      badgeText="Organization Portal"
      title="Verify Your Email"
      subtitle="Enter the 6-digit verification code sent to your organization's email address."
      footer={<Link to="/organization/login">Back to Login</Link>}
    >
      <Alert tone="success">{success}</Alert>
      <Alert tone="warning">{warning}</Alert>
      <Alert tone="error">{error}</Alert>

      <form onSubmit={handleVerify} className="flex flex-col">
        <div className="input-group">
          <label className="input-label" htmlFor="email">Organization Email</label>
          <div className="input-wrap">
            <span className="input-icon" aria-hidden="true"><Mail size={18} /></span>
            <input
              type="email" id="email" className="input-field input-with-icon"
              placeholder="contact@hospital.org" value={email}
              onChange={(e) => setEmail(e.target.value)} required
            />
          </div>
        </div>

        <div className="input-group">
          <label className="input-label" htmlFor="otp">6-Digit Verification Code</label>
          <input
            type="text" id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
            className="input-field otp-field" placeholder="000000"
            value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} required
          />
        </div>

        <button type="submit" className="btn btn-primary btn-lg w-full" disabled={loading}>
          {loading ? 'Verifying…' : 'Verify Email & Continue'}
        </button>
      </form>

      <div className="flex justify-center mt-5">
        <button
          type="button" onClick={handleResend} disabled={resending || cooldown > 0}
          className="btn btn-ghost btn-sm"
        >
          <RefreshCw size={14} className={resending ? 'animate-spin' : ''} />
          {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
        </button>
      </div>
    </AuthShell>
  );
};

export default OrganizationVerifyEmail;
