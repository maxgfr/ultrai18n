// Android strings used to be anchored by position. What a repository recorded
// under those anchors still counts, and `check` says it does.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, fingerprint, formatCheck, type Exceptions } from '../src/check'
import { loadBaseline } from '../src/init'
import { scan } from '../src/scan'
import { sync } from '../src/sync'
import { siteId } from '../src/identity'
import { rulingOf } from '../src/plan'
import type { Adjudication } from '../src/adjudicate'
import type { Inventory } from '../src/types'
import { commitAll, emptyRepo, removeRepo } from '../evals/isolate'

const FILE = 'app/src/main/res/values/strings.xml'
let repo: string
beforeEach(() => void (repo = emptyRepo('android')))
afterEach(() => removeRepo(repo))

const write = (file: string, body: string): void => {
  mkdirSync(join(repo, file, '..'), { recursive: true })
  writeFileSync(join(repo, file), `<resources>\n${body}\n</resources>\n`)
}

/** Every site as the old anchors named it. Read from the extractor that wrote them. */
const OLD: Record<string, string> = {
  'string[title]': 'string/text[1]',
  'string[body]': 'string/text[3]',
  'string[body]~2': 'b/text[4]',
  'string-array[days]/item[0]': 'item/text[5]',
}

async function inventory(): Promise<Inventory> {
  write(FILE, [
    '  <!-- Shown on the first screen -->',
    '  <string name="title">Delete the selected documents</string>',
    '  <!-- Shown below the title -->',
    '  <string name="body">This cannot be undone <b>after today</b></string>',
    '  <string-array name="days"><item>Every working day</item></string-array>',
  ].join('\n'))
  commitAll(repo)
  return scan({ repo, from: 'en', to: 'fr' })
}

it('keeps the number of a comment, and knows the former anchor of each string', async () => {
  const sites = (await inventory()).sites.filter((s) => s.file === FILE)
  expect(sites.map((s) => s.siteKey.split('#')[1])).toEqual([
    'comment[0]', 'string[title]', 'comment[2]', 'string[body]', 'string[body]~2', 'string-array[days]/item[0]',
  ])
  for (const s of sites) {
    const old = OLD[s.siteKey.split('#')[1]!]
    expect(s.formerKey, s.siteKey).toBe(old && `${FILE}#${old}`)
  }
})

it('still accepts what an old baseline froze, and asks to freeze it again', async () => {
  const inv = await inventory()
  const formerly = (key?: string): string | undefined => inv.sites.find((s) => s.siteKey === key)?.formerKey ?? key
  const accepted = check({ repo, inventory: inv }).gates.flatMap((g) =>
    g.findings.map((f) => fingerprint(g.id, { ...f, ...(f.siteKey ? { siteKey: formerly(f.siteKey)! } : {}) })))
  expect(accepted.some((f) => f.includes('string/text[1]'))).toBe(true)
  const report = check({ repo, inventory: inv, baseline: loadBaseline({ schemaVersion: 1, from: 'en', to: 'fr', accepted }) })
  expect(report.gates.flatMap((g) => g.findings)).toEqual([])
  expect(formatCheck(report)).toMatch(/baseline\.json.*Android.*init --baseline/)
})

it('still applies an old exception, and says which anchor to write instead', async () => {
  const inv = await inventory()
  const exceptions: Exceptions = {
    entries: [{ siteKey: `${FILE}#string/text[1]`, reason: 'proper-noun', justification: 'A product name.' }],
  }
  const report = check({ repo, inventory: inv, exceptions })
  expect(report.gates.flatMap((g) => g.findings).filter((f) => f.siteKey === `${FILE}#string[title]`)).toEqual([])
  expect(report.gates.find((g) => g.id === 'G5')!.findings).toEqual([])
  expect(formatCheck(report)).toContain(`${FILE}#string/text[1] is now ${FILE}#string[title]`)
})

it('finds a ruling by the former anchor, for the site as it is named now', async () => {
  const site = (await inventory()).sites.find((s) => s.siteKey.endsWith('string[title]'))!
  const old = { siteKey: site.formerKey!, siteId: siteId(site.formerKey!), verdict: 'exclude', contentHash: site.contentHash } as Adjudication
  expect(rulingOf(site, new Map([[old.siteKey, old]]))).toMatchObject({ siteId: site.id, verdict: 'exclude' })
  expect(rulingOf(site, new Map())).toBeUndefined()
})

it('remembers what was stale in a record written by position', async () => {
  const fr = 'app/src/main/res/values-fr/strings.xml'
  write(FILE, '  <string name="title">Delete the documents</string>')
  write(fr, '  <string name="title">Supprimer les documents</string>')
  commitAll(repo)
  const first = sync({ repo, inventory: await scan({ repo, from: 'en', to: 'fr' }) })
  const statePath = join(repo, 'state.json')
  // The same record, as the anchors of the time named it.
  writeFileSync(statePath, JSON.stringify(first.state).replaceAll('string[title]', 'string/text[0]'))
  write(FILE, '  <string name="title">Archive the documents</string>')
  commitAll(repo)
  const next = sync({ repo, inventory: await scan({ repo, from: 'en', to: 'fr' }), statePath })
  expect(next.findings).toMatchObject([{ class: 'stale', locale: 'fr' }])
})
