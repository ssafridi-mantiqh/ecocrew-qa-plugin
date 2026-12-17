// Antigravity PreToolUse hook (hooks.json). Unlike Claude Code, Antigravity wants exit 0 and a JSON decision on stdout;
// any non-zero exit fails open. So this always exits 0 and, if it cannot read its input, says "allow".
// Contract: https://antigravity.google/docs/hooks (toolCall.name, toolCall.args.Path / .CommandLine).
import { fileURLToPath } from 'node:url'

const SECRET_PATH = /(^|[\\/])(\.env|ecocrew\.qa\.config\.json)$/ // .env.example is fine
const READS_SECRET = /\b(cat|less|more|head|tail|bat|type|grep|rg|cp|mv)\b[^|;&\n]*(^|[\s\\/])\.env(\s|$|["'])/
const HUMAN_ONLY = /(^|\s)(--allow-production-writes|--yes|--approve|--file)(\s|=|$)/

/** The decision for one proposed tool call. Pure, so it can be tested. */
export function decide(input) {
  const name = input?.toolCall?.name
  const args = input?.toolCall?.args ?? {}
  if (['read_file', 'write_file', 'edit_file'].includes(name) && SECRET_PATH.test(String(args.Path ?? ''))) {
    return { decision: 'deny', reason: `${args.Path} holds passwords or personal config. Ask the tester to edit it; never read or print it.` }
  }
  if (name === 'run_command') {
    const cmd = String(args.CommandLine ?? '')
    if (READS_SECRET.test(cmd)) return { decision: 'deny', reason: 'This would read or copy the .env file. Passwords must never be shown or moved by the agent.' }
    if (/(^|[\s/])ecocrew(-qa)?(\s|$)|ecocrew(-qa)?\.mjs/.test(cmd) && HUMAN_ONLY.test(cmd)) {
      return { decision: 'force_ask', reason: 'This flag approves a data change, a production write or a human gate. Only the tester may decide that.' }
    }
  }
  return { decision: 'allow' }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let raw = ''
  process.stdin.on('data', (c) => (raw += c))
  process.stdin.on('end', () => {
    let out
    try { out = decide(JSON.parse(raw || '{}')) } catch { out = { decision: 'allow' } }
    process.stdout.write(JSON.stringify(out))
  })
}
