#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { collectNetwork } from '../src/netrecorder.mjs'
import { loadConfig } from '../src/config.mjs'
import { realExec } from '../src/adb.mjs'
import { doctor } from '../src/doctor.mjs'
import { openRuntime } from '../src/runtime.mjs'
import { runPreflight } from '../src/preflight.mjs'
import { runInterview, saveConfig } from '../src/interview.mjs'
import { createInterface } from 'node:readline/promises'
import { join } from 'node:path'
import { createRunState, loadState } from '../src/state.mjs'
import { executeSteps, firstUnfinished } from '../src/orchestrator.mjs'
import { b2cSteps } from '../src/steps/b2c.mjs'
import { finishRun } from '../src/finish.mjs'
import { bundleFeedback } from '../src/feedback.mjs'
import { scrubDirectory } from '../src/redact-files.mjs'
import { selectForRunAll } from '../src/chains/runall.mjs'
import { applyOverrides, assertDataChangesAllowed } from '../src/safety.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { runChains } from '../src/chains/run.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { parseChainsArgs, selectChains, formatModuleMap, formatChainList } from '../src/chains/cli.mjs'
import { fileURLToPath } from 'node:url'
import { makeConfirm } from '../src/confirm.mjs'

const CONFIG_PATH = process.env.ECOCREW_QA_CONFIG || 'ecocrew.qa.config.json'

function loadEnvFile() {
  if (existsSync('.env')) process.loadEnvFile('.env')
}

async function main(argv) {
  const [cmd] = argv
  loadEnvFile()
  let config = loadConfig(existsSync(CONFIG_PATH) ? CONFIG_PATH : undefined)
  try { config = applyOverrides(config, argv) } catch (err) { console.error(err.message); return 2 }
  const allowProduction = argv.includes('--allow-production-writes')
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
  if (cmd === 'run') {
    if (argv[1] !== 'b2c') { console.error('Usage: ecocrew-qa run b2c [--yes] [--resume <runId>]'); return 2 }
    try { assertDataChangesAllowed(config, { changesData: true, allowProduction }) } catch (err) { console.error(err.message); return 2 }
    const yes = argv.includes('--yes')
    const resumeId = argv.includes('--resume') ? argv[argv.indexOf('--resume') + 1] : null
    const state = createRunState(config)
    let resumeFrom
    if (resumeId) {
      const previous = loadState(join('runs', resumeId, 'run_state.json'))
      state.values = { ...previous.values }
      resumeFrom = firstUnfinished(b2cSteps.map((s) => s.id), previous.steps)
      console.log(`Resuming ${resumeId} from step: ${resumeFrom ?? '(nothing left to run)'}`)
    }
    const runDir = join('runs', state.runId)
    const secrets = Object.entries(process.env).filter(([k]) => /^ECOCREW_.*(PASSWORD|OTP)$/.test(k)).map(([, v]) => v).filter(Boolean)
    const rt = await openRuntime({ config, env: process.env })
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const confirm = makeConfirm({ rl, yes })
    try {
      const ctx = { config, state, sessions: rt.sessions, maestro: rt.maestro, exec: rt.exec, env: process.env, secrets, runDir, confirm, log: console.log }
      if (resumeFrom === undefined && resumeId) return 0
      await executeSteps(b2cSteps, ctx, { resumeFrom })
      return finishRun({ state, runDir, config, rt, secrets })
    } finally {
      rl.close()
      await rt.close()
    }
  }
  if (cmd === 'chains') {
    let args
    let chains
    try {
      args = parseChainsArgs(argv)
      chains = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
      if (args.action === 'map') { console.log(formatModuleMap(chains)); return 0 }
      if (args.resume) throw new Error('--resume is not supported for chains yet: run the chain again')
      const picked = args.action === 'run-all' ? selectForRunAll(chains, args) : selectChains(chains, args)
      if (args.action === 'list') { console.log(formatChainList(picked)); return 0 }
      if (!picked.length) throw new Error('No chains match: nothing to run')
      chains = picked
    } catch (err) {
      console.error(err.message)
      return 2
    }
    try { assertDataChangesAllowed(config, { changesData: chains.some((c) => c.needs?.mutates), allowProduction }) } catch (err) { console.error(err.message); return 2 }
    const state = createRunState(config)
    const runDir = join('runs', state.runId)
    const secrets = Object.entries(process.env).filter(([k]) => /^ECOCREW_.*(PASSWORD|OTP)$/.test(k)).map(([, v]) => v).filter(Boolean)
    const needPhone = chains.some((c) => c.needs?.phone?.length)
    const rt = await openRuntime({ config, env: process.env, needPhone })
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    try {
      const ctx = { config, state, sessions: rt.sessions, maestro: rt.maestro, exec: rt.exec, env: process.env, secrets, runDir, confirm: makeConfirm({ rl, yes: args.yes }), log: console.log }
      state.chainsRun = chains.map((c) => c.id)
      if (args.action === 'run-all') console.log(`Running ${chains.length} chains: ${chains.map((c) => c.id).join(', ')}`)
      await runChains(ctx, chains, VOCABULARY)
      return finishRun({ state, runDir, config, rt, secrets })
    } finally {
      rl.close()
      await rt.close()
    }
  }
  if (cmd === 'scrub-runs') {
    const secrets = Object.entries(process.env).filter(([k]) => /^ECOCREW_.*(PASSWORD|OTP)$/.test(k)).map(([, v]) => v).filter(Boolean)
    if (!secrets.length) { console.error('No ECOCREW_*_PASSWORD or *_OTP values are set, so there is nothing to look for (load your .env first)'); return 2 }
    const r = scrubDirectory('runs', secrets)
    console.log(`Removed your passwords and codes from ${r.changed} file(s) under runs/. New runs are scrubbed automatically.`)
    return 0
  }
  if (cmd === 'feedback') {
    const runId = argv[1]
    if (!runId) { console.error('Usage: ecocrew-qa feedback <runId>  (put your agent_feedback.json in runs/<runId>/ first)'); return 2 }
    const runDir = join('runs', runId)
    if (!existsSync(runDir)) { console.error(`No run folder ${runDir}`); return 2 }
    const secrets = Object.entries(process.env).filter(([k]) => /^ECOCREW_.*(PASSWORD|OTP)$/.test(k)).map(([, v]) => v).filter(Boolean)
    const failed = loadState(join(runDir, 'run_state.json')).steps.some((s) => s.status === 'fail')
    try {
      const out = join('feedback-bundles', runId)
      const res = bundleFeedback({ runDir, outDir: out, secrets, failed })
      console.log(`Bundle written to ${out}: ${res.files.join(', ')}. Send that folder to the maintainers.`)
      return 0
    } catch (err) {
      console.error(err.message)
      return 1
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
      if (config.run.network?.enabled !== false) {
        const n = collectNetwork(rt.sessions, config.run.network)
        const calls = n.byEndpoint.reduce((sum, e) => sum + e.calls, 0)
        console.log(`network: ${calls} API calls, ${n.findings.filter((f) => f.severity === 'error').length} errors, ${n.findings.filter((f) => f.severity === 'warn').length} warnings`)
        for (const f of n.findings.filter((x) => x.severity !== 'info')) console.log(`  [${f.severity}] ${f.kind} ${f.endpoint}: ${f.detail}`)
        if (process.env.ECOCREW_NETWORK_DUMP) console.log(JSON.stringify(n.byEndpoint))
      }
      return r.blocking.length ? 1 : 0
    } finally {
      await rt.close()
    }
  }
  console.error('Usage: ecocrew-qa init [--yes] | doctor | preflight | run b2c [--yes] [--resume <runId>] | chains list|map|run ... | feedback <runId> | scrub-runs')
  return 2
}

process.exit(await main(process.argv.slice(2)))
