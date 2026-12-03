/** Awkward-but-valid-to-type values for form fields. The tool never runs scripts: "html-like" is inert text such as <b>x</b>. */
export const FIELD_KINDS = ['text', 'phone', 'email', 'number', 'pincode']

export function boundaryValues(kind, { maxLength = 100 } = {}) {
  const v = (name, value, expect) => ({ name, value, expect })
  if (kind === 'text') {
    return [
      v('empty', '', 'required message if the field is required'),
      v('whitespace-only', '   ', 'treated as empty'),
      v('leading-trailing-spaces', '  QA name  ', 'accepted and trimmed, or a clear message'),
      v('max-length', 'a'.repeat(maxLength), 'accepted'),
      v('over-max-length', 'a'.repeat(maxLength + 1), 'refused with a message, not silently cut'),
      v('special-chars', "O'Neil & Sons, #1 (\"test\") / \\ % _", 'accepted as text and shown back unchanged'),
      v('html-like', '<b>bold</b> &amp; <i>x</i>', 'shown as plain text, never as formatting'),
      v('emoji', 'QA 🌿 test', 'accepted or refused with a message, never a server error')
    ]
  }
  if (kind === 'phone') return [v('empty', '', 'required'), v('too-short', '98765', 'refused'), v('too-long', '9876543210123', 'refused'), v('letters', 'abcdefghij', 'refused'), v('leading-plus', '+919876543210', 'accepted or refused clearly'), v('spaces', '98765 43210', 'accepted and normalised, or refused')]
  if (kind === 'email') return [v('empty', '', 'required'), v('no-at', 'qa.example.com', 'refused'), v('no-domain', 'qa@', 'refused'), v('spaces', 'qa @example.com', 'refused'), v('upper-case', 'QA@EXAMPLE.COM', 'accepted')]
  if (kind === 'number') return [v('empty', '', 'required'), v('negative', '-1', 'refused if a quantity or price'), v('zero', '0', 'accepted or refused by the business rule'), v('decimal', '1.5', 'accepted or refused clearly'), v('huge', '999999999999', 'refused or handled, never a server error'), v('letters', 'abc', 'refused')]
  if (kind === 'pincode') return [v('empty', '', 'required'), v('five-digits', '12345', 'refused'), v('seven-digits', '1234567', 'refused'), v('letters', 'abcdef', 'refused'), v('valid-shape', '560001', 'accepted')]
  throw new Error(`Unknown field kind "${kind}" (known: ${FIELD_KINDS.join(', ')})`)
}
