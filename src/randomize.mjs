/** Kg-priced materials in the Kadapa rate card (read from the admin Ratecard pages); names are plain text so Maestro can tap them. */
export const MATERIAL_POOL = ['Newspapers', 'Magazines', 'Cardboard', 'Soft plastic', 'Hard plastic', 'Steel']

/** The material and weight this run collects: fixed values as configured, or 'random' picks (weight is a whole 2–9 kg). */
export function resolveCollection(run, rng = Math.random) {
  const pool = run.materialPool?.length ? run.materialPool : MATERIAL_POOL
  const material = run.material === 'random' ? pool[Math.floor(rng() * pool.length)] : run.material
  const weightKg = run.weightKg === 'random' ? 2 + Math.floor(rng() * 8) : run.weightKg
  return { material, weightKg }
}
