/** Plain-language help for a person when the run stops at a step. Resuming re-runs the failed step from its start. */
const HELP = {
  doctor: ['Fix what the environment check reported (phone cable and USB debugging, the three apps installed, passwords in .env).'],
  preflight: [
    'Read the blocking message above. Usual causes: an earlier order for this customer is still open (finish or cancel it first), the city has no warehouse, or the executive mobile is wrong in your config.',
    'The admin browser may also have been signed out: close the Chrome window the run opened.'
  ],
  'place-order': [
    'Look at the phone. If the User App stopped on a screen (camera, address, slot, payout, charges sheet), go back to the app home screen.',
    'Check the admin Pickup orders list: if the order was actually placed, do not place another. Finish it by hand or cancel it, then continue.'
  ],
  'admin-sees-placed': ['The admin list can be slow (about 7 s). Open Pickup orders in the admin, set the city, and look for the customer mobile.', 'If the order is not there, the order was not placed: check the phone for an error.'],
  'rule-open-order': ['Open the User App on the Track Pickup screen of the open order and scroll down.', 'Report as a bug if "Raise Request" is shown while the order is open, or if "Cancel Pickup" is missing before an executive is assigned.'],
  'rule-assigned-order': ['Close and reopen the User App (it keeps the old screen), then open Track Pickup and scroll down.', 'Report as a bug if "Cancel Pickup" or "CHANGE SLOT" is still offered after the executive was assigned.'],
  assign: ['In the admin, open the order and assign the executive by hand if the dropdown did not respond.', 'Then continue: the run checks the status it finds.'],
  'pickup-trip': ['Open the Pickup App and check which screen it is on. The pickup code is on the admin order page.', 'If the app is logged out, sign in again with the executive mobile and password.'],
  'pickup-collect': ['The Pickup App must be on the "Complete Pickup" screen. If it moved on, go back to it from the order.', 'If the pickup is already closed, it cannot be redone; complete the rest by hand and start a new run.'],
  'pickup-handover': ['In the Pickup App, press the reached-at-warehouse button and read the unload OTP on screen.'],
  'warehouse-unload': ['Open the Warehouse App, dismiss any tour or battery dialog, and check the order is listed. The OTP is shown in the Pickup App.', 'A wrong OTP is rejected: read it again from the executive phone.'],
  'customer-closeout': ['Open the User App: skip any "Explore Ecocrew" tour, then use Track Pickup to give the tip answer and a rating. "Raise Request" only returns after that.'],
  report: ['Nothing to fix in the apps: check that the runs folder is writable, then continue.']
}

const GENERIC = ['Look at the screen of the app the step uses and at the admin Pickup orders list to see how far the order got.', 'Fix or complete that screen by hand, then continue.']

/** Help lines for a failed step, ending with the exact command that continues the run. */
export function humanHelp(stepId, runId) {
  if (stepId.includes(':')) {
    const chain = stepId.split(':')[0]
    return [
      'Read the failure above: it names the two things that were compared or the page that did not load.',
      'If the phone was needed, check the cable and that the app is on the screen the chain expects, then run it again. Anything marked "Left behind" in the report must be removed by hand.',
      `Run it again with: ecocrew-qa chains run --id ${chain} --yes`
    ]
  }
  const flow = /b2b|business/.test(stepId) ? 'b2b' : 'b2c'
  return [...(HELP[stepId] ?? GENERIC), `Continue with: ecocrew-qa run ${flow} --resume ${runId}`]
}
