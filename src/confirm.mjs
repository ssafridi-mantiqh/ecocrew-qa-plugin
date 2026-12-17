/** Agents' shells may allocate a PTY, so isTTY alone cannot tell that nobody is there to answer: ECOCREW_NON_INTERACTIVE=1 says so. */
export const hasTerminal = ({ env = process.env, stdin = process.stdin } = {}) => Boolean(stdin.isTTY) && env.ECOCREW_NON_INTERACTIVE !== '1'

/** The yes/no question before data changes. No answer (input closed) counts as "no": nothing changes without a yes. */
export function makeConfirm({ rl, yes }) {
  return async (message) => {
    if (yes) return true
    if (process.env.ECOCREW_NON_INTERACTIVE === '1') return false // nobody to answer: never waits, never approves
    try {
      return /^y/i.test((await rl.question(`${message} (y/N) `)).trim())
    } catch (err) {
      if (err?.code === 'ERR_USE_AFTER_CLOSE' || err?.code === 'ABORT_ERR') return false
      throw err
    }
  }
}
