export const DEMO_ACCOUNTS = [
  {
    role: 'Admin',
    email: 'demoadmin@campusdesk.test',
    password: 'DemoAdmin@2026',
  },
  {
    role: 'Coordinator',
    email: 'democoordinator@campusdesk.test',
    password: 'DemoCoord@2026',
  },
  {
    role: 'Student',
    email: 'demostudent@campusdesk.test',
    password: 'DemoStudent@2026',
  },
];

const DEMO_EMAILS = new Set(DEMO_ACCOUNTS.map((acct) => acct.email.toLowerCase()));

export function isDemoAccount(email) {
  if (!email) return false;
  return DEMO_EMAILS.has(String(email).trim().toLowerCase());
}
