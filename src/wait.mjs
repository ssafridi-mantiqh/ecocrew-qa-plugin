const realSleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Calls `fn` until it returns something other than null, undefined or false.
 * Used instead of fixed waits: the admin lists can take several seconds to fill.
 * `now` and `sleep` can be injected so tests do not need real time.
 */
export async function pollUntil(fn, { timeoutMs, intervalMs, what, now = Date.now, sleep = realSleep }) {
  const started = now()
  for (;;) {
    const value = await fn()
    if (value !== null && value !== undefined && value !== false) return value
    if (now() - started >= timeoutMs) throw new Error(`Timed out after ${timeoutMs} ms waiting for ${what}`)
    await sleep(intervalMs)
  }
}

/** Runs `fn`; if it fails with an AUTH error, signs in again once and retries once. */
export async function withReauth(session, fn) {
  try {
    return await fn()
  } catch (err) {
    if (err?.code !== 'AUTH') throw err
    await session.ensureLoggedIn()
    return await fn()
  }
}
