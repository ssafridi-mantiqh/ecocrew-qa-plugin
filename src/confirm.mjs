/** The yes/no question before data changes. No answer (input closed) counts as "no": nothing changes without a yes. */
export function makeConfirm({ rl, yes }) {
  return async (message) => {
    if (yes) return true
    try {
      return /^y/i.test((await rl.question(`${message} (y/N) `)).trim())
    } catch (err) {
      if (err?.code === 'ERR_USE_AFTER_CLOSE' || err?.code === 'ABORT_ERR') return false
      throw err
    }
  }
}
