/**
 * Numeric-field validation: on forms with numeric inputs (city latitude/longitude/radius, slot limit, expense amounts, rate card prices, an Eco store
 * product's prices, configuration points) type values a number field must refuse (negative, letters, whitespace only, blank, huge, out of range) and
 * read the message the form shows. Save is never pressed, and every API call that is not a read is aborted by the browser and reported, so a form
 * that does save cannot create or change a record. OBSERVED 2026-12-04: these inputs are plain text boxes that take any characters, so the rule
 * has to be in the form's validation, which is what this reads.
 */

const HUGE = '99999999999999999999'

/** The values a field of this kind must refuse, as [{name, value}]. Blank is "typed then cleared". Coordinates may be negative; counts and amounts may not. */
export function numericProbes(kind) {
  const common = [
    { name: 'letters', value: 'abc' },
    { name: 'whitespace', value: '   ' },
    { name: 'blank', value: '' }
  ]
  if (kind === 'lat') return [...common, { name: 'out-of-range', value: '91' }, { name: 'out-of-range', value: '-91' }]
  if (kind === 'lng') return [...common, { name: 'out-of-range', value: '181' }, { name: 'out-of-range', value: '-181' }]
  if (kind === 'percent') return [{ name: 'negative', value: '-5' }, ...common, { name: 'out-of-range', value: '101' }]
  if (kind === 'amount' || kind === 'count') return [{ name: 'negative', value: '-5' }, ...common, { name: 'huge', value: HUGE }]
  throw new Error(`Unknown numeric field kind "${kind}" (use amount, count, percent, lat, lng)`)
}

/** Problems for one probe. errors === null means the form could not be exercised (not a verdict). */
export function judgeNumericProbe({ where, field, probe, value, errors }) {
  if (errors === null) return []
  return errors.length ? [] : [`${where}: field "${field}": ${probe} (${JSON.stringify(value)}) is accepted with no message`]
}

/** Problems for writes the page tried to send while the check ran (they were aborted). */
export function judgeBlockedWrites(attempts) {
  return attempts.map((a) => `The form tried to save while only numbers were typed (blocked): ${a}`)
}

/** Analytics traffic, not a form save: sendBeacon calls (type "ping"), Cloudflare's own /cdn-cgi/ paths (RUM is posted to the admin's host) and the config's knownExternal hosts. */
export function isBeacon({ url, resourceType, knownExternal = [] }) {
  const { host, pathname } = new URL(url)
  return resourceType === 'ping' || pathname.startsWith('/cdn-cgi/') || knownExternal.includes(host)
}

const FORM_CAP_MS = 40000 // one form may take at most this long; a stuck form is skipped with the reason, not waited on forever

/** Runs fn but gives up after ms (the work may linger; the caller moves on). */
function withCap(ms, fn, what) {
  let timer
  const cap = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms / 1000} s`)), ms) })
  return Promise.race([fn(), cap]).finally(() => clearTimeout(timer))
}

const DIALOG = '[role="dialog"], .ant-modal-content, .ant-drawer-content'

async function openForm(s, t) {
  if (t.open === 'ratecard-material') {
    await s.goto('/master-directory/rate-card/list-rate-card')
    await s.page.waitForTimeout(4000)
    const href = await s.page.locator('a[href*="list-rate-card-materials"]').first().getAttribute('href').catch(() => null)
    if (!href) throw new Error('no rate card category with a materials page')
    await s.goto(href)
    await s.page.waitForTimeout(3500)
    await s.page.locator('main button:has-text("Add")').first().click()
  } else if (t.open === 'ecostore-product') {
    await s.goto('/master-directory/eco-store/list-eco-stores')
    await s.page.waitForTimeout(3000)
    await s.page.getByRole('tab', { name: 'All products' }).click()
    await s.page.waitForSelector('main .ant-tabs-tabpane-active tbody tr.ant-table-row', { timeout: 30000 })
    // the first action button of a row is Edit (the second is delete and is never pressed)
    await s.page.locator('main .ant-tabs-tabpane-active tbody tr.ant-table-row').first().locator('td:last-child button').first().click()
  } else {
    await s.goto(t.path)
    await s.page.waitForTimeout(4000)
    const add = s.page.locator(`main button:has-text("${t.openLabel}")`)
    if ((await add.count()) < 1) throw new Error(`no "${t.openLabel}" button`)
    await add.first().click()
  }
  await s.page.waitForSelector(DIALOG, { timeout: 15000 })
  await s.page.waitForTimeout(1500)
}

/**
 * targets: [{path, openLabel} | {open}, fields: [{id, label, kind, probes?}]]. `probes` limits a field to the named probes (letters, whitespace, blank, ...).
 * Returns problems; s.numericStats has the trail.
 */
export async function checkNumericValidation(s, targets, { knownExternal = [] } = {}) {
  const problems = []
  const stats = { checked: [], skipped: [] }
  const attempts = []
  const guard = async (route) => {
    const req = route.request()
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method()) || /\/(session|auth)\b/.test(req.url())) return route.continue()
    if (!isBeacon({ url: req.url(), resourceType: req.resourceType(), knownExternal })) attempts.push(`${req.method()} ${new URL(req.url()).pathname}`)
    return route.abort()
  }
  await s.context.route('**/*', guard)
  s.page.setDefaultTimeout(15000) // a control that never appears fails in 15 s instead of 30
  try {
    for (const t of targets) {
      const where = t.open ?? `${t.path} (${t.openLabel})`
      try {
        await withCap(FORM_CAP_MS, async () => {
        await openForm(s, t)
        for (const f of t.fields) {
          const input = s.page.locator(DIALOG).first().locator(`#${f.id}`)
          if ((await input.count()) < 1) { stats.skipped.push(`${where} / ${f.label}: field #${f.id} not found`); continue }
          for (const probe of numericProbes(f.kind).filter((p) => !f.probes || f.probes.includes(p.name))) {
            await input.fill('1')
            await input.fill(probe.value)
            await input.press('Tab')
            // validation runs asynchronously: poll up to 2.5 s for a message (the field was reset to a valid "1" first, so a message is this probe's own)
            let errors = []
            for (let waited = 0; waited < 2500 && !errors.length; waited += 250) {
              await s.page.waitForTimeout(250)
              errors = await input.evaluate((e) => [...e.closest('.ant-form-item').querySelectorAll('.ant-form-item-explain-error')].map((x) => x.innerText.trim()))
            }
            problems.push(...judgeNumericProbe({ where, field: f.label, probe: probe.name, value: probe.value, errors }))
            stats.checked.push(`${where} / ${f.label} / ${probe.name} ${JSON.stringify(probe.value)}: ${errors.length ? `message "${errors[0].slice(0, 40)}"` : 'NO message'}`)
          }
        }
        }, where)
      } catch (err) {
        stats.skipped.push(`${where}: ${String(err.message).slice(0, 80)}`)
      } finally {
        await s.page.keyboard.press('Escape').catch(() => {})
        await s.page.waitForTimeout(600)
      }
    }
  } finally {
    s.page.setDefaultTimeout(30000)
    await s.context.unroute('**/*', guard)
  }
  problems.push(...judgeBlockedWrites(attempts))
  s.numericStats = stats
  return [...new Set(problems)]
}
