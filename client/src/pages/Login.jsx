import React from 'react';
import { Activity } from 'lucide-react';
import LoginForm from '../components/LoginForm';

const Login = () => (
  <LoginForm
    endpoint="/api/patients/auth/login"
    redirectTo="/dashboard"
    portalIcon={Activity}
    portalLabel="Patient Portal"
    title="Welcome Back"
    subtitle="Sign in to your patient account"
    forgotTo="/forgot-password"
    registerTo="/register"
  />
);

export default Login;
