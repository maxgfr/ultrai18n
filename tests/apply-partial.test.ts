// A fold may accept part of a plan. What `apply` prints is then what a user
// reads as "the translation is done", so the rest has to be named there.
import { describe, it, expect } from 'vitest'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scan } from '../src/scan'
import { plan } from '../src/plan'
import { cmdApply, cmdPlan, runDir, writeJson } from '../src/commands'
import { buildBatches, foldResults } from '../src/translate'
import { formatApply } from '../src/apply'
import { commitAll, emptyRepo, removeRepo } from '../evals/isolate'

describe('a partial fold', () => {
  it('names the groups that keep the source text', async () => {
    const repo = emptyRepo('partial')
    try {
      mkdirSync(join(repo, 'locales'))
      const en = { a: 'Delete the selected documents', b: 'Your saved documents are listed here' }
      for (const l of ['en', 'fr']) writeFileSync(join(repo, `locales/${l}.json`), JSON.stringify(en, null, 2) + '\n')
      commitAll(repo)
      const inventory = await scan({ repo, from: 'en', to: 'fr' })
      const out = join(repo, '.ultrai18n')
      writeJson(runDir(out).inventory, inventory)
      const planned = plan(inventory)
      writeJson(runDir(out).plan, planned)
      const site = inventory.sites.find((s) => s.file === 'locales/fr.json' && s.value === en.a)!
      writeJson(runDir(out).translations, { planDigest: planned.sourceDigest, translations: [{ id: site.id, text: 'Supprimer les documents sélectionnés' }] })

      const report = cmdApply(repo, out, { write: true, recover: true, allowDirty: true } as never)
      expect(report.ok).toBe(true)
      expect(report.leftInSource!.map((g) => g.text)).toEqual([en.b])
      expect(formatApply(report)).toMatch(/STILL IN THE SOURCE LANGUAGE \(1 planned group/)
      expect(formatApply(report)).toMatch(/VERDICT .*1 group\(s\) left untranslated/)
      expect(JSON.parse(readFileSync(join(repo, 'locales/fr.json'), 'utf8'))).toEqual({ ...en, a: 'Supprimer les documents sélectionnés' })
    } finally {
      removeRepo(repo)
    }
  })
})

describe('planning again', () => {
  it('removes the batches of the earlier plan, and ignores their results', async () => {
    const repo = emptyRepo('replan')
    try {
      mkdirSync(join(repo, 'locales'))
      const write = (l: string, n: number, text = 'Delete the selected documents from list'): void =>
        writeFileSync(join(repo, `locales/${l}.json`), JSON.stringify(Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, `${text} ${'abcdefghijkl'[i]}`])), null, 2) + '\n')
      const out = join(repo, '.ultrai18n')
      write('en', 12)
      write('fr', 12)
      commitAll(repo)
      writeJson(runDir(out).inventory, await scan({ repo, from: 'en', to: 'fr' }))
      expect(cmdPlan(out, 'swap').batches.length).toBeGreaterThan(1)
      write('en', 3)
      write('fr', 3)
      writeJson(runDir(out).inventory, await scan({ repo, from: 'en', to: 'fr' }))
      const { batches, plan: again } = cmdPlan(out, 'swap')
      expect(readdirSync(runDir(out).batches)).toHaveLength(batches.length)

      const item = { id: again.groups[0]!.id, text: 'Supprimer les documents' }
      const fold = foldResults(
        [{ batchId: batches[0]!.batchId, items: [item, item] }, { batchId: 'gone', items: [item] }],
        { groups: again.groups, batches },
      )
      expect(fold.accepted).toHaveLength(1)
      expect(fold.rejected.map((r) => r.violations[0]!.message)).toEqual(['answered twice: keep one answer per item'])
      expect(fold.unknown).toEqual([item.id])
    } finally {
      removeRepo(repo)
    }
  })

  it('leaves out the answer to a text excluded since', async () => {
    const repo = emptyRepo('replan-excluded')
    try {
      writeFileSync(join(repo, 'a.ts'), "export const a = 'Delete the selected documents'\nexport const b = 'Open the saved documents'\n")
      commitAll(repo)
      const inventory = await scan({ repo, from: 'en', to: 'fr' })
      const planned = plan(inventory)
      const [kept, excluded] = planned.groups.map((g) => g.id)
      planned.groups[1]!.status = 'skip'
      const batches = buildBatches(planned.groups, { sourceLang: 'en', targetLang: 'fr', project: { name: 't' } })
      const items = [{ id: kept!, text: 'Supprimer les documents' }, { id: excluded!, text: 'Ouvrir les documents' }]
      const fold = foldResults([{ batchId: '000', items }], { groups: planned.groups, batches })
      expect(fold.accepted.map((a) => a.groupId)).toEqual([kept])
      expect(fold.unknown).toEqual([excluded])
    } finally {
      removeRepo(repo)
    }
  })
})
