import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';

const liveProject = 'svxmlejmhlocsjjtftxd';

export function validateReleaseEnvironment(publicEnv, target, expectedProject) {
  if (!['production', 'staging'].includes(target)) throw new Error('Select a release target: production or staging.');
  if (!/^[a-z0-9]{20}$/.test(expectedProject ?? '') ||
      (target === 'production') !== (expectedProject === liveProject)) {
    throw new Error('Release project reference does not match the selected environment.');
  }
  if (publicEnv.VITE_DEMO_MODE && publicEnv.VITE_DEMO_MODE !== 'false') {
    throw new Error('Release builds require demo mode disabled.');
  }
  if (publicEnv.VITE_SUPABASE_URL?.trim().replace(/\/$/, '') !== `https://${expectedProject}.supabase.co`) {
    throw new Error('Public Supabase URL does not match the expected release project.');
  }
  const key = publicEnv.VITE_SUPABASE_ANON_KEY?.trim() ?? '';
  if (/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key)) return;
  if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) {
    try {
      const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'));
      if (payload.role === 'anon' && payload.ref === expectedProject) return;
    } catch {
      // Invalid JWT metadata is reported without echoing the input.
    }
  }
  throw new Error('Provide a publishable key or a matching anonymous JWT. Private and invalid keys are rejected.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    validateReleaseEnvironment(
      loadEnv('production', process.cwd(), 'VITE_'),
      process.env.ERPX_RELEASE_TARGET,
      process.env.ERPX_RELEASE_PROJECT_REF,
    );
    console.log('Release environment validation passed.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Release environment validation failed.');
    process.exitCode = 1;
  }
}
