// `${name}` in the code and `{name}` in the catalog are one value only when the
// library that reads the catalog takes single braces.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { check, type Finding } from '../src/check'
import { scan } from '../src/scan'
import { commitAll, emptyRepo, removeRepo } from '../evals/isolate'

let repo: string
beforeEach(() => void (repo = emptyRepo('braces')))
afterEach(() => removeRepo(repo))

const CODE = 'export const hello = (user: User) => `Welcome back ${user.name}, you have ${count} new messages`\n'
const CATALOG = '{\n  "hello": "Welcome back {name}, you have {count} new messages"\n}\n'

async function findings(files: Record<string, string>): Promise<Finding[]> {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, file)), { recursive: true })
    writeFileSync(join(repo, file), text)
  }
  commitAll(repo)
  const report = check({ repo, inventory: await scan({ repo, from: 'en', to: 'fr' }) })
  return report.gates.flatMap((g) => g.findings).filter((f) => f.kind === 'placeholder-syntax')
}

const needs = (...names: string[]): string => JSON.stringify({ dependencies: Object.fromEntries(names.map((n) => [n, '1.0.0'])) })

it('reports single braces that i18next shows as they are written', async () => {
  const found = await findings({ 'package.json': needs('i18next'), 'src/a.ts': CODE, 'locales/en.json': CATALOG })
  expect(found).toHaveLength(1)
  expect(found[0]).toMatchObject({ file: 'locales/en.json', line: 2, siteKey: 'locales/en.json#/hello' })
  expect(found[0]!.message).toMatch(/\{name\}.*i18next.*\{\{name\}\}.*src\/a\.ts:1/)
})

it.each([
  ['the library takes single braces', { 'package.json': needs('vue-i18n') }],
  ['another library of the repository does', { 'package.json': needs('i18next', 'react-intl') }],
  ['no library is known', { 'package.json': needs('left-pad') }],
  ['the braces were configured', {
    'package.json': needs('i18next'),
    'src/i18n.ts': "i18next.init({ interpolation: { escapeValue: false, prefix: '{', suffix: '}' } })\n",
  }],
  ['the catalog has the braces of the library', {
    'package.json': needs('i18next'), 'locales/en.json': CATALOG.replaceAll('{name}', '{{name}}').replaceAll('{count}', '{{count}}'),
  }],
  ['the words in braces are not the values of the code', {
    'package.json': needs('i18next'), 'locales/en.json': CATALOG.replace('{name}', '{file}'),
  }],
])('says nothing when %s', async (_, files) => {
  expect(await findings({ 'src/a.ts': CODE, 'locales/en.json': CATALOG, ...files } as Record<string, string>)).toEqual([])
})
