import { useLocation } from 'react-router-dom';
import { Stethoscope, CalendarCheck, Bot, ShieldCheck, Building2, DoorOpen, QrCode, Users, FileCheck2, ClipboardCheck, Activity, BarChart3 } from 'lucide-react';

/** Which portal a URL belongs to. Drives the accent colour (theme-* class) and the auth side panel. */
export const roleFromPath = (pathname = '') => {
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/doctor')) return 'doctor';
  if (pathname.startsWith('/organization')) return 'org';
  return 'patient';
};

export const useRole = () => roleFromPath(useLocation().pathname);
export const themeClass = (role) => `theme-${role}`;

export const AUTH_PANEL = {
  patient: {
    heading: 'Care that fits around your day.',
    lead: 'Find verified doctors, book in minutes and get AI guidance before you step out.',
    points: [
      { icon: CalendarCheck, title: 'Book in minutes', sub: 'Pick a doctor, a clinic and a time that works.' },
      { icon: Bot, title: 'AI symptom guidance', sub: 'Understand what to do next, before you visit.' },
      { icon: Activity, title: 'Everything in one place', sub: 'Appointments, profile and health Q&A together.' },
    ],
  },
  doctor: {
    heading: 'Your practice, without the paperwork.',
    lead: 'Manage appointments, availability and clinic rooms from a single dashboard.',
    points: [
      { icon: ShieldCheck, title: 'Verified profile', sub: 'Patients see your registration is checked.' },
      { icon: BarChart3, title: 'Appointments & analytics', sub: 'Track your day and how your practice is growing.' },
      { icon: DoorOpen, title: 'Book facility rooms', sub: 'Request consultation slots at partner facilities.' },
    ],
  },
  org: {
    heading: 'Run your facility with confidence.',
    lead: 'Rooms, doctors and patient check-in, managed together.',
    points: [
      { icon: Users, title: 'Doctor affiliations', sub: 'Approve the doctors who work from your facility.' },
      { icon: DoorOpen, title: 'Rooms and time slots', sub: 'Publish availability and handle booking requests.' },
      { icon: QrCode, title: 'QR patient check-in', sub: 'Move patients through the front desk faster.' },
    ],
  },
  admin: {
    heading: 'Platform administration.',
    lead: 'Review submissions and keep the MEDICARE AI network trustworthy.',
    points: [
      { icon: FileCheck2, title: 'Verify doctors', sub: 'Check registration numbers and certificates.' },
      { icon: Building2, title: 'Approve facilities', sub: 'Review hospitals and clinics before they go live.' },
      { icon: ClipboardCheck, title: 'Audit-ready', sub: 'Every decision is recorded.' },
    ],
  },
};
export { Stethoscope };
