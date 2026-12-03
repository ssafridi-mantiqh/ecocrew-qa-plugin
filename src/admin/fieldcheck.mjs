/**
 * Field validation check: on each form or dialog, type awkward values into the required text fields and read the messages.
 * Probes: whitespace only, and a value typed then cleared. The save button is never pressed, so nothing is created.
 */
export const FIELD_PROBES = [
  // run returns false when the field refused the typed text (numeric inputs), so the probe could not be exercised
  { name: 'whitespace-only', run: async (input) => { await input.fill('   '); return (await input.inputValue()) === '   ' } },
  { name: 'cleared-after-typing', run: async (input) => { await input.fill('x'); const took = (await input.inputValue()) === 'x'; await input.fill(''); return took } }
]

/** Problems for one probe. errors === null means the field could not be exercised (not a verdict either way). */
export function judgeFieldValidation({ where, field, probe, errors }) {
  if (errors === null) return []
  return errors.length ? [] : [`${where}: field "${field}": ${probe} is accepted with no message`]
}

const DIALOG = '[role="dialog"], .ant-modal-content, .ant-drawer-content'
const TEXT_INPUT = 'input[type=text], input:not([type]), textarea'

/** targets: [{path, openLabel?}]. Returns problems; s.fieldStats has the trail. */
export async function checkFieldValidation(s, targets, { maxFields = 3 } = {}) {
  const problems = []
  const stats = { checked: [], skipped: [] }
  for (const { path, openLabel } of targets) {
    const where = openLabel ? `${path} (${openLabel})` : path
    try {
      await s.goto(path)
      await s.page.waitForTimeout(4000)
      if (openLabel) {
        const add = s.page.locator(`main button:has-text("${openLabel}")`)
        if ((await add.count()) < 1) { stats.skipped.push(`${where}: no "${openLabel}" button`); continue }
        await add.first().click()
        await s.page.waitForTimeout(1800)
      }
      const root = openLabel ? s.page.locator(DIALOG).first() : s.page.locator('main')
      const items = root.locator('.ant-form-item').filter({ has: s.page.locator('.ant-form-item-required') })
      const count = await items.count()
      let used = 0
      for (let i = 0; i < count && used < maxFields; i++) {
        const item = items.nth(i)
        const input = item.locator(TEXT_INPUT).first()
        if ((await input.count()) === 0 || (await input.evaluate((e) => e.readOnly || e.disabled || e.classList.contains('ant-select-selection-search-input') || !!e.closest('.ant-select, .ant-picker')))) continue
        const field = ((await item.locator('.ant-form-item-label').first().innerText().catch(() => '')) || `field ${i + 1}`).replace(/\s+/g, ' ').trim().slice(0, 40)
        used++
        for (const probe of FIELD_PROBES) {
          const exercised = await probe.run(input)
          if (!exercised) { stats.skipped.push(`${where} / ${field} / ${probe.name}: field does not accept that text`); continue }
          await input.press('Tab')
          await s.page.waitForTimeout(700)
          const errors = await item.locator('.ant-form-item-explain-error').allInnerTexts()
          problems.push(...judgeFieldValidation({ where, field, probe: probe.name, errors }))
          stats.checked.push(`${where} / ${field} / ${probe.name}: ${errors.length ? `message "${errors[0].slice(0, 40)}"` : 'NO message'}`)
        }
      }
      if (!used) stats.skipped.push(`${where}: no required text fields found`)
    } catch (err) {
      stats.skipped.push(`${where}: ${String(err.message).slice(0, 70)}`)
    } finally {
      if (openLabel) { await s.page.keyboard.press('Escape').catch(() => {}); await s.page.waitForTimeout(600) }
    }
  }
  s.fieldStats = stats
  return problems
}
