// `sync` compares catalogs, and its verdict is read as "nothing is missing".
import { describe, it, expect } from 'vitest'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { scan } from '../src/scan'
import { formatSync, sync, type SyncReport } from '../src/sync'
import { commitAll, emptyRepo, removeRepo } from '../evals/isolate'

type Files = Record<string, unknown>

async function run(files: Files, to = 'fr', over: { statePath?: string; sourceLocale?: string; catalog?: string } = {}): Promise<SyncReport> {
  const repo = emptyRepo('sync')
  try {
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, rel)), { recursive: true })
      writeFileSync(join(repo, rel), typeof body === 'string' ? body : JSON.stringify(body, null, 2) + '\n')
    }
    commitAll(repo)
    return sync({ repo, inventory: await scan({ repo, from: 'en', to }), ...over })
  } finally {
    removeRepo(repo)
  }
}
const seen = (r: SyncReport): string[] => r.findings.map((f) => `${f.class} ${f.locale} ${f.key}`)

describe('missing translations', () => {
  it('are found per file when two files share a key', async () => {
    const r = await run({
      'locales/en/common.json': { title: 'Your saved documents' },
      'locales/en/errors.json': { title: 'Something went wrong' },
      'locales/fr/common.json': { title: 'Vos documents enregistrés' },
      'locales/fr/errors.json': {},
    })
    expect(seen(r)).toEqual(['missing fr locales/*/errors.json#/title'])
    expect(r.complete).toBe(false)
    expect(formatSync(r)).toContain('INCOMPLETE')
    expect(formatSync(r)).toContain('Something went wrong')
  })

  it('include an empty value', async () => {
    const r = await run({ 'locales/en.json': { a: 'Delete the file' }, 'locales/fr.json': { a: '' } })
    expect(seen(r)).toEqual(['missing fr /a'])
  })

  it('include an empty plural form', async () => {
    const r = await run({
      'locales/en.json': { n_one: '{{count}} file', n_other: '{{count}} files' },
      'locales/de.json': { n_one: '', n_other: '{{count}} Dateien' },
    }, 'de')
    expect(seen(r)).toEqual(['missing de /n'])
    expect(r.complete).toBe(false)
  })

  it('include source text left in the target, whatever the detector makes of it', async () => {
    const en = { a: 'Save as', b: 'Settings', c: 'GitHub', d: 'Notifications' }
    const ar = await run({ 'locales/en.json': en, 'locales/ar.json': en }, 'ar')
    expect(seen(ar)).toEqual(expect.arrayContaining(['untranslated ar /a', 'untranslated ar /b']))
    expect(seen(ar)).not.toContain('untranslated ar /c')
    const fr = await run({ 'locales/en.json': en, 'locales/fr.json': en })
    expect(seen(fr)).toContain('untranslated fr /a')
    expect(seen(fr)).not.toContain('untranslated fr /d')
  })

  it('do not come from comparing two regions of one language', async () => {
    const en = { a: 'Delete the selected documents' }
    const r = await run({ 'locales/en-US.json': en, 'locales/en-GB.json': en }, 'en-GB', { sourceLocale: 'en-US' })
    expect(r.complete).toBe(true)
  })
})

describe('locales', () => {
  it('keeps two regions of one language apart', async () => {
    const r = await run({
      'locales/en.json': { a: 'Delete the file' },
      'locales/pt-BR.json': { a: 'Excluir o arquivo' },
      'locales/pt-PT.json': {},
    }, 'pt-BR')
    expect(r.locales).toEqual(['pt-BR', 'pt-PT'])
    expect(seen(r)).toEqual(['missing pt-PT /a'])
  })

  it('fails when the source locale has no catalog, instead of finding nothing wrong', async () => {
    const r = await run({ 'locales/fr.json': { a: 'Supprimer' } }, 'fr', { sourceLocale: 'de' })
    expect(r.ok).toBe(false)
    expect(formatSync(r)).toMatch(/fail — no catalog found for the source locale de; found fr/)
  })

  it('measures against the language the scan translates from', async () => {
    const r = await run({ 'locales/en.json': { a: 'Delete the file' }, 'locales/fr.json': {} })
    expect(r.sourceLocale).toBe('en')
  })

  it('reads the default Android strings as the source', async () => {
    const xml = (body: string) => `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${body}\n</resources>\n`
    const r = await run({
      'app/src/main/res/values/strings.xml': xml('  <string name="a">Delete the file</string>\n  <string name="b">Open the file</string>'),
      'app/src/main/res/values-fr/strings.xml': xml('  <string name="a">Supprimer le fichier</string>'),
    })
    expect(r.findings.filter((f) => f.class === 'missing').map((f) => f.source)).toEqual(['Open the file'])
  })

  it('compares Android strings by name, not by position', async () => {
    const xml = (body: string) => `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${body}\n</resources>\n`
    const array = (...items: string[]) => `<string-array name="days">${items.map((i) => `<item>${i}</item>`).join('')}</string-array>`
    const r = await run({
      'app/src/main/res/values/strings.xml': xml(`<string name="a">Delete <b>the file</b></string><string name="b">Open the file</string>${array('Monday morning', 'Tuesday morning')}`),
      'app/src/main/res/values-fr/strings.xml': xml(`<string name="b">Ouvrir le fichier</string>${array('Lundi matin')}`),
    })
    expect(seen(r).filter((f) => !f.includes('~'))).toEqual(['missing fr string-array[days]/item[1]', 'missing fr string[a]'])
  })

  it('compares Rails catalogs, whose root key is the locale', async () => {
    const r = await run({
      'config/locales/en.yml': 'en:\n  buttons:\n    archive: Archive this project\n    save: Save the file\n',
      'config/locales/fr.yml': 'fr:\n  buttons:\n    archive: Archiver ce projet\n',
    })
    expect(seen(r)).toEqual(['missing fr /buttons/save'])
  })

  it('compares only what --catalog names', async () => {
    const r = await run({
      'a/locales/en.json': { a: 'Delete the file' }, 'a/locales/fr.json': {},
      'b/locales/en.json': { b: 'Open the file' }, 'b/locales/fr.json': {},
    }, 'fr', { catalog: 'b/**' })
    expect(seen(r)).toEqual(['missing fr /b'])
  })
})

describe('placeholders', () => {
  it.each([
    ['a tag', 'Read <1>the terms</1>', 'Lire les conditions'],
    ['a numbered token', '%1$s by %2$s', '%1$s'],
    ['token order', '%s has %d files', '%d fichiers pour %s'],
    ['a Rails name', 'Hello %{name}', 'Bonjour %{nom}'],
    ['an ICU key', '{g, select, female {She} other {They}}', '{g, select, female {Elle} autre {Ils}}'],
  ])('reports %s lost in a catalog', async (_what, en, fr) => {
    const r = await run({ 'locales/en.json': { a: en }, 'locales/fr.json': { a: fr } })
    expect(seen(r)).toEqual(['arity-mismatch fr /a'])
    expect(r.ok).toBe(false)
  })

  it('reports one misspelled in a plural form', async () => {
    const r = await run({
      'locales/en.json': { n_one: '{{count}} file', n_other: '{{count}} files' },
      'locales/de.json': { n_one: '{{cuont}} Datei', n_other: '{{count}} Dateien' },
    }, 'de')
    expect(seen(r)).toEqual(['arity-mismatch de /n'])
  })
})

describe('staleness', () => {
  const statePath = (state: unknown): string => {
    const path = join(mkdtempSync(join(tmpdir(), 'ultrai18n-state-')), 'catalog-state.json')
    writeFileSync(path, typeof state === 'string' ? state : JSON.stringify(state))
    return path
  }

  it('is known from the second run, and lasts until the translation moves', async () => {
    const fr = { a: 'Supprimer le fichier', n_one: '{{count}} fichier', n_many: '{{count}} de fichiers', n_other: '{{count}} fichiers' }
    const before = { a: 'Delete the file', n_one: '{{count}} file', n_other: '{{count}} files' }
    const after = { a: 'Delete the folder', n_one: '{{count}} folder', n_other: '{{count}} folders' }

    const first = await run({ 'locales/en.json': before, 'locales/fr.json': fr })
    expect(first.baselineOnly).toBe(true)
    expect(first.complete).toBe(true)

    const second = await run({ 'locales/en.json': after, 'locales/fr.json': fr }, 'fr', { statePath: statePath(first.state) })
    expect(seen(second)).toEqual(['stale fr /a', 'stale fr /n'])
    const third = await run({ 'locales/en.json': after, 'locales/fr.json': fr }, 'fr', { statePath: statePath(second.state) })
    expect(seen(third)).toEqual(['stale fr /a', 'stale fr /n'])

    const revised = { a: 'Supprimer le dossier', n_one: '{{count}} dossier', n_many: '{{count}} de dossiers', n_other: '{{count}} dossiers' }
    const last = await run({ 'locales/en.json': after, 'locales/fr.json': revised }, 'fr', { statePath: statePath(third.state) })
    expect(last.complete).toBe(true)
  })

  it('is kept when the source gains or loses a file', async () => {
    const fr = { 'locales/fr/common.json': { a: 'Supprimer le fichier' } }
    const errors = { 'locales/en/errors.json': { t: 'Something went wrong' }, 'locales/fr/errors.json': { t: 'Une erreur est survenue' } }
    const one = await run({ ...fr, 'locales/en/common.json': { a: 'Delete the file' } })
    const two = await run({ ...fr, ...errors, 'locales/en/common.json': { a: 'Delete the folder' } }, 'fr', { statePath: statePath(one.state) })
    expect(seen(two)).toEqual(['stale fr locales/*/common.json#/a'])
    const back = await run({ ...fr, 'locales/en/common.json': { a: 'Delete the folder' } }, 'fr', { statePath: statePath(two.state) })
    expect(seen(back)).toEqual(['stale fr /a'])
  })

  it('refuses an unreadable record instead of starting over', async () => {
    await expect(run({ 'locales/en.json': { a: 'x' } }, 'fr', { statePath: statePath('{') })).rejects.toThrow(/not readable as catalog state/)
  })
})
