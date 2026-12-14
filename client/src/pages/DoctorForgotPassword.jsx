import Logo from '../components/Logo';
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { AuthShell, Alert, PasswordField } from '../components/ui';

const DoctorForgotPassword = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleSendOtp = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccess('');
    
    try {
      const response = await axios.post('/api/doctors/change-password/send-otp', { email });
      if (response.data.status === 'success') {
        setSuccess('OTP has been sent to your email.');
        setStep(2);
      }
    } catch (err) {
      setError(err.response?.data?.msg || err.response?.data?.message || 'Failed to send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccess('');
    
    try {
      const response = await axios.post('/api/doctors/change-password/verify-otp', { 
        email, 
        OTP: otp 
      });
      if (response.status === 200) {
        setSuccess('OTP verified successfully.');
        setStep(3);
      }
    } catch (err) {
      setError(err.response?.data?.msg || err.response?.data?.message || 'Invalid OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccess('');
    
    try {
      const response = await axios.post('/api/doctors/change-password', { 
        email, 
        OTP: otp,
        newpassword: newPassword
      });
      if (response.data.status === 'success') {
        setSuccess('Password changed successfully! Redirecting to login...');
        setTimeout(() => navigate('/doctor/login'), 2000);
      }
    } catch (err) {
      setError(err.response?.data?.msg || err.response?.data?.message || 'Failed to change password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      logo={<Logo size={64} />}
      badge={step === 1 ? Mail : step === 2 ? ShieldCheck : KeyRound}
      badgeText="Doctor Portal"
      title={step === 1 ? 'Forgot your password?' : step === 2 ? 'Enter your code' : 'Set a new password'}
      subtitle={
        step === 1 ? 'Enter your account email and we will send you a 6-digit code.' :
        step === 2 ? `We sent a code to ${email}. Enter it below to continue.` :
        'Choose a new password you have not used before.'
      }
      footer={<Link to="/doctor/login">Back to doctor sign in</Link>}
    >
      <Alert tone="error">{error}</Alert>
      <Alert tone="success">{success}</Alert>

      {step === 1 && (
        <form onSubmit={handleSendOtp} className="flex flex-col">
          <div className="input-group">
            <label className="input-label" htmlFor="email">Email address</label>
            <div className="input-wrap">
              <span className="input-icon" aria-hidden="true"><Mail size={18} /></span>
              <input type="email" id="email" className="input-field input-with-icon" placeholder="you@example.com"
                value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </div>
          </div>
          <button type="submit" className="btn btn-primary btn-lg w-full" disabled={loading}>
            {loading ? 'Sending code…' : 'Send code'}
          </button>
        </form>
      )}

      {step === 2 && (
        <form onSubmit={handleVerifyOtp} className="flex flex-col">
          <div className="input-group">
            <label className="input-label" htmlFor="otp">6-digit code</label>
            <input type="text" id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              className="input-field otp-field" placeholder="000000"
              value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} required />
          </div>
          <button type="submit" className="btn btn-primary btn-lg w-full" disabled={loading}>
            {loading ? 'Verifying…' : 'Verify code'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm mt-3 self-center" onClick={() => { setStep(1); setOtp(''); setError(''); setSuccess(''); }}>
            Use a different email
          </button>
        </form>
      )}

      {step === 3 && (
        <form onSubmit={handleChangePassword} className="flex flex-col">
          <PasswordField id="newPassword" name="newPassword" label="New password" placeholder="At least 8 characters"
            value={newPassword} onChange={(e) => setNewPassword(e.target.value)} meter />
          <button type="submit" className="btn btn-primary btn-lg w-full" disabled={loading}>
            {loading ? 'Resetting…' : 'Reset password'}
          </button>
        </form>
      )}
    </AuthShell>
  );
};

export default DoctorForgotPassword;
