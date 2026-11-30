import {readFileSync} from 'node:fs';
import {initializeApp, cert, applicationDefault} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';

const args = process.argv.slice(2);
const emailArg = args.find((a) => a.startsWith('--email='))?.split('=')[1] || args[0];
const keyPath = args.find((a) => a.startsWith('--key='))?.split('=')[1];
const projectId = args.find((a) => a.startsWith('--project='))?.split('=')[1];

if (!emailArg || !emailArg.includes('@')) {
  console.error('Usage: node functions/scripts/grant-admin.mjs <manager-email> [--key=service-account.json] [--project=project-id]');
  process.exit(1);
}

const credential = keyPath
  ? cert(JSON.parse(readFileSync(keyPath, 'utf8')))
  : applicationDefault();

initializeApp({
  credential,
  ...(projectId ? {projectId} : {})
});

const auth = getAuth();
const user = await auth.getUserByEmail(emailArg.trim().toLowerCase());
await auth.setCustomUserClaims(user.uid, {
  ...(user.customClaims || {}),
  admin: true,
  role: 'admin'
});

console.log(`Granted admin=true to ${user.email} (uid=${user.uid}). Ask the manager to log out and log back in to refresh the token.`);
