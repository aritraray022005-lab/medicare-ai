import React from 'react';
import { Stethoscope } from 'lucide-react';
import LoginForm from '../components/LoginForm';

const DoctorLogin = () => (
  <LoginForm
    endpoint="/api/doctors/auth/login"
    redirectTo="/doctor/dashboard"
    portalIcon={Stethoscope}
    portalLabel="Doctor Portal"
    title="Doctor Sign In"
    subtitle="Sign in to your doctor account"
    forgotTo="/doctor/forgot-password"
    registerTo="/doctor/register"
  />
);

export default DoctorLogin;
