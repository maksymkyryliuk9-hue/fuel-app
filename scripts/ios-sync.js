// Builds the web app for iOS and copies it, with the native plugins, into ios/.
// Usage: VITE_API_BASE=https://your-app.vercel.app npm run ios:sync   (Capacitor needs Node 24 or newer)
import { execSync } from 'node:child_process';

// Inside the app there is no server behind a relative /api path, so a build without this looks fine
// but can't scan or search.
if (!/^https:\/\/[^/]+/.test(process.env.VITE_API_BASE || '')) {
  console.error('Set VITE_API_BASE to the deployed https:// address of the app.');
  process.exit(1);
}
for (const cmd of ['npm run build', 'npx cap sync ios']) execSync(cmd, { stdio: 'inherit' });
