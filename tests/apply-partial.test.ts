// A fold may accept part of a plan. What `apply` prints is then what a user
// reads as "the translation is done", so the rest has to be named there.
import { describe, it, expect } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scan } from '../src/scan'
import { plan } from '../src/plan'
import { cmdApply, runDir, writeJson } from '../src/commands'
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
      writeJson(runDir(out).translations, { translations: [{ id: site.id, text: 'Supprimer les documents sélectionnés' }] })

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
