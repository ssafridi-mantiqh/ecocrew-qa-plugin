import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.mjs'
import { createRunState, recordStep } from '../src/state.mjs'
import { renderHtmlReport, escapeHtml } from '../src/report-html.mjs'

const stateWith = (steps) => {
  const state = createRunState(loadConfig(undefined, {}))
  for (const s of steps) recordStep(state, { label: 'OBSERVED', evidence: [], durationMs: 1, detail: '', ...s })
  return state
}

test('escapeHtml escapes every markup character', () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
})

test('the HTML report is one accessible page: main, caption, column headers with scope, text badges, no scripts', () => {
  const html = renderHtmlReport(stateWith([{ id: 'a', title: 'Opens the list', status: 'pass' }, { id: 'b', title: 'Totals agree', status: 'fail', detail: 'off by 2' }]))
  assert.match(html, /^<!DOCTYPE html>/)
  assert.match(html, /<html lang="en">/)
  assert.match(html, /<main>[\s\S]*<\/main>/)
  assert.match(html, /<caption>2 steps, in the order they ran<\/caption>/)
  assert.match(html, /<th scope="col">Result<\/th>/)
  assert.match(html, /<span class="badge fail"><span aria-hidden="true">✗<\/span> fail<\/span>/, 'the badge carries the word, not only a colour')
  assert.match(html, /@container/)
  assert.match(html, /What to do next/)
  assert.doesNotMatch(html, /<script|<link|src="http/)
})

test('step details are scrubbed of secrets before they are escaped, and cannot inject markup', () => {
  const html = renderHtmlReport(stateWith([{ id: 'a', title: '<img src=x onerror=alert(1)>', status: 'fail', detail: 'typed hunter2-secret & more' }]), { secrets: ['hunter2-secret'] })
  assert.doesNotMatch(html, /hunter2-secret/)
  assert.match(html, /typed \[redacted\] &amp; more/)
  assert.doesNotMatch(html, /<img/)
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
})
