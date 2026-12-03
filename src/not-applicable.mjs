/** A step can say "this check does not apply here" (no order, no stock): the run skips the rest of the chain with the reason and does not fail. */
export class NotApplicable extends Error {
  constructor(reason) {
    super(reason)
    this.code = 'NOT_APPLICABLE'
  }
}

/** True when the warehouse page loaded (it shows the stock summary heading) but lists no stock rows. A blank page is not "empty". */
export function stockIsEmpty({ text, rows }) {
  return /Total stock summary/i.test(String(text)) && rows === 0
}
