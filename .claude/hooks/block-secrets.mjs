// PreToolUse: refuse edits to the tester's secret files (AGENTS.md: never write a password into a file).
// .env.example is allowed. Exit 2 blocks the call and shows stderr to Claude.
const input = JSON.parse(await new Promise((r) => { let d = ''; process.stdin.on('data', (c) => (d += c)); process.stdin.on('end', () => r(d || '{}')) }))
const file = String(input.tool_input?.file_path ?? '')
if (/(^|\/)(\.env|ecocrew\.qa\.config\.json)$/.test(file)) {
  console.error(`Blocked: ${file} holds secrets or personal config. Ask the owner to edit it; edit .env.example or the example config instead.`)
  process.exit(2)
}
