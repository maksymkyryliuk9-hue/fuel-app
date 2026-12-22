// Builds the web app for iOS and copies it, with the native plugins, into ios/.
// Usage: npm run ios:sync   (Capacitor needs Node 24 or newer)
// Set VITE_API_BASE to point the app at another server, such as a preview deployment.
import { execSync } from 'node:child_process';

// Inside the app there is no server behind a relative /api path, so a build without this looks fine
// but can't scan or search.
const base = process.env.VITE_API_BASE || 'https://fuel-application.vercel.app';
if (!/^https:\/\/[^/]+/.test(base)) {
  console.error('VITE_API_BASE must be the https:// address of a deployed server.');
  process.exit(1);
}
for (const cmd of ['npm run build', 'npx cap sync ios']) execSync(cmd, { stdio: 'inherit', env: { ...process.env, VITE_API_BASE: base } });
