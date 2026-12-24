// A catalog's locale is its whole tag. Reading only the language made
// `zh-CN` and `zh-TW` one locale, and reading only two letters made `fil.json`
// a file with no locale at all, so a run INTO Portuguese translated it.
import { describe, it, expect } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { scan } from '../src/scan'
import { check } from '../src/check'
import { plan } from '../src/plan'
import { catalogPath, sameLocale } from '../src/locale'
import type { Inventory } from '../src/types'
import { commitAll, emptyRepo, removeRepo } from '../evals/isolate'

const EN = { title: 'Your saved documents are listed here', action: 'Delete the selected documents' }

async function scanned<T>(files: Record<string, unknown>, from: string, to: string, fn: (repo: string, inv: Inventory) => T): Promise<T> {
  const repo = emptyRepo('locales')
  try {
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, rel)), { recursive: true })
      writeFileSync(join(repo, rel), typeof body === 'string' ? body : JSON.stringify(body, null, 2) + '\n')
    }
    commitAll(repo)
    return fn(repo, await scan({ repo, from, to }))
  } finally {
    removeRepo(repo)
  }
}

const planned = (inv: Inventory): string[] => {
  const file = new Map(inv.sites.map((s) => [s.id, s.file]))
  return [...new Set(plan(inv).groups.filter((g) => g.status === 'pending').flatMap((g) => g.sites.map((id) => file.get(id)!)))].sort()
}

describe('catalogPath', () => {
  it.each([
    ['locales/fr/common.json', 'fr', 'locales/*/common.json'],
    ['src/i18n/pt-BR.json', 'pt-BR', 'src/i18n/*.json'],
    ['locale/pt_BR/LC_MESSAGES/app.po', 'pt-BR', 'locale/*/LC_MESSAGES/app.po'],
    ['public/_locales/zh_TW/messages.json', 'zh-TW', 'public/_locales/*/messages.json'],
    ['messages/zh-Hant.json', 'zh-Hant', 'messages/*.json'],
    ['locales/zh-HANT.json', 'zh-Hant', 'locales/*.json'],
    ['messages/es-419.json', 'es-419', 'messages/*.json'],
    ['locales/fil.json', 'fil', 'locales/*.json'],
    ['app/res/values-pt-rBR/strings.xml', 'pt-BR', 'app/res/values-*/strings.xml'],
    ['App/zh-Hans.lproj/Localizable.strings', 'zh-Hans', 'App/*.lproj/Localizable.strings'],
  ])('%s is %s', (file, locale, template) => {
    expect(catalogPath(file)).toEqual({ locale, template })
  })

  it.each(['i18n/src/index.ts', 'lang/api/get.ts', 'i18n/index.ts', 'messages/new.json', 'src/app.ts', 'i18n/config.json'])(
    '%s has none', (file) => expect(catalogPath(file)).toBeNull(),
  )

  it('a bare language covers its regions, and two regions never match', () => {
    expect(sameLocale('pt', 'pt-BR')).toBe(true)
    expect(sameLocale('pt_BR', 'pt-br')).toBe(true)
    expect(sameLocale('pt-PT', 'pt-BR')).toBe(false)
    expect(sameLocale('zh-Hant', 'zh-Hans')).toBe(false)
  })
})

describe('a run writes in the target locale and in no other', () => {
  const all = { 'locales/en.json': EN, 'locales/pt-BR.json': EN, 'locales/pt-PT.json': EN, 'locales/zh-Hant.json': EN, 'locales/fil.json': EN }

  it('--to pt-BR plans pt-BR.json alone', async () => {
    await scanned(all, 'en', 'pt-BR', (_r, inv) => expect(planned(inv)).toEqual(['locales/pt-BR.json']))
  })

  it.each([['en', 'en-GB'], ['pt', 'pt-BR']])('%s to %s never writes in the source catalog', async (from, to) => {
    await scanned({ [`locales/${from}.json`]: EN, [`locales/${to}.json`]: EN }, from, to, (_r, inv) => {
      expect(planned(inv)).toEqual([`locales/${to}.json`])
      expect(inv.sites.find((s) => s.file === `locales/${from}.json` && s.value === EN.title)!.reason).toBe('source-locale-bundle')
    })
  })

  it('--to pt-BR leaves pt.json alone when there is a pt-BR.json, and writes in it when there is not', async () => {
    const { 'locales/pt-BR.json': _, ...rest } = { ...all, 'locales/pt.json': EN }
    await scanned({ ...all, 'locales/pt.json': EN }, 'en', 'pt-BR', (_r, inv) => expect(planned(inv)).toEqual(['locales/pt-BR.json']))
    await scanned(rest, 'en', 'pt-BR', (_r, inv) => expect(planned(inv)).toEqual(['locales/pt.json']))
  })

  it('leaves the entries the team translated out of the plan', async () => {
    const en = { save: 'Save', title: 'My orders', footer: 'Prices include tax' }
    const fr = { save: 'Enregistrer', title: 'Mes commandes', footer: 'Prices include tax' }
    await scanned({ 'locales/en.json': en, 'locales/fr.json': fr }, 'en', 'fr', (_r, inv) =>
      expect(plan(inv).groups.map((g) => g.text)).toEqual(['Prices include tax']))
  })

  it('zh-CN to zh-TW is planned although a detector calls both Chinese', async () => {
    const zh = { title: '您保存的文件会显示在这里', action: '删除所选的文件' }
    await scanned({ 'locales/zh-CN.json': zh, 'locales/zh-TW.json': zh }, 'zh-CN', 'zh-TW', (_r, inv) =>
      expect(planned(inv)).toEqual(['locales/zh-TW.json']))
  })
})

describe('gates with a regional tag', () => {
  it('G4 still sees source text when the source is given as en-US', async () => {
    await scanned({ 'locales/en.json': EN, 'locales/fr.json': EN }, 'en-US', 'fr', (repo, inv) => {
      const g4 = check({ repo, inventory: inv }).gates.find((g) => g.id === 'G4')!
      expect(g4.findings.map((f) => f.file)).toContain('locales/fr.json')
    })
  })

  it('G6 accepts a page that declares the regional target', async () => {
    await scanned({ 'src/a.ts': "export const locale = 'pt-BR'\n" }, 'pt', 'pt-BR', (repo, inv) => {
      const g6 = check({ repo, inventory: inv }).gates.find((g) => g.id === 'G6')!
      expect(g6.findings.filter((f) => f.kind === 'locale-drift')).toEqual([])
    })
  })
})
