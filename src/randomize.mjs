/**
 * Materials the executive can pick in the Pickup App's "Complete Pickup" list (seen on the phone, all in the Plastic
 * group). The admin rate card also has Newspapers, Magazines and Cardboard, but the Pickup App search says
 * "not found" for them (OBSERVED 2026-12-01), so they are not in the pool. Plain-text names so Maestro can tap them.
 */
export const MATERIAL_POOL = ['Hard plastic', 'Plastic toys', 'Black Plastic', 'Mix plastic', 'Milk covers', 'Soft plastic']

/** The material and weight this run collects: fixed values as configured, or 'random' picks (weight is a whole 2–9 kg). */
export function resolveCollection(run, rng = Math.random) {
  const pool = run.materialPool?.length ? run.materialPool : MATERIAL_POOL
  const material = run.material === 'random' ? pool[Math.floor(rng() * pool.length)] : run.material
  const weightKg = run.weightKg === 'random' ? 2 + Math.floor(rng() * 8) : run.weightKg
  return { material, weightKg }
}
