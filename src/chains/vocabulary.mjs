/** The closed set of step verbs a chain file may use. Each verb is async (ctx, args, {session, app, persona}) => value. */
import { readRateCard } from '../admin/ratecard.mjs'
import { readItemPicker } from './picker.mjs'
import { orderValueFromRatecard, stockSum } from './orders.mjs'
import { findOrderIds, readOcc, readStock, discoverWarehouse } from '../admin/checks.mjs'
import { makeSlotLimitData, addSlotLimit, findSlotLimit, deleteSlotLimit, readCalendarDay, pickDay } from '../admin/slotlimits.mjs'
import { submitEmptyForm, submitEmptyDialog } from '../admin/forms.mjs'
import { parseSlotState, parseSlotPick, parseConfirmOutcome, judgeConfirm, flowSawPlaced, parseServiceableBanner } from './slotstate.mjs'
import { checkListBasics } from './listcheck.mjs'
import { rbacRouteSweep, filterPathsByRole } from './rbac.mjs'
import { readFileSync } from 'node:fs'
import { createGates } from '../human-gate.mjs'
import { checkFieldValidation } from '../admin/fieldcheck.mjs'
import { concurrentEditComment } from '../admin/concurrency.mjs'
import { checkNumericValidation } from '../admin/numericcheck.mjs'
import { checkDashboardExports } from '../admin/exportcheck.mjs'
import { checkRefreshSafe, checkNavigation, checkA11yBasics, checkApiFailureHandled, checkSessionExpiry, checkSearchProbes, checkListFilters } from '../admin/scenarios.mjs'
import { readNgoDirectory, readNgoPaymentList, judgeNgoContacts } from '../admin/ngos.mjs'
import { readCityList, judgeCityList } from '../admin/cities.mjs'
import { makeManagerData, firstWarehouseArea, findManager, warehouseManagers, judgeManagerRow, judgeWarehouseShowsManager, blockManager } from '../admin/manager.mjs'
import { fillManagerForm } from '../admin/bootstrap.mjs'
import { submitEmptyExecutiveForm, fillExecutiveForm, makeExecutiveData, writeTinyPng, findExecutive, blockExecutive, judgeExecutiveRow } from '../admin/executive.mjs'
import { captureScopedUrls, probeCrossCity } from './isolation.mjs'
import { checkUsers } from '../admin/users.mjs'
import { checkBusinesses } from '../admin/businesses.mjs'
import { checkSlots } from '../admin/slots.mjs'
import { checkFeeds } from '../admin/feeds.mjs'
import { checkB2cOrders } from '../admin/b2c-orders.mjs'
import { checkDrives, checkFestiveOffers, checkFaqs, checkRzpLedgers, checkListsAgainstApi } from '../admin/master-lists.mjs'
import { readDashboardTotals, checkDashboardSections, dashboardAccessOf } from '../admin/dashboard.mjs'
import { checkDashboardWidgets, checkDashboardFilters } from '../admin/dashboard-widgets.mjs'
import { readPaymentModes, readNgos, readPaymentModeRows, pickModeToToggle, setPaymentMode } from '../admin/payments.mjs'
import { parsePayoutOptions } from './payout.mjs'
import { readDonationNgos } from './donation.mjs'
import { NotApplicable, stockIsEmpty } from '../not-applicable.mjs'
import { runMaestroFlow } from '../maestro.mjs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { checkServedPincodes } from '../admin/serviceability.mjs'
import { parseWarehouseAppStock, compareAppStockToAdmin } from './warehouseapp.mjs'
import { checkB2bListsConsistent, checkB2bDetailMatchesList, checkB2bSearchByMobile } from '../admin/b2b.mjs'
import { checkEcoMasterLists, checkEcoMasterFilters, checkEcoMasterDetails } from '../admin/ecostore-master.mjs'
import { checkEcoStoreTabs, checkEcoStoreDetails, checkEcoCancelReasons, checkPickupCancelReasons } from '../admin/ecostore.mjs'
import { checkConfiguration } from '../admin/configuration.mjs'
import { cancelCustomerOrders } from '../admin/ordercancel.mjs'
import { checkCustomerIssuesHandoff } from '../admin/issues.mjs'
import { checkPickupExpenses, checkPickupExpenseDetails, checkAdminExpenses, checkNgoPayments, checkReferrals, checkWarehouseExpenses } from '../admin/settlements.mjs'
import { readRoleModules, readSidebar, probeUrl, expectedSidebar, setRoleModule, checkAdminUsers } from '../admin/roles.mjs'
import { makeCommentData, addComment, editComment, deleteComment, findComment, judgeRecord, makeRoleData, addRole, editRoleModules, readRoleChecked, roleListed, deleteRole, MASTER_RECORDS, masterRecordNames, judgeMasterList, listMasterNames, addMasterRecord, editMasterRecord, deleteMasterRecords } from '../admin/crud.mjs'
import { checkWarehouseStock, checkWarehouseInward, checkWarehouseOutward, checkWarehouseDismantled, checkFleet, checkOutwardClients } from '../admin/warehouse-ops.mjs'

/** Marks a verb that works on pages without a city selector (HQ pages), so the runner skips the city step before it. */
const hq = (fn) => Object.assign(fn, { hq: true })

export const VOCABULARY = {
  /** Visible rate-card items of visible categories; args.withCategories adds the visible category names. */
  'read-ratecard': async (ctx, args, { session }) => {
    const { items, categories } = await readRateCard(session, { city: ctx.config.city.name })
    return args.withCategories ? [...items, ...categories] : items
  },
  /** Every name in the Pickup App's item picker (the app must be on the Complete Pickup screen). */
  'read-item-picker': async (ctx) => {
    const device = ctx.maestro.device
    return readItemPicker({
      hierarchy: () => ctx.maestro.hierarchy(),
      swipe: () => ctx.exec('adb', ['-s', device, 'shell', 'input', 'swipe', '540', '1700', '540', '500', '400']),
      swipeBack: () => ctx.exec('adb', ['-s', device, 'shell', 'input', 'swipe', '540', '500', '540', '1700', '400'])
    })
  },
  /** The sidebar entries the sub-admin's role should produce (args.role, else the configured sub-admin role), read from Admin users > Roles. */
  'read-role': hq(async (ctx, args, { session }) => expectedSidebar(await readRoleModules(session, args.role ?? ctx.config.personas.subAdmin?.role))),
  /** Drives of every city: dates, group, not deleted; the table and one drive's page in the first city with drives. Read-only. */
  'check-drives': async (ctx, args, { session }) => checkDrives(session, { city: args.city }),
  /** FAQs and FAQ categories: text, categories, no repeats, the form's category list; both tables = API. Read-only. */
  'check-faqs': async (ctx, args, { session }) => checkFaqs(session),
  /** NGOs, NGO payments, Payment modes, Cities, Rate card categories, executives, warehouses, managers: each table's first page = the API answer it loaded. Read-only. */
  'check-lists-against-api': async (ctx, args, { session }) => checkListsAgainstApi(session, { city: ctx.config.city?.name ?? null }),
  /** Razorpay ledgers: every holder's balance = credits less debits and = the list; the list table and one ledger page = API. Read-only. */
  'check-rzp-ledgers': async (ctx, args, { session }) => checkRzpLedgers(session),
  /** Festive offers: status fits the dates; active offers have sane values and do not overlap at one priority; table = API. Read-only. */
  'check-festive-offers': async (ctx, args, { session }) => checkFestiveOffers(session),
  /** B2C pickup lists (every slot and order of the city) against /order, the first page against the table, one Ongoing order's OCC page. Read-only. */
  'check-b2c-orders': async (ctx, args, { session }) => checkB2cOrders(session, { city: args.city }),
  /** Feeds: cards = API totals, category counts add up, table = API, each category's posts API holds its count of posts. Read-only. */
  'check-feeds': async (ctx, args, { session }) => checkFeeds(session),
  /** Master time slots (/time-slot): valid times, display times, unique; the Slots page lists them; Manage By Date overrides name active slots. Read-only. */
  'check-slots': async (ctx, args, { session }) => checkSlots(session),
  /** Businesses Active/Pending/Rejected (all rows of the city, API and table) and the first active business's profile. Read-only. */
  'check-businesses': async (ctx, args, { session }) => checkBusinesses(session, { city: args.city }),
  /** Users list (cards, first page) and the first two users' details pages against the API the pages load. Read-only. */
  'check-users': async (ctx, args, { session }) => checkUsers(session, { details: args.details ?? 2 }),
  /** Admin users > Admins against Roles and against its own table: no admin holds a deleted role, emails present and unique, table = API page. Read-only. */
  'check-admin-users': async (ctx, args, { session }) => checkAdminUsers(session),
  /** The labels in the signed-in persona's sidebar, read on the dashboard. */
  'read-sidebar': async (ctx, args, { session }) => {
    if (args.fresh) {
      // start from a signed-out browser so a role change cannot be hidden by a cached session
      await session.context.clearCookies()
      try {
        await session.goto('/dashboard')
      } catch (err) {
        if (err.code !== 'AUTH') throw err
        await session.ensureLoggedIn()
      }
    }
    // always reload: an earlier step (or a cleanup) may have changed this persona's role since the page was drawn
    await session.goto('/dashboard')
    return readSidebar(session)
  },
  /** The paths (args.paths) that still load when typed directly as this persona: should be none for modules the role lacks. */
  'probe-urls': hq(async (ctx, args, { session }) => {
    const leaked = []
    for (const path of args.paths) if ((await probeUrl(session, path)) === 'loads') leaked.push(path)
    return leaked
  }),
  /** Active payment modes a customer can choose (Cash is executive-only). */
  'read-payment-modes': hq(async (ctx, args, { session }) => readPaymentModes(session)),
  /**
   * CHANGES DATA (live app behaviour): switches one active customer-facing payment mode OFF in Master directory. Never Cash, and only when another
   * customer-facing mode stays ON. Skipped (NotApplicable) otherwise. 'restore-payment-mode' switches it back and the chain runs it as cleanup.
   */
  'turn-off-payment-mode': hq(async (ctx, args, { session }) => {
    const name = pickModeToToggle(await readPaymentModeRows(session))
    if (!name) throw new NotApplicable('There is no active customer-facing payment mode to switch off while another stays on')
    ctx.transient = { ...(ctx.transient ?? {}), paymentMode: { name, restored: false } }
    await setPaymentMode(session, name, false)
    return [name]
  }),
  /** Switches the mode that 'turn-off-payment-mode' turned off back ON (checked in the list). Safe to run when nothing was switched or it was already restored. */
  'restore-payment-mode': hq(async (ctx, args, { session }) => {
    const m = ctx.transient?.paymentMode
    if (!m || m.restored) return ['nothing to restore']
    await setPaymentMode(session, m.name, true)
    m.restored = true
    return [`${m.name} restored`]
  }),
  /** Names of NGOs whose visibility is ON. */
  'read-ngos': hq(async (ctx, args, { session }) => readNgos(session)),
  /**
   * Runs the User App up to the payout screen (nothing is confirmed, no order is created), reads the options and keeps the
   * NGO shown for 'read-payout-ngo'. The customer must have no open order.
   */
  'read-payout-options': async (ctx) => {
    const r = await runMaestroFlow({
      maestroBin: ctx.maestro.bin, device: ctx.maestro.device, exec: ctx.exec,
      flow: join(fileURLToPath(new URL('../../flows/maestro/', import.meta.url)), 'user-payout-options.yaml'),
      env: { PHONE: ctx.config.customer.mobile, OTP: ctx.env.ECOCREW_CUSTOMER_OTP, SLOT: ctx.config.run.slot },
      debugDir: join(ctx.runDir, 'maestro', 'user-payout-options'),
      secrets: ctx.secrets
    })
    if (!r.passed) throw new Error(`Phone flow user-payout-options stopped at: ${r.failedStep ?? 'unknown step'} (is an earlier order still open?)`)
    const parsed = parsePayoutOptions(await ctx.maestro.hierarchy())
    ctx.state.values.payoutNgo = parsed.ngo
    return parsed.options
  },
  /** The NGO the donation option names (run after read-payout-options). */
  /** The NGOs the User App offers: the one shown inline (older app), else every NGO in the "Choose Donation" picker (opened and closed, nothing chosen). */
  'read-payout-ngo': async (ctx) => (ctx.state.values.payoutNgo ? [ctx.state.values.payoutNgo] : readDonationNgos({ exec: ctx.exec, serial: ctx.maestro.device })),
  /** Visible rate-card prices as {item: price}. */
  'read-ratecard-prices': async (ctx, args, { session }) => (await readRateCard(session, { city: ctx.config.city.name })).prices,
  /** The configured customer's latest order (ongoing for the slot, else completed) as the order page shows it. */
  'read-order': async (ctx, args, { session }) => {
    let ids
    try {
      ids = await findOrderIds(session, { mobile: ctx.config.customer.mobile, slot: ctx.config.run.slot })
    } catch (err) {
      if (/^No order found/.test(err.message)) throw new NotApplicable('the configured customer has no order on this environment (place one, or test where one exists)')
      throw err
    }
    return readOcc(session, ids)
  },
  /** Pure: what the rate card says vars[args.order] is worth, using the prices in vars[args.prices]. */
  'order-value-from-ratecard': async (ctx, args, { vars }) => orderValueFromRatecard(vars[args.order], vars[args.prices]),
  /** The order's pickup value as the order page shows it. */
  'order-pickup-value': async (ctx, args, { vars }) => vars[args.order]?.pickupValue,
  /** The city's warehouse stock summary ({total, categories}). */
  'read-stock': async (ctx, args, { session }) => {
    const wh = await discoverWarehouse(session)
    try {
      return await readStock(session, wh.id)
    } catch (err) {
      // a warehouse with no stock has nothing to add up: not applicable, unless the page itself did not load
      const page = await session.page.evaluate(() => ({ text: (document.querySelector('main') || document.body).innerText, rows: [...document.querySelectorAll('main tbody tr')].filter((r) => /\d/.test(r.innerText)).length })).catch(() => null)
      if (page && stockIsEmpty(page)) throw new NotApplicable('the warehouse has no stock to add up')
      throw err
    }
  },
  /** Warehouse App as the manager: Profile > Stock Summary, read from the screen as {total, categories}. Read-only. */
  'read-warehouse-app-stock': async (ctx) => {
    const r = await runMaestroFlow({
      maestroBin: ctx.maestro.bin, device: ctx.maestro.device, exec: ctx.exec,
      flow: join(fileURLToPath(new URL('../../flows/maestro/', import.meta.url)), 'warehouse-stock-summary.yaml'),
      env: { PHONE: ctx.config.manager.mobile, PASSWORD: ctx.env.ECOCREW_MANAGER_PASSWORD },
      debugDir: join(ctx.runDir, 'maestro', 'warehouse-stock-summary'),
      secrets: ctx.secrets
    })
    if (!r.passed) throw new Error(`Phone flow warehouse-stock-summary stopped at: ${r.failedStep ?? 'unknown step'}`)
    return parseWarehouseAppStock(await ctx.maestro.hierarchy())
  },
  /** Pure: problems when the Warehouse App stock (vars[args.app]) differs from the admin's (vars[args.admin]). */
  'compare-app-admin-stock': async (ctx, args, { vars }) => compareAppStockToAdmin(vars[args.app], vars[args.admin]),
  /** Pure: sum of the category values of vars[args.stock]. */
  'stock-sum': async (ctx, args, { vars }) => stockSum(vars[args.stock]),
  /** Pure: the total shown on the stock summary of vars[args.stock]. */
  'stock-total': async (ctx, args, { vars }) => vars[args.stock]?.total,
  /** CHANGES DATA: ticks or unticks args.module on the role (args.role, else the configured sub-admin role) and saves. */
  'set-role-module': hq(async (ctx, args, { session }) => setRoleModule(session, args.role ?? ctx.config.personas.subAdmin?.role, args.module, args.checked)),
  /** The B2C dashboard totals for args.city (a city name). */
  'read-dashboard-totals': async (ctx, args, { session }) => readDashboardTotals(session, { city: args.city }),
  /**
   * The dashboard as this persona shows exactly the sections its access allows: args.access ('all' | 'franchise'), or
   * args.fromRole reads it from the configured sub-admin's role (Dashboard > All / Franchise) as the super admin.
   * Returns the problems. NotApplicable when the role has no dashboard at all.
   */
  'check-dashboard-sections': async (ctx, args, { session }) => {
    let access = args.access
    if (args.fromRole) {
      const role = ctx.config.personas.subAdmin?.role
      if (!role) throw new NotApplicable('No sub-admin role is configured (personas.subAdmin.role)')
      access = dashboardAccessOf((await readRoleModules(ctx.sessions.superAdmin, role)).granted)
    }
    if (access === 'none') throw new NotApplicable('The role grants no dashboard, so there are no sections to compare')
    return checkDashboardSections(session, { access, city: args.city || undefined })
  },
  /**
   * Franchise isolation: the endpoints (args.endpoints, seen while args.pages load) where the sub-admin can read another city's
   * data (args.otherCity) by sending that city's warehouse ids. Read-only GETs. Should be none.
   */
  'franchise-cross-city-probe': async (ctx, args) => {
    const sub = ctx.sessions.subAdmin
    const sup = ctx.sessions.superAdmin
    if (!sub || !sup) throw new Error('This check needs both the sub-admin and the super admin personas')
    const api = ctx.config.env.apiBase
    const fetcher = (s) => ({
      fetchText: (url) => s.page.evaluate(async (u) => {
        try { const r = await fetch(u, { credentials: 'include' }); return { st: r.status, text: await r.text() } } catch { return { st: 0, text: '' } }
      }, url)
    })
    await sub.goto('/dashboard')
    const own = await captureScopedUrls(sub, args.pages, args.endpoints)
    await sup.goto('/dashboard')
    await sup.ensureCity(args.otherCity)
    const other = await captureScopedUrls(sup, args.pages, args.endpoints)
    return probeCrossCity({ sub: fetcher(sub), sup: fetcher(sup), own, other, endpoints: args.endpoints, api })
  },
  /** Opens each of args.paths, refreshes it, and returns the problems (blank page, signed out, page error). args.limit caps the pages. */
  'check-refresh-safe': async (ctx, args, { session }) => checkRefreshSafe(session, args.paths.slice(0, args.limit ?? 40)),
  /** Opens each of args.paths and checks its title and highlighted sidebar item, then Back/Forward across the first pairs. Read-only. */
  'check-navigation': async (ctx, args, { session }) => checkNavigation(session, args.paths.slice(0, args.limit ?? 30), JSON.parse(readFileSync(fileURLToPath(new URL('../../data/routes.json', import.meta.url)), 'utf8')).routes, { pairs: args.pairs ?? 4 }),
  /** Settlements: totals equal the listed rows, date filters narrow rows consistently, amounts are valid numbers. Read-only; returns the problems. */
  'check-pickup-expenses': hq(async (ctx, args, { session }) => checkPickupExpenses(session, { city: ctx.config.city?.name ?? null })),
  /** Pickup expenses: list rows = the page's API; a few expenses per status open details that match the row and their own API. Read-only. */
  'check-pickup-expense-details': hq(async (ctx, args, { session }) => checkPickupExpenseDetails(session, { city: ctx.config.city?.name ?? null })),
  'check-admin-expenses': hq(async (ctx, args, { session }) => checkAdminExpenses(session)),
  'check-ngo-payments': hq(async (ctx, args, { session }) => checkNgoPayments(session)),
  'check-referrals': hq(async (ctx, args, { session }) => checkReferrals(session)),
  'check-warehouse-expenses': hq(async (ctx, args, { session }) => checkWarehouseExpenses(session)),
  /** Checks each of args.paths for inputs with no label/placeholder/aria-label and that Tab moves through the controls. Read-only. */
  /** Eco store orders: every status tab holds only its status, matches the API's count and rows, shares no order with another tab. Read-only; NotApplicable when all tabs are empty. */
  'check-ecostore-tabs': async (ctx, args, { session }) => checkEcoStoreTabs(session),
  /** Eco store orders: the first orders of each tab open a details page that matches the list row (customer, mobile, product, status, progress bar). Read-only. */
  'check-ecostore-details': async (ctx, args, { session }) => checkEcoStoreDetails(session, { perTab: args?.perTab ?? 2 }),
  /** Cancel eco store reasons (Admin and User): not empty, no blank, deleted or duplicate reason, table matches the API. Read-only. */
  'check-ecostore-cancel-reasons': async (ctx, args, { session }) => checkEcoCancelReasons(session),
  /** Master directory > Cancel Pickup orders: Admin and User reasons present, unique, active, and the table = API. Read-only. */
  'check-pickup-cancel-reasons': async (ctx, args, { session }) => checkPickupCancelReasons(session),
  /** Master directory > Configuration for the city: charge slabs, app versions, percentages and numbers well formed; table = API page. Read-only. */
  'check-configuration': async (ctx, args, { session }) => checkConfiguration(session, { city: args.city }),
  /** Eco store master data (Categories, Brands, All products): KPI and counts add up, names present and unique, prices valid numbers, tables match the API. Read-only. */
  'check-ecostore-master': async (ctx, args, { session }) => checkEcoMasterLists(session),
  /** Eco store master data: search and Active/Inactive filters narrow the lists consistently, on the API and on screen. Read-only. */
  'check-ecostore-master-filters': async (ctx, args, { session }) => checkEcoMasterFilters(session),
  /** Eco store master data: a product's edit form (never saved) and a brand's View page show the same data as the list and the API. Read-only. */
  'check-ecostore-master-details': async (ctx, args, { session }) => checkEcoMasterDetails(session, { sample: args?.sample ?? 2 }),
  /** Follows the sidebar "Customer issues" link into the Customer Support app and returns the problems. Read-only; never logs the token. */
  'check-customer-issues-handoff': async (ctx, args, { session }) => checkCustomerIssuesHandoff(session),
  'check-served-pincodes': async (ctx, args, { session }) => checkServedPincodes(session, { pincode: ctx.config.customer?.pincode ?? null }),
  /** B2B pickups: Ongoing/Completed/Cancelled agree with each other and their badges, and each page shows its API rows. Uses the first city that has B2B orders. Read-only. */
  'check-b2b-lists-consistent': async (ctx, args, { session }) => checkB2bListsConsistent(session),
  /** B2B pickups: a row's View opens its details page with the same customer, date, slot and executive. Read-only. */
  'check-b2b-detail-matches-list': async (ctx, args, { session }) => checkB2bDetailMatchesList(session, { limit: args.limit }),
  /** B2B pickups: searching a customer's mobile returns exactly that customer's orders. Read-only. */
  'check-b2b-search-by-mobile': async (ctx, args, { session }) => checkB2bSearchByMobile(session),
  'check-a11y-basics': async (ctx, args, { session }) => checkA11yBasics(session, args.paths.slice(0, args.limit ?? 30)),
  /** Searches each list page with awkward terms (no match, case, spaces, long, special characters) and returns the problems. */
  'check-search-probes': async (ctx, args, { session }) => checkSearchProbes(session, args.paths.slice(0, args.limit ?? 25)),
  /** Makes every API call fail with HTTP 500 while opening each page (local to this browser only) and returns the problems. */
  'check-api-failure-handled': async (ctx, args, { session }) => checkApiFailureHandled(session, args.paths.slice(0, args.limit ?? 10), ctx.state.apiBase?.value || ctx.config.env.apiBase),
  /** Clears this browser's cookies and checks each page sends the person to sign-in; signs in again after. */
  'check-session-expiry': async (ctx, args, { session }) => checkSessionExpiry(session, args.paths.slice(0, args.limit ?? 3)),
  /** Applies the first option of each filter on each list page and returns the problems (page breaks, more rows than before, choice not shown). Read-only. */
  'check-list-filters': async (ctx, args, { session }) => {
    const problems = await checkListFilters(session, args.paths.slice(0, args.limit ?? 12), { maxFilters: args.maxFilters ?? 4 })
    const st = session.filterStats
    ctx.log?.(`Filter checks: ${st.filters} filters on ${st.pages} pages, ${st.applied} applied`)
    for (const t of st.trail) ctx.log?.(`  applied ${t}`)
    for (const k of st.skipped) ctx.log?.(`  skipped ${k}`)
    return problems
  },
  /** Every dashboard widget for args.city against the API answers the page loaded (cells, Total rows, pills, KPI cards, city scoping). Returns the problems; differences that may be intended go to the report notes. Read-only. */
  'check-dashboard-widgets': async (ctx, args, { session }) => {
    const r = await checkDashboardWidgets(session, { city: args.city })
    for (const w of r.widgets) ctx.log?.(`  ${w.title}: ${w.rows} ${w.what ?? 'row(s)'} from ${w.source ?? 'no matching API answer'}`)
    if (r.notes.length) (ctx.state.notes ??= []).push(...r.notes)
    return r.problems
  },
  /** Uses every dashboard widget's warehouse filter and month/year picker; problems when the request or the table does not follow. Read-only. */
  'check-dashboard-filters': async (ctx, args, { session }) => {
    const r = await checkDashboardFilters(session, { city: args.city })
    for (const u of r.used) ctx.log?.(`  ${u}`)
    if (r.notes.length) (ctx.state.notes ??= []).push(...r.notes)
    if (!r.used.length) throw new NotApplicable('no dashboard widget has a warehouse, month or year filter that can be tried for this city')
    return r.problems
  },
  /** Clicks every Export button on the dashboard, saves the files in the run folder, and returns the problems (no file, no table, a Total that does not add up, a total that differs from the screen). Read-only. */
  'check-dashboard-exports': async (ctx, args, { session }) => {
    const problems = await checkDashboardExports(session, { outDir: join(ctx.runDir, 'exports'), max: args.max ?? 20 })
    const st = session.exportStats
    ctx.log?.(`Export checks: ${st.exported.length} files downloaded, ${st.skipped.length} skipped`)
    for (const t of st.exported) ctx.log?.(`  exported ${t}`)
    for (const k of st.skipped) ctx.log?.(`  skipped ${k}`)
    if (st.silentNoData.length) (ctx.state.notes ??= []).push(`${st.silentNoData.length} dashboard Export button(s) stay enabled but do nothing and show no message when their widget has no data (${st.silentNoData.slice(0, 3).join('; ')}${st.silentNoData.length > 3 ? '; ...' : ''}). A person clicking them gets no feedback.`)
    return problems
  },
  /** Types awkward values (whitespace only; typed then cleared) into the required text fields of each form or dialog in args.targets and returns the problems. Never presses save. */
  'check-field-validation': async (ctx, args, { session }) => {
    const problems = await checkFieldValidation(session, args.targets, { maxFields: args.maxFields ?? 3 })
    const st = session.fieldStats
    ctx.log?.(`Field checks: ${st.checked.length} probes run, ${st.skipped.length} forms skipped`)
    for (const t of st.checked) ctx.log?.(`  ${t}`)
    for (const k of st.skipped) ctx.log?.(`  skipped ${k}`)
    return problems
  },
  /** Types invalid numbers (negative, letters, whitespace, blank, huge, out of range) into the numeric fields of each form in args.targets and returns the problems. Never presses save; any write the page attempts is aborted and reported. */
  'check-numeric-validation': async (ctx, args, { session }) => {
    const problems = await checkNumericValidation(session, args.targets, { knownExternal: ctx.config?.run?.network?.knownExternal })
    const st = session.numericStats
    ctx.log?.(`Numeric checks: ${st.checked.length} probes run, ${st.skipped.length} forms skipped`)
    for (const t of st.checked) ctx.log?.(`  ${t}`)
    for (const k of st.skipped) ctx.log?.(`  skipped ${k}`)
    if (!st.checked.length) throw new NotApplicable(`no numeric form could be exercised (${st.skipped.join('; ')})`)
    return problems
  },
  /** Pure: the list given in args.items (an expected value to compare against). */
  list: async (ctx, args) => args.items,
  /** Presses SAVE on the empty add-executive form and returns the validation messages. Creates nothing. */
  'submit-empty-executive-form': hq(async (ctx, args, { session }) => submitEmptyExecutiveForm(session)),
  /**
   * CHANGES DATA: creates a QA- executive for the configured city through the add form (the header city must already be it).
   * The password is kept in memory only and added to the secrets so it is scrubbed from every report.
   */
  'create-executive': async (ctx, args, { session, stepId }) => {
    // the form refuses to save without an ID proof file: a person decides what gets uploaded
    const idFile = await (ctx.gates ?? createGates({})).requireUpload({
      id: `${stepId}:upload`,
      reason: 'The add-executive form needs an ID proof file',
      placeholder: { description: 'a generated 1x1 PNG named id-proof.png (about 70 bytes; it is not a real ID document)', create: writeTinyPng }
    })
    const data = makeExecutiveData(ctx.state.runId, { city: ctx.config.city.name })
    ;(ctx.secrets ??= []).push(data.password)
    ctx.transient = { ...(ctx.transient ?? {}), executive: data }
    await fillExecutiveForm(session, data, { save: true, idFile })
    return [data.name]
  },
  /** Names of the created executive found in the list ([] when it is missing). */
  'find-created-executive': async (ctx, args, { session }) => {
    const hit = await findExecutive(session, ctx.transient.executive.mobile)
    return hit ? [hit.name] : []
  },
  /** Signs the created executive in to the Pickup App; returns ['signed in'] or throws with the step that stopped. */
  'pickup-login-as-created': async (ctx) => {
    const e = ctx.transient.executive
    const r = await runMaestroFlow({
      maestroBin: ctx.maestro.bin, device: ctx.maestro.device, exec: ctx.exec,
      flow: join(fileURLToPath(new URL('../../flows/maestro/', import.meta.url)), 'pickup-login-check.yaml'),
      env: { PHONE: e.mobile, PASSWORD: e.password },
      debugDir: join(ctx.runDir, 'maestro', 'pickup-login-check'),
      secrets: ctx.secrets
    })
    if (!r.passed) throw new Error(`The new executive could not sign in to the Pickup App (stopped at: ${r.failedStep ?? 'unknown step'})`)
    return ['signed in']
  },
  /** Problems between what was typed into the add form and what the list row shows (name, mobile, email, a status); empty when they agree. */
  'check-created-executive-row': async (ctx, args, { session }) => judgeExecutiveRow(ctx.transient.executive, await findExecutive(session, ctx.transient.executive.mobile)),
  /** What the list shows for the created executive's status and row buttons, as one text: it must change after Block. */
  'read-created-executive-state': async (ctx, args, { session }) => {
    const row = await findExecutive(session, ctx.transient.executive.mobile)
    return row ? [`${row.status} | ${row.actions}`] : []
  },
  /** Blocks the created executive (executives cannot be deleted). Safe to run twice (a step, then cleanup): it blocks once. Does nothing when none was created. */
  'block-created-executive': hq(async (ctx, args, { session }) => {
    const e = ctx.transient?.executive
    if (!e) return ['nothing to block']
    if (e.blocked) return ['already blocked']
    await blockExecutive(session, e.mobile)
    e.blocked = true
    return ['blocked']
  }),
  /** Every NGO name in Master directory > NGOs, visible or not. Read-only. */
  'read-ngo-names': hq(async (ctx, args, { session }) => (await readNgoDirectory(session)).map((n) => n.name)),
  /** NGO names listed in Settlements > NGO payments. Read-only. */
  'read-ngo-payment-names': hq(async (ctx, args, { session }) => (await readNgoPaymentList(session)).map((n) => n.name)),
  /** Mobile or email that differs between an NGO's Master directory row and its NGO payments row; empty when they agree. Read-only. */
  'check-ngo-contacts-agree': hq(async (ctx, args, { session }) => judgeNgoContacts(await readNgoDirectory(session), await readNgoPaymentList(session))),
  /** City names in Master directory > City, all pages. Read-only. */
  'read-city-list': hq(async (ctx, args, { session }) => (await readCityList(session)).map((r) => r.city)),
  /** City names the header selector offers, as the same kind of list. Read-only. */
  'read-city-selector': async (ctx, args, { session }) => {
    // the selector is not on the City page (a click on it timed out there, 2026-12-06), so read it where it exists
    await session.goto('/dashboard')
    await session.page.waitForTimeout(3000)
    return session.cityOptions()
  },
  /** Problems in the City list (blank city or state, a repeat, the configured city missing); empty when sound. Read-only. */
  'check-city-list': hq(async (ctx, args, { session }) => judgeCityList(await readCityList(session), ctx.config.city?.name)),
  /** CHANGES DATA: adds a QA- manager assigned to the first warehouse of the header city (needs an ID proof upload by a person). */
  'create-manager': async (ctx, args, { session, stepId }) => {
    const warehouse = await firstWarehouseArea(session)
    if (!warehouse) throw new NotApplicable('No warehouse is listed for this city, so a manager cannot be assigned')
    const png = await (ctx.gates ?? createGates({})).requireUpload({
      id: `${stepId}:upload`,
      reason: 'The add-manager form needs ID proof files',
      placeholder: { description: 'a generated 1x1 PNG named id-proof.png (about 70 bytes; it is not a real ID document)', create: writeTinyPng }
    })
    const data = makeManagerData(ctx.state.runId, { city: ctx.config.city.name })
    ;(ctx.secrets ??= []).push(data.password)
    ctx.transient = { ...(ctx.transient ?? {}), manager: { ...data, warehouse } }
    await fillManagerForm(session, data, { warehouse, png })
    return [data.managerName]
  },
  /** Names of the created manager found in the Manager tab ([] when missing). */
  'find-created-manager': async (ctx, args, { session }) => {
    const hit = await findManager(session, ctx.transient.manager.mobile)
    return hit ? [hit.name] : []
  },
  /** Problems between what was typed into the add-manager form and the Manager tab row; empty when they agree. */
  'check-created-manager-row': async (ctx, args, { session }) => {
    const m = ctx.transient.manager
    return judgeManagerRow(m, m.warehouse, await findManager(session, m.mobile))
  },
  /** Problems when the Warehouse tab's Manager cell for the assigned warehouse does not name the new manager; empty when it does. */
  'check-warehouse-lists-created-manager': async (ctx, args, { session }) => {
    const m = ctx.transient.manager
    return judgeWarehouseShowsManager(m.managerName, m.warehouse, await warehouseManagers(session, m.warehouse))
  },
  /** The Manager tab's status and row buttons for the created manager as one text: it must change after Block. */
  'read-created-manager-state': async (ctx, args, { session }) => {
    const row = await findManager(session, ctx.transient.manager.mobile)
    return row ? [`${row.status} | ${row.actions}`] : []
  },
  /** Blocks the created manager (managers cannot be deleted). Safe to run twice; does nothing when none was created. */
  'block-created-manager': hq(async (ctx, args, { session }) => {
    const m = ctx.transient?.manager
    if (!m) return ['nothing to block']
    if (m.blocked) return ['already blocked']
    await blockManager(session, m.mobile)
    m.blocked = true
    return ['blocked']
  }),
  /**
   * Every sidebar module the super admin sees is opened by URL as the sub-admin and compared with what the sub-admin's role allows.
   * Returns the mismatches (should be none). Routes come from data/routes.json.
   */
  'rbac-route-sweep': hq(async (ctx, args) => {
    const sup = ctx.sessions.superAdmin
    const sub = ctx.sessions.subAdmin
    if (!sup || !sub) throw new Error('This check needs both the super admin and the sub-admin personas')
    const routes = JSON.parse(readFileSync(fileURLToPath(new URL('../../data/routes.json', import.meta.url)), 'utf8')).routes
    return rbacRouteSweep({
      routes,
      readUniverse: async () => { await sup.goto('/dashboard'); return readSidebar(sup) },
      readAllowed: async () => expectedSidebar(await readRoleModules(sup, args.role ?? ctx.config.personas.subAdmin?.role)),
      probe: (path) => probeUrl(sub, path),
      log: (m) => ctx.log?.(m)
    })
  }),
  /** Basic list checks (table or empty state, page 2 differs, search finds an existing value) on each of args.paths. Returns the problems. */
  'check-list-pages': async (ctx, args, { session }) => {
    const problems = []
    const stats = { pages: 0, withRows: 0, paged: 0, searched: 0 }
    let paths = args.paths
    if (args.allowedOnly) {
      // the sandbox role changes under us: test only the pages the role allows right now
      const sup = ctx.sessions.superAdmin
      if (!sup) throw new Error('allowedOnly needs the super admin persona to read the role')
      const routes = JSON.parse(readFileSync(fileURLToPath(new URL('../../data/routes.json', import.meta.url)), 'utf8')).routes
      const allowed = expectedSidebar(await readRoleModules(sup, args.role ?? ctx.config.personas.subAdmin?.role))
      const { kept, skipped } = filterPathsByRole(paths, routes, allowed)
      ctx.log?.(`Role filter: testing ${kept.length} allowed pages, skipping ${skipped.length} the role does not allow`)
      paths = kept
    }
    for (const path of paths) problems.push(...(await checkListBasics(session, path, stats)))
    ctx.log?.(`List checks: ${stats.pages} pages, ${stats.withRows} with rows, ${stats.paged} had a second page, ${stats.searched} had a search box`)
    return problems
  },
  /** Presses the save button on the empty form at args.path (args.saveLabel, default SAVE) and returns the validation messages. Creates nothing; refuses forms without required fields. */
  'submit-empty-form': hq(async (ctx, args, { session }) => submitEmptyForm(session, { path: args.path, saveLabel: args.saveLabel })),
  /** CHANGES DATA: adds a QA- override ten days ahead (Evening, limit 5) for args.group and remembers it for cleanup. Returns its label. */
  'add-slot-limit': async (ctx, args, { session }) => {
    const data = makeSlotLimitData(ctx.state.runId, { group: args.group, daysAhead: args.daysAhead, limit: args.limit })
    ctx.transient = { ...(ctx.transient ?? {}), slotLimit: data }
    await addSlotLimit(session, data)
    return [data.label]
  },
  /** The label of the created override if it is listed ([] otherwise). */
  'find-slot-limit': async (ctx, args, { session }) => {
    const d = ctx.transient.slotLimit
    return (await findSlotLimit(session, d.label)) ? [d.label] : []
  },
  /** The group calendar cell for the created override's day ({day, first, second, limit}). */
  'read-calendar-for-slot-limit': async (ctx, args, { session }) => readCalendarDay(session, Number(ctx.transient.slotLimit.date.slice(8, 10))),
  /** The group calendar cell for the day ten days ahead, read before anything is created (the 'before' value). */
  'read-calendar-day-ahead': async (ctx, args, { session }) => {
    const d = makeSlotLimitData(ctx.state.runId, { group: args.group })
    return readCalendarDay(session, Number(d.date.slice(8, 10)))
  },
  /** CLEANUP: deletes the created override. Does nothing when none was created. */
  'delete-slot-limit': async (ctx, args, { session }) => {
    const d = ctx.transient?.slotLimit
    if (!d) return ['nothing to delete']
    await deleteSlotLimit(session, d.label)
    return ['deleted']
  },
  /** Cleanup for any chain that may have placed an order: cancels the QA customer's open orders (a customer cannot place a second one). */
  'cancel-customer-orders': async (ctx, args, { session }) => {
    const r = await cancelCustomerOrders(session, ctx.config.customer?.mobile)
    return r.cancelled ? [`cancelled ${r.cancelled} open order(s): ${r.ids.join(', ')}`] : ['no open order to cancel']
  },
  /**
   * The month API's entry for the override's day (what the group calendar is built from). Reads the request the Groups page sends,
   * resends it and returns that day's entry. args.when 'before' computes the day from the run id (nothing created yet).
   */
  'read-day-limits-api': async (ctx, args, { session }) => {
    const date = (ctx.transient?.slotLimit ?? makeSlotLimitData(ctx.state.runId, { group: args.group })).date
    const found = await captureScopedUrls(session, ['/master-directory/groups-pincodes'], ['/manage-limits-by-date/by-month'])
    const url = found.get('/manage-limits-by-date/by-month')
    if (!url) throw new Error('The Groups page did not request the month limits, so the day cannot be read')
    const body = await session.page.evaluate(async (u) => { try { return await (await fetch(u, { credentials: 'include' })).json() } catch { return null } }, url)
    return pickDay(body, date)
  },
  /** Opens the Add dialog on args.path (button args.openLabel) and presses its save button empty (args.saveLabel, default SAVE). Returns the validation messages. Creates nothing; refuses dialogs without required fields. */
  'submit-empty-dialog': async (ctx, args, { session }) => submitEmptyDialog(session, { path: args.path, openLabel: args.openLabel, saveLabel: args.saveLabel }),
  /**
   * The Evening slot's state on the User App schedule screen for the day args.daysAhead from now: runs the schedule flow (nothing is
   * confirmed, no order is created) and reads the slot button's state from the hierarchy. The customer must have no open order.
   */
  'read-slot-state': async (ctx, args) => {
    const day = makeSlotLimitData(ctx.state.runId, { group: 'x', daysAhead: args.daysAhead }).date.slice(8, 10)
    const r = await runMaestroFlow({
      maestroBin: ctx.maestro.bin, device: ctx.maestro.device, exec: ctx.exec,
      flow: join(fileURLToPath(new URL('../../flows/maestro/', import.meta.url)), 'user-schedule-screen.yaml'),
      env: { PHONE: ctx.config.customer.mobile, OTP: ctx.env.ECOCREW_CUSTOMER_OTP, DAY: day, PICK: String(!!args.pick), SLOT: args.slot ?? 'Evening Slot' },
      debugDir: join(ctx.runDir, 'maestro', `user-schedule-screen-${args.when ?? 'read'}`),
      secrets: ctx.secrets
    })
    if (!r.passed) throw new Error(`Phone flow user-schedule-screen stopped at: ${r.failedStep ?? 'unknown step'} (is an earlier order still open?)`)
    const root = await ctx.maestro.hierarchy()
    const state = parseSlotState(root, args.slot ?? 'Evening Slot')
    return args.pick ? { ...state, ...parseSlotPick(root) } : state
  },
  /**
   * Picks an address in the User App and reads whether the home screen then shows the "AREA NOT SERVICEABLE" banner. The place comes from the config
   * (serviceability.inside / serviceability.outside: {place, result}; inside may be {} to use the phone's current location), because it depends on where
   * this environment's groups are drawn. args.which is inside or outside. Returns the problems (empty when the app answered as the map says).
   * Nothing is confirmed, so no order is created.
   */
  'check-address-serviceable': async (ctx, args) => {
    const spot = ctx.config.serviceability?.[args.which]
    if (!spot) throw new NotApplicable(`serviceability.${args.which} is not set in your config: give an address that is ${args.which} the drawn group area ({"place": "text to search", "result": "title of the search result to tap"})`)
    const r = await runMaestroFlow({
      maestroBin: ctx.maestro.bin, device: ctx.maestro.device, exec: ctx.exec,
      flow: join(fileURLToPath(new URL('../../flows/maestro/', import.meta.url)), 'user-serviceability-check.yaml'),
      env: { PHONE: ctx.config.customer.mobile, OTP: ctx.env.ECOCREW_CUSTOMER_OTP, PLACE: spot.place ?? '', RESULT: spot.result ?? '' },
      debugDir: join(ctx.runDir, 'maestro', `user-serviceability-${args.which}`),
      secrets: ctx.secrets
    })
    if (!r.passed) throw new Error(`Phone flow user-serviceability-check stopped at: ${r.failedStep ?? 'unknown step'}`)
    const seen = parseServiceableBanner(await ctx.maestro.hierarchy())
    const label = spot.result || 'the current location'
    if (args.which === 'inside' && !seen.serviceable) return [`${label} is inside a drawn group but the User App says: ${seen.banner}`]
    if (args.which === 'outside' && seen.serviceable) return [`${label} is outside every drawn group but the User App shows no "area not serviceable" notice`]
    return []
  },
  /**
   * CREATES AN ORDER IF THE APP ACCEPTS IT. Tries to confirm a pickup for the day args.daysAhead and slot args.slot in the User App and
   * returns [] when the app refused it, or one problem line when it was placed (the order then has to be cancelled by hand).
   */
  'try-confirm-pickup': async (ctx, args) => {
    const day = makeSlotLimitData(ctx.state.runId, { group: 'x', daysAhead: args.daysAhead }).date.slice(8, 10)
    const r = await runMaestroFlow({
      maestroBin: ctx.maestro.bin, device: ctx.maestro.device, exec: ctx.exec,
      flow: join(fileURLToPath(new URL('../../flows/maestro/', import.meta.url)), 'user-try-confirm.yaml'),
      env: { PHONE: ctx.config.customer.mobile, OTP: ctx.env.ECOCREW_CUSTOMER_OTP, DAY: day, SLOT: args.slot ?? 'Evening Slot' },
      debugDir: join(ctx.runDir, 'maestro', 'user-try-confirm'),
      secrets: ctx.secrets
    })
    const seen = parseConfirmOutcome(await ctx.maestro.hierarchy())
    // the success screen is brief: trust the flow's own wait for it over a screen read afterwards
    const outcome = { ...seen, placed: seen.placed || flowSawPlaced(r.steps) }
    ctx.state.values.confirmAttempt = { placed: outcome.placed, notices: outcome.notices, flowPassed: r.passed, stoppedAt: r.failedStep ?? null }
    return judgeConfirm({ flowPassed: r.passed, failedStep: r.failedStep, outcome, label: `${args.slot ?? 'Evening Slot'} on day ${day}` })
  },
  /** CHANGES DATA: adds a QA-<run> executive comment (label, colour, message) and returns the problems found when it is read back from the list. */
  'add-exec-comment': async (ctx, args, { session }) => {
    const data = makeCommentData(ctx.state.runId)
    const listed = await addComment(session, data)
    return judgeRecord('Executive comment', { label: data.label, color: data.color, message: data.message }, listed)
  },
  /** CHANGES DATA: changes the message of the run's QA comment through its Edit dialog and returns the problems found in the list afterwards. */
  'edit-exec-comment': async (ctx, args, { session }) => {
    const data = makeCommentData(ctx.state.runId)
    const listed = await editComment(session, data.label, data.editedMessage)
    return judgeRecord('Executive comment', { label: data.label, color: data.color, message: data.editedMessage }, listed)
  },
  /** CHANGES DATA: superAdmin and subAdmin open the Edit dialog of the run's QA comment together, save one after the other, and the problems say whether the second save silently replaced the first or the page crashed. The observed behaviour goes into the run notes. */
  'concurrent-edit-exec-comment': async (ctx, args, { session }) => {
    const second = ctx.sessions?.subAdmin
    if (!second || second === session) throw new NotApplicable('a second admin session (subAdmin) is not open')
    const data = makeCommentData(ctx.state.runId)
    const r = await concurrentEditComment(session, second, { label: data.label, messageA: 'QA edit by first admin, safe to delete', messageB: 'QA edit by second admin, safe to delete' })
    ;(ctx.state.notes ??= []).push(`Two-admin edit of one comment: ${r.observed}`)
    ctx.log?.(`  ${r.observed}`)
    return r.problems
  },
  /** The run's QA comment label if it is listed after a fresh page load ([] otherwise). */
  'find-exec-comment': async (ctx, args, { session }) => {
    const data = makeCommentData(ctx.state.runId)
    return (await findComment(session, data.label)) ? [data.label] : []
  },
  /** CHANGES DATA: deletes the run's QA comment (bin icon, Yes) and returns one problem when it was not listed to begin with. Throws if it is still listed after. */
  'delete-exec-comment': async (ctx, args, { session }) => ((await deleteComment(session, makeCommentData(ctx.state.runId).label)) ? [] : ['the QA comment was not listed, so nothing was deleted']),
  /** CLEANUP: deletes the run's QA comment if it is still listed. Safe to run when it is already gone. */
  'remove-exec-comment': async (ctx, args, { session }) => ((await deleteComment(session, makeCommentData(ctx.state.runId).label)) ? ['deleted'] : ['nothing to delete']),
  /** CHANGES DATA: adds the run's QA-<run> record of args.kind (MASTER_RECORDS: pickup-cancel-reason, ecostore-cancel-reason, faq-category) and returns the problems found in the list afterwards. */
  'add-master-record': async (ctx, args, { session }) => {
    const { name } = masterRecordNames(ctx.state.runId, args.kind)
    return judgeMasterList(MASTER_RECORDS[args.kind].title, await addMasterRecord(session, args.kind, name), { present: [name] })
  },
  /** CHANGES DATA: renames the run's QA record of args.kind through its Edit dialog; the problems say whether the list shows the new name only. */
  'edit-master-record': async (ctx, args, { session }) => {
    const { name, edited } = masterRecordNames(ctx.state.runId, args.kind)
    return judgeMasterList(MASTER_RECORDS[args.kind].title, await editMasterRecord(session, args.kind, name, edited), { present: [edited], absent: [name] })
  },
  /** CHANGES DATA: deletes the run's QA record of args.kind (either name); one problem when neither was listed. Throws if it is still listed after. */
  'delete-master-record': async (ctx, args, { session }) => {
    const { name, edited } = masterRecordNames(ctx.state.runId, args.kind)
    return (await deleteMasterRecords(session, args.kind, [edited, name])).length ? [] : [`the QA ${MASTER_RECORDS[args.kind].title.toLowerCase()} was not listed, so nothing was deleted`]
  },
  /** The run's QA record names of args.kind still listed, after a fresh page load (empty when gone). Read-only. */
  'find-master-record': async (ctx, args, { session }) => {
    const { name, edited } = masterRecordNames(ctx.state.runId, args.kind)
    const listed = await listMasterNames(session, args.kind)
    return [name, edited].filter((n) => listed.includes(n))
  },
  /** CLEANUP: deletes the run's QA record of args.kind under either name if it is still listed. Safe to run when it is already gone. */
  'remove-master-record': async (ctx, args, { session }) => {
    const { name, edited } = masterRecordNames(ctx.state.runId, args.kind)
    return (await deleteMasterRecords(session, args.kind, [edited, name])).length ? ['deleted'] : ['nothing to delete']
  },
  /** CHANGES DATA: adds a QA-<run> role (admin type, one module ticked) in Admin users > Roles and returns the problems found when its modules are read back. No admin user is attached to it. */
  'add-qa-role': hq(async (ctx, args, { session }) => {
    const data = makeRoleData(ctx.state.runId)
    await addRole(session, data)
    return judgeRecord('Role', { name: data.name, modules: data.modules }, { modules: await readRoleChecked(session, data.name) })
  }),
  /** CHANGES DATA: ticks one more module on the run's QA role, saves, reloads and returns the problems found in the modules read back. */
  'edit-qa-role': hq(async (ctx, args, { session }) => {
    const data = makeRoleData(ctx.state.runId)
    await editRoleModules(session, data.name, data.addedModules)
    return judgeRecord('Role', { name: data.name, modules: data.addedModules }, { modules: await readRoleChecked(session, data.name) })
  }),
  /** The run's QA role name if it is listed after a fresh search ([] otherwise). */
  'find-qa-role': hq(async (ctx, args, { session }) => {
    const data = makeRoleData(ctx.state.runId)
    return (await roleListed(session, data.name, { waitMs: args.waitMs ?? 0 })) ? [data.name] : []
  }),
  /** CHANGES DATA: deletes the run's QA role (bin icon, confirm) and returns one problem when it was not listed. Throws if it is still listed after. */
  'delete-qa-role': hq(async (ctx, args, { session }) => ((await deleteRole(session, makeRoleData(ctx.state.runId).name)) ? [] : ['the QA role was not listed, so nothing was deleted'])),
  /** CLEANUP: deletes the run's QA role if it is still listed. Safe to run when it is already gone. */
  'remove-qa-role': hq(async (ctx, args, { session }) => ((await deleteRole(session, makeRoleData(ctx.state.runId).name)) ? ['deleted'] : ['nothing to delete'])),
  /** Stock Summary of the first warehouse with stock (QA city first): in-house = inward - outward, total = sum of categories, products add up per category. Read-only. */
  'check-warehouse-stock': async (ctx, args, { session }) => checkWarehouseStock(session, { city: ctx.config.city.name }),
  /** Warehouse Inward tab: row types and dates, the Type filter, and rows against their details pages. Read-only. */
  'check-warehouse-inward': async (ctx, args, { session }) => checkWarehouseInward(session, { city: ctx.config.city.name, sample: args.sample }),
  /** Warehouse Outward tab (Individual and Bulked): vendor search and rows against their details pages. Read-only. */
  'check-warehouse-outward': async (ctx, args, { session }) => checkWarehouseOutward(session, { city: ctx.config.city.name, sample: args.sample }),
  /** Warehouse Dismantled tab: rows well formed and the products popup of the first rows. Read-only. */
  'check-warehouse-dismantled': async (ctx, args, { session }) => checkWarehouseDismantled(session, { city: ctx.config.city.name, sample: args.sample }),
  /** Master directory > Fleet: overview counts against the Vehicle list, the Status filter and vehicle detail pages. Read-only. */
  'check-fleet': async (ctx, args, { session }) => checkFleet(session, { city: ctx.config.city.name, sample: args.sample }),
  /** Master directory > Outward client: list rows against their detail pages and balance sheets. Read-only. */
  'check-outward-clients': async (ctx, args, { session }) => checkOutwardClients(session, { city: ctx.config.city.name, sample: args.sample })
}
