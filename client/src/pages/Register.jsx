import Logo from '../components/Logo';
import { AuthShell, Alert } from '../components/ui';
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { UserPlus } from 'lucide-react';

const Register = () => {
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [formData, setFormData] = useState({ name: '', email: '', password: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccess('');

    try {
      // API call to the backend
      const response = await axios.post('/api/patients/auth/register', formData, {
        withCredentials: true
      });

      if (response.data.status === 'success') {
        setSuccess('Registration successful! Redirecting to dashboard...');
        await refresh();
        setTimeout(() => navigate('/dashboard'), 1000);
      }
    } catch (err) {
      setError(err.response?.data?.msg || err.response?.data?.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      logo={<Logo size={64} />}
      badge={UserPlus}
      badgeText="Patient Portal"
      title="Create Account"
      subtitle="Join MEDICARE AI as a patient"
      footer={
        <>
          Already have an account? <Link to="/login">Sign in here</Link>
        </>
      }
    >
        <Alert tone="error">{error}</Alert>
        <Alert tone="success">{success}</Alert>

        <form onSubmit={handleSubmit} className="flex flex-col">
          <div className="input-group">
            <label className="input-label" htmlFor="name">Full Name</label>
            <input
              type="text"
              id="name"
              name="name"
              className="input-field"
              placeholder="John Doe"
              value={formData.name}
              onChange={handleChange}
              required
            />
          </div>

          <div className="input-group">
            <label className="input-label" htmlFor="email">Email Address</label>
            <input
              type="email"
              id="email"
              name="email"
              className="input-field"
              placeholder="john@example.com"
              value={formData.email}
              onChange={handleChange}
              required
            />
          </div>

          <div className="input-group mb-6">
            <label className="input-label" htmlFor="password">Password</label>
            <input
              type="password"
              id="password"
              name="password"
              className="input-field"
              placeholder="Create a strong password"
              value={formData.password}
              onChange={handleChange}
              required
              minLength="8"
            />
          </div>

          <button type="submit" className="btn btn-primary btn-lg w-full" disabled={loading} >
            {loading ? 'Creating Account...' : 'Register'}
          </button>
        </form>
    </AuthShell>
  );
};

export default Register;
