/**
 * Human gates: places where the tool must stop and let a person decide. A gate never opens by itself:
 * not on --yes, not unattended. The run ends as NEEDS HUMAN with the exact command to continue.
 */
export const GATE_KINDS = ['upload', 'create-data', 'destructive', 'credential', 'input', 'external-write', 'production']

export class NeedsHuman extends Error {
  constructor(gate) {
    super(`A person must decide: ${gate.reason} (${gate.willDo})`)
    this.name = 'NeedsHuman'
    this.code = 'NEEDS_HUMAN'
    this.gate = gate
  }
}

/** approvals: gate ids a person approved; files: {gateId: real file path a person chose}. */
export function createGates({ approvals = [], files = {} } = {}) {
  const approved = new Set(approvals)
  const open = (gate) => { throw new NeedsHuman(gate) }
  return {
    /** Resolves true when approved; otherwise rejects with NeedsHuman. An unknown kind is a programming error and throws at once. */
    require({ id, kind, reason, willDo }) {
      if (!GATE_KINDS.includes(kind)) throw new Error(`unknown gate kind "${kind}" (known: ${GATE_KINDS.join(', ')})`)
      if (approved.has(id)) return Promise.resolve(true)
      return Promise.reject(new NeedsHuman({ id, kind, reason, willDo, resume: `add --approve ${id} and run the same command again` }))
    },
    /** The path of the file to upload: the human's own (--file id=path), or the tool's placeholder once approved. Never uploads unasked. */
    async requireUpload({ id, reason, placeholder }) {
      if (files[id]) return files[id]
      if (approved.has(id)) return placeholder.create()
      return open({
        id, kind: 'upload', reason,
        willDo: `upload ${placeholder.description}`,
        resume: `to use that placeholder add --approve ${id}; to use your own file add --file ${id}=<path>; then run the same command again`
      })
    }
  }
}

/** --approve <gateId> (repeatable) and --file <gateId>=<path>. --yes is deliberately ignored here. */
export function parseGateArgs(argv) {
  const approvals = []
  const files = {}
  argv.forEach((a, i) => {
    if (a === '--approve') approvals.push(argv[i + 1])
    if (a === '--file') {
      const v = argv[i + 1] ?? ''
      const eq = v.indexOf('=')
      if (eq < 1) throw new Error('--file needs id=path (<gateId>=<path>)')
      files[v.slice(0, eq)] = v.slice(eq + 1)
    }
  })
  return { approvals, files }
}

/** Plain-language lines for a person (report and console). */
export function gateHelp(gate) {
  return [`A person has to decide (${gate.kind}): ${gate.reason}.`, `If approved the tool will: ${gate.willDo}.`, `To continue: ${gate.resume}.`]
}
