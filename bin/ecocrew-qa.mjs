#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { loadConfig } from '../src/config.mjs'
import { realExec } from '../src/adb.mjs'
import { doctor } from '../src/doctor.mjs'

const CONFIG_PATH = process.env.ECOCREW_QA_CONFIG || 'ecocrew.qa.config.json'

function loadEnvFile() {
  if (existsSync('.env')) process.loadEnvFile('.env')
}

async function main(argv) {
  const [cmd] = argv
  loadEnvFile()
  const config = loadConfig(existsSync(CONFIG_PATH) ? CONFIG_PATH : undefined)
  if (cmd === 'doctor') {
    const checks = await doctor({ exec: realExec, config, env: process.env })
    for (const c of checks) {
      console.log(`${c.ok ? '✓' : '✗'} ${c.id}: ${c.message}${c.fix ? `\n    fix: ${c.fix}` : ''}`)
    }
    return checks.every((c) => c.ok) ? 0 : 1
  }
  console.error('Usage: ecocrew-qa doctor')
  return 2
}

process.exit(await main(process.argv.slice(2)))
