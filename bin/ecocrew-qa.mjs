#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { loadConfig } from '../src/config.mjs'
import { realExec } from '../src/adb.mjs'
import { doctor } from '../src/doctor.mjs'
import { openRuntime } from '../src/runtime.mjs'
import { runPreflight } from '../src/preflight.mjs'
import { runInterview, saveConfig } from '../src/interview.mjs'
import { createInterface } from 'node:readline/promises'

const CONFIG_PATH = process.env.ECOCREW_QA_CONFIG || 'ecocrew.qa.config.json'

function loadEnvFile() {
  if (existsSync('.env')) process.loadEnvFile('.env')
}

async function main(argv) {
  const [cmd] = argv
  loadEnvFile()
  const config = loadConfig(existsSync(CONFIG_PATH) ? CONFIG_PATH : undefined)
  if (cmd === 'init') {
    const yes = argv.includes('--yes')
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const ask = (question, def) => rl.question(`${question}${def !== '' ? ` [${def}]` : ''}: `)
    try {
      const answered = await runInterview({ ask, existing: existsSync(CONFIG_PATH) ? config : null, yes })
      saveConfig(CONFIG_PATH, answered)
      console.log(`Saved ${CONFIG_PATH}. Passwords are never saved here: put them in your .env (see .env.example).`)
      return 0
    } finally {
      rl.close()
    }
  }
  if (cmd === 'doctor') {
    const checks = await doctor({ exec: realExec, config, env: process.env })
    for (const c of checks) {
      console.log(`${c.ok ? '✓' : '✗'} ${c.id}: ${c.message}${c.fix ? `\n    fix: ${c.fix}` : ''}`)
    }
    return checks.every((c) => c.ok) ? 0 : 1
  }
  if (cmd === 'preflight') {
    const rt = await openRuntime({ config, env: process.env })
    try {
      for (const s of Object.values(rt.sessions)) {
        await s.goto('/dashboard')
        await s.ensureCity(config.city.name)
      }
      const r = await runPreflight({ config, sessions: rt.sessions, maestro: rt.maestro })
      console.log(JSON.stringify(r.facts))
      for (const b of r.blocking) console.log(`✗ blocking: ${b}`)
      for (const w of r.warnings) console.log(`! warning: ${w}`)
      console.log(`userApp: ${r.userApp}`)
      return r.blocking.length ? 1 : 0
    } finally {
      await rt.close()
    }
  }
  console.error('Usage: ecocrew-qa init [--yes] | doctor | preflight')
  return 2
}

process.exit(await main(process.argv.slice(2)))
