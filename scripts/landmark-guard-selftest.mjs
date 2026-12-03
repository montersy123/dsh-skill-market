/**
 * Verify the landmark-order guard against synthetic DOMs, without touching the client source.
 *
 * The guard was written for a real defect: a translation edit left `header.sm-topbar` unclosed, so
 * `div.sm-viewbar` became its child. The page misaligned while every existing assertion passed, because they
 * all ask whether an element is inside the right parent and none asks whether it is outside the wrong one.
 * The two bars have since been merged into one `header.sm-viewbar`, so the defect this exercises is the
 * surviving shape of the same mistake: a landmark that ends up inside the row above it.
 *
 * The first two attempts at this self-test mutated the real bundle to plant the defect, and both got the
 * parenthesis surgery wrong and rewrote the file. A check that breaks the thing it checks is not worth
 * having, so the guard is now exercised on constructed DOMs instead — the same code path, no source file
 * involved.
 *
 *   node scripts/landmark-guard-selftest.mjs
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// The jsdom copy lives with the archived dev tooling. Imported by path rather than by name because it is not a
// declared dependency of this package: it is a scratch install used to run the panel without a browser.
import { JSDOM } from './dev/reactsmoke/node_modules/jsdom/lib/api.js'

// `render-panel.mjs` is a script with top-level side effects — importing it would run the whole harness and
// print its report. Its guard function is therefore extracted from the source and evaluated in isolation, so
// the logic under test is byte-identical to the logic that ships, with no side effects.
const harnessPath = join(import.meta.dirname, 'render-panel.mjs')
const harnessSource = readFileSync(harnessPath, 'utf8')
const functionStart = harnessSource.indexOf('function landmarkOrderOf(root)')
if (functionStart < 0) {
  console.error('  FAIL: landmarkOrderOf was not found in the render harness')
  process.exit(1)
}
// Walk to the closing brace of the function by counting braces from its opening one.
const bodyStart = harnessSource.indexOf('{', functionStart)
let depth = 0
let functionEnd = bodyStart
for (let index = bodyStart; index < harnessSource.length; index += 1) {
  if (harnessSource[index] === '{') depth += 1
  else if (harnessSource[index] === '}') {
    depth -= 1
    if (depth === 0) { functionEnd = index + 1; break }
  }
}
const landmarkOrderOf = new Function(
  `${harnessSource.slice(functionStart, functionEnd)}; return landmarkOrderOf`,
)()

let failures = 0
const expect = (condition, label) => {
  console.log(`  ${condition ? 'ok  ' : 'FAIL'} ${label}`)
  if (!condition) failures += 1
}

/**
 * Build a panel-shaped DOM and return the landmark verdict for it.
 * @param {boolean} nestFixedInViewBar - Whether to reproduce the defect.
 * @param {boolean} dropStatusBar - Whether to omit a landmark entirely.
 * @returns {{ ok: boolean, entries: object[] }} Guard verdict.
 */
function verdictFor(nestFixedInViewBar, dropStatusBar = false) {
  const fixed = "<div class='sm-fixed'></div>"
  const statusbar = dropStatusBar ? '' : "<div class='sm-statusbar'></div>"
  const row = nestFixedInViewBar
    ? `<header class='sm-viewbar'><div class='sm-topbar-actions'></div>${fixed}</header>`
    : `<header class='sm-viewbar'><div class='sm-topbar-actions'></div></header>${fixed}`
  const dom = new JSDOM(`<!doctype html><html><body>
    <div data-skill-market-panel="skill-market">
      ${row}
      <main class='sm-content'></main>
      ${statusbar}
    </div>
  </body></html>`)
  return landmarkOrderOf(dom.window.document.querySelector('[data-skill-market-panel]'))
}

console.log('  the healthy structure:')
const healthy = verdictFor(false)
expect(healthy.ok === true, 'all four landmarks are direct children of the panel root')
expect(healthy.entries.every((entry) => entry.found), 'every landmark is found')
expect(healthy.entries.filter((entry) => entry.directChildOfRoot).length === 4, 'exactly four landmarks are direct children')

console.log('')
console.log('  the real defect — the fixed head nested inside header.sm-viewbar:')
const broken = verdictFor(true)
expect(broken.ok === false, 'the guard rejects the misaligned structure')
const fixedEntry = broken.entries.find((entry) => entry.className === 'sm-fixed')
expect(fixedEntry.found === true, 'the fixed head is still found — it is misplaced, not missing')
expect(fixedEntry.directChildOfRoot === false, 'the fixed head is reported as not a direct child')
expect(fixedEntry.parentChain.includes('sm-viewbar'), `the parent chain names the wrong parent (${fixedEntry.parentChain})`)

console.log('')
console.log('  a landmark that is absent entirely:')
const missing = verdictFor(false, true)
expect(missing.ok === false, 'the guard rejects a structure with a missing landmark')

console.log('')
console.log(failures === 0 ? 'LANDMARK GUARD SELFTEST OK' : `${String(failures)} PROBLEM(S)`)
process.exit(failures === 0 ? 0 : 1)
