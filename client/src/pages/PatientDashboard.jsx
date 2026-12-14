import React, { useState, useEffect } from 'react';
import DashboardShell from '../components/DashboardShell';
import { useNavigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { User, Calendar, Bot } from 'lucide-react';

import AppointmentsList from '../components/AppointmentsList';
import BookAppointment from '../components/BookAppointment';
import PatientProfile from '../components/PatientProfile';

const PatientDashboard = () => {
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const location = useLocation();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState(location.state?.activeTab || 'profile');
  const [appointmentView, setAppointmentView] = useState(location.state?.appointmentView || 'list');

  useEffect(() => {
    if (location.state?.activeTab) setActiveTab(location.state.activeTab);
    if (location.state?.appointmentView) setAppointmentView(location.state.appointmentView);
  }, [location]);

  const fetchProfile = async () => {
    try {
      const response = await axios.get('/api/patients/profile', {
        withCredentials: true
      });
      if (response.data.status === 'success') {
        setProfile(response.data.user);
      }
    } catch (err) {
      setError('Failed to load profile. Please sign in again.');
      if (err.response?.status === 401) {
        navigate('/login');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile();
  }, [navigate]);

  const handleLogout = async () => {
    try {
      await axios.post('/api/patients/auth/logout', {}, { withCredentials: true });
      await refresh();
      navigate('/');
    } catch (err) {
      console.error('Logout failed', err);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center">
        <div className="text-primary text-xl font-medium">Loading Dashboard...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-[80vh] flex flex-col items-center justify-center p-4">
        <div className="bg-red-50 text-red-600 p-4 rounded-lg shadow-sm mb-4 max-w-md text-center">
          {error}
        </div>
        <button onClick={() => navigate('/login')} className="btn btn-primary">Go to Login</button>
      </div>
    );
  }

  return (
    <DashboardShell
      identity={{
        avatar: profile?.name?.charAt(0) || 'P',
        title: profile?.name,
        subtitle: profile?.email,
      }}
      tabs={[
        { id: 'profile', label: 'My Profile', icon: User },
        { id: 'appointments', label: 'Appointments', icon: Calendar, onSelect: () => { setActiveTab('appointments'); setAppointmentView('list'); } },
      ]}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      actions={[
        { key: 'chat', label: 'Chat with AI', icon: Bot, tone: 'success', onClick: () => navigate('/chat') },
      ]}
      onLogout={handleLogout}
      logoutLabel="Logout"
    >

          <div className="card min-h-[500px]">
            {activeTab === 'profile' && (
              <PatientProfile profile={profile} onProfileUpdate={fetchProfile} />
            )}

            {activeTab === 'appointments' && (
              <div className="animate-fade-in">
                {appointmentView === 'list' ? (
                  <AppointmentsList onBookNew={() => setAppointmentView('book')} />
                ) : (
                  <BookAppointment
                    onBack={() => setAppointmentView('list')}
                    onSuccess={() => setAppointmentView('list')}
                    isVerified={profile?.isEmailVerified}
                    initialSpecialty={location.state?.recommendedSpecialty}
                  />
                )}
              </div>
            )}
          </div>
    </DashboardShell>
  );
};

export default PatientDashboard;
