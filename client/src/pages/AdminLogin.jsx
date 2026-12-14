import React from 'react';
import { Shield } from 'lucide-react';
import LoginForm from '../components/LoginForm';

const AdminLogin = () => (
  <LoginForm
    endpoint="/api/admin/auth/login"
    redirectTo="/admin/dashboard"
    portalIcon={Shield}
    portalLabel="Admin Portal"
    title="Admin Sign In"
    subtitle="Authorized personnel only"
    emailLabel="Admin Email"
    emailPlaceholder="admin@medicare.ai"
    submitLabel="Secure Login"
  />
);

export default AdminLogin;
