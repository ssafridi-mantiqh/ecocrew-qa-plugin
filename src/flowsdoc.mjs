import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const dataPath = fileURLToPath(new URL('../data/flows.json', import.meta.url))
const docPath = fileURLToPath(new URL('../docs/FLOWS.md', import.meta.url))

export const loadFlows = () => JSON.parse(readFileSync(dataPath, 'utf8'))

export function renderFlows(data) {
  const out = [
    '# Ecocrew flows and the checks that cover them',
    '',
    'Generated from `data/flows.json` by `node src/flowsdoc.mjs`. Do not edit by hand: edit the JSON and regenerate (a test fails when they differ).',
    'Read `docs/SYSTEM.md` first for the four surfaces, roles and modules.',
    '',
  ]
  for (const flow of data.flows) {
    out.push(`## ${flow.title}`, '', `\`${flow.id}\`. ${flow.summary}`, '', `Run: \`ecocrew-qa ${flow.run}\``, '')
    flow.steps.forEach((step, i) => {
      out.push(`${i + 1}. **${step.title}** (${step.modules.join(', ')})`, `   - Rule: ${step.rule}`)
      if (step.chains.length) out.push(`   - Chains: ${step.chains.map((c) => `\`${c}\``).join(', ')}`)
      if (step.covered_by) out.push(`   - Covered by: \`ecocrew-qa ${step.covered_by}\``)
      if (!step.chains.length && !step.covered_by) out.push('   - Not covered yet.')
    })
    out.push('')
  }
  return out.join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(docPath, renderFlows(loadFlows()))
