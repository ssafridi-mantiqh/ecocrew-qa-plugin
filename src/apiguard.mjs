/** Decides which API base a run really talks to, and refuses data changes against a production API. */
import { assertApiBaseAllowed, compareApiBase } from './safety.mjs'

/**
 * After sign-in the admin has called its API, so the real base is known. Returns {apiBase, source, warning}.
 * Throws when a data-changing run would hit a production API, or when the base could not be found at all.
 */
export function resolveApiBase({ config, sessions, changesData, allowProduction = false }) {
  const configured = String(config.env.apiBase ?? '').replace(/\/+$/, '')
  const detected = Object.values(sessions).map((s) => s.detectedApiBase?.()).find(Boolean) ?? null
  const real = detected ?? configured
  if (!real) {
    if (changesData && !allowProduction) throw new Error('Could not detect which API this admin talks to, and this run changes data. Pass --api <apiBase> so the production check can run.')
    return { apiBase: '', source: 'unknown', warning: 'Could not detect the API base from the admin traffic (HYPOTHESIS: too few API calls were seen). Network findings may be incomplete.' }
  }
  assertApiBaseAllowed(real, { changesData, allowProduction })
  const warning = configured && detected ? compareApiBase(configured, detected) : null
  return { apiBase: real, source: configured && !detected ? 'configured' : configured && !warning ? 'configured' : detected ? 'detected' : 'configured', warning }
}
