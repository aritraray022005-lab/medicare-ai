import React from 'react';
import { Building2 } from 'lucide-react';
import LoginForm from '../components/LoginForm';

const OrganizationLogin = () => (
  <LoginForm
    endpoint="/api/organizations/auth/login"
    redirectTo="/organization/dashboard"
    portalIcon={Building2}
    portalLabel="Organization Portal"
    title="Facility Sign In"
    subtitle="Sign in with your registered hospital or clinic account"
    emailLabel="Organization Email"
    emailPlaceholder="contact@hospital.org"
    submitLabel="Sign In as Organization"
    registerTo="/organization/register"
    registerPrompt="Don't have an organization account?"
    registerLabel="Register your facility"
    verifyEmailPath="/organization/verify-email"
  />
);

export default OrganizationLogin;
