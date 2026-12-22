// What a run must never do to somebody's files, and never claim about them.
//
// Every case drives the shipped executable, because the damage was always in how
// steps combine: each one was correct on the files it had been handed.
import { describe, it, expect, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const engine = resolve('skills/ultrai18n/scripts/ultrai18n.mjs')
const EN = 'Your saved documents are listed here'
const FR = 'Vos documents enregistrés sont listés ici'
const DE = 'Ihre gespeicherten Dokumente stehen hier'

const open: Fixture[] = []
afterEach(() => {
  for (const f of open.splice(0)) rmSync(f.root, { recursive: true, force: true })
})

interface Batch {
  batchId: string
  items: { id: string; text: string; plural?: { targetCategories: string[]; forms: Record<string, string> } }[]
}

class Fixture {
  root = mkdtempSync(join(tmpdir(), 'ultrai18n-safety-'))
  constructor(files: Record<string, string | object>) {
    this.write(files)
    writeFileSync(join(this.root, '.gitignore'), '.ultrai18n/\n')
    this.git('init', '-q')
    this.commit()
    open.push(this)
  }
  write(files: Record<string, string | object>): void {
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(dirname(join(this.root, rel)), { recursive: true })
      writeFileSync(join(this.root, rel), typeof body === 'string' ? body : JSON.stringify(body, null, 2) + '\n')
    }
  }
  read(rel: string): string {
    return readFileSync(join(this.root, rel), 'utf8')
  }
  commit(): void {
    this.git('add', '-A')
    this.git('-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'i')
  }
  git(...args: string[]): void {
    expect(spawnSync('git', args, { cwd: this.root }).status, args.join(' ')).toBe(0)
  }
  run(...args: string[]): { status: number | null; out: string; stdout: string } {
    const r = spawnSync(process.execPath, [engine, ...args, '--repo', this.root], { cwd: this.root, encoding: 'utf8', timeout: 60_000 })
    return { status: r.status, out: r.stdout + r.stderr, stdout: r.stdout }
  }
  ok(...args: string[]): string {
    const r = this.run(...args)
    expect(r.status, `${args.join(' ')}\n${r.out}`).toBe(0)
    return r.out
  }
  /** Answer every batch as a person would, without copying its digest. */
  answer(translate: (text: string) => string): void {
    for (const f of readdirSync(join(this.root, '.ultrai18n/batches'))) {
      const batch = JSON.parse(this.read(`.ultrai18n/batches/${f}`)) as Batch
      const items = batch.items.map((i) =>
        i.plural
          ? { id: i.id, forms: Object.fromEntries(i.plural.targetCategories.map((c) => [c, translate(i.plural!.forms[c] ?? i.plural!.forms.other!)])) }
          : { id: i.id, text: translate(i.text) })
      this.write({ [`.ultrai18n/results/${batch.batchId}.result.json`]: { batchId: batch.batchId, items } })
    }
  }
  /** scan → plan → answer → fold, the documented way. */
  folded(from: string, to: string, translate: (text: string) => string): void {
    this.ok('scan', '--from', from, '--to', to)
    this.ok('plan')
    this.answer(translate)
    this.ok('translate', '--apply', '.ultrai18n/results/*.result.json')
  }
}

describe('a translation is written over the text it translates, and nothing else', () => {
  const setup = (): Fixture => {
    const f = new Fixture({ 'locales/en.json': { hi: EN }, 'locales/fr.json': { hi: EN } })
    f.folded('en', 'fr', () => FR)
    return f
  }

  it('is refused when a later scan and plan are about other text', () => {
    const f = setup()
    f.write({ 'locales/fr.json': { hi: 'A new sentence written by the team since then' } })
    f.commit()
    f.ok('scan', '--from', 'fr', '--to', 'de')
    f.ok('plan')
    const r = f.run('apply', '--write')
    expect(r.status).toBe(1)
    expect(r.out).toContain('run `translate --apply` again')
    expect(f.read('locales/fr.json')).toContain('A new sentence')
  })

  it('is refused when only the scan is new, and says to plan again', () => {
    const f = setup()
    f.write({ 'locales/fr.json': { hi: 'A new sentence written by the team since then' } })
    f.commit()
    f.ok('scan', '--from', 'en', '--to', 'fr')
    for (const args of [['translate', '--apply', 'results'], ['apply', '--write']]) {
      const r = f.run(...args)
      expect(r.status, args.join(' ')).toBe(1)
      expect(r.out).toContain('run `plan` again')
    }
    expect(f.read('locales/fr.json')).toContain('A new sentence')
  })

  it('does not put answers in one language into the catalog of another', () => {
    const f = new Fixture({ 'locales/en.json': { hi: EN }, 'locales/fr.json': { hi: EN }, 'locales/de.json': { hi: EN } })
    f.folded('en', 'fr', () => FR)
    f.ok('scan', '--from', 'en', '--to', 'de')
    f.ok('plan')
    const r = f.run('translate', '--apply', 'results')
    expect(r.status).toBe(1)
    expect(r.out).toContain('1 missing')
    f.ok('apply', '--write')
    expect(f.read('locales/de.json')).not.toContain(FR)
  })

  it('does not reuse the forms of a plural whose source changed', () => {
    const forms = (noun: string) => ({ n_one: `{{count}} ${noun} was sent to you`, n_other: `{{count}} ${noun}s were sent to you` })
    const f = new Fixture({ 'locales/en.json': forms('letter'), 'locales/de.json': forms('letter') })
    f.folded('en', 'de', (t) => `Brief: ${t}`)
    f.write({ 'locales/en.json': forms('invoice'), 'locales/de.json': forms('invoice') })
    f.commit()
    f.ok('scan', '--from', 'en', '--to', 'de')
    f.ok('plan')
    expect(f.run('translate', '--apply', 'results').status).toBe(1)
    f.ok('apply', '--write')
    expect(f.read('locales/de.json')).toBe(JSON.stringify(forms('invoice'), null, 2) + '\n')
  })

  it('still survives a new scan and plan of unchanged text', () => {
    const f = setup()
    f.write({ 'README.md': '# Another file, about something else entirely\n' })
    f.commit()
    f.ok('scan', '--from', 'en', '--to', 'fr')
    f.ok('apply')
    f.ok('plan')
    f.answer((t) => (t === EN ? FR : `XX ${t}`))
    f.ok('translate', '--apply', 'results')
    f.ok('apply', '--write')
    expect(f.read('locales/fr.json')).toContain(FR)
  })
})

describe('an option means what it says, or is refused before anything happens', () => {
  const setup = (): Fixture => {
    const f = new Fixture({ 'README.md': `# ${FR}\n` })
    f.folded('fr', 'en', () => EN)
    return f
  }

  it('--write=false writes nothing', () => {
    const f = setup()
    const r = f.run('apply', '--write=false')
    expect(r.out).toContain('would change')
    expect(f.read('README.md')).toBe(`# ${FR}\n`)
    f.ok('apply', '--write=true')
    expect(f.read('README.md')).toBe(`# ${EN}\n`)
  })

  it.each([
    [['apply', '--write', 'false'], 'takes no argument "false"'],
    [['apply', '--write', 'docs/other.md'], 'takes no argument'],
    [['apply', '--write=no'], '--write takes no value'],
    [['apply', '--write', '--catalog', 'locales/**'], 'does not take --catalog'],
    [['plan', '--write'], 'does not take --write'],
    [['glossary', '--seed', '--propose'], 'does not take --propose'],
    [['plan', '--mode', 'dry'], '--mode is one of'],
    [['translate', '--backend', 'openai'], '--backend is one of'],
    [['check', '--to', 'de'], 'scan again'],
  ])('refuses %j', (args, message) => {
    const f = setup()
    const before = JSON.stringify(readdirSync(join(f.root, '.ultrai18n'), { recursive: true }))
    const plan = f.read('.ultrai18n/PLAN.json')
    const r = f.run(...args)
    expect(r.status, r.out).toBe(2)
    expect(r.out).toContain(message)
    expect(f.read('README.md')).toBe(`# ${FR}\n`)
    expect(JSON.stringify(readdirSync(join(f.root, '.ultrai18n'), { recursive: true }))).toBe(before)
    expect(f.read('.ultrai18n/PLAN.json')).toBe(plan)
  })

  it('accepts a results glob the shell expanded, and the languages of the scan on check', () => {
    const f = setup()
    f.ok('translate', '--apply', '.ultrai18n/results/000.result.json', '.ultrai18n/results/001.result.json')
    expect(f.run('check', '--from', 'fr', '--to', 'en').status).not.toBe(2)
  })
})

describe('the catalog of the source language is never the one translated', () => {
  const xml = (text: string): string => `<resources><string name="t">${text}</string></resources>\n`
  const cases: [string, Record<string, string>, string][] = [
    ['Android', {
      'app/res/values/strings.xml': xml(EN), 'app/res/values-night/strings.xml': xml(EN), 'app/res/values-fr/strings.xml': xml(EN),
    }, 'app/res/values-fr/strings.xml'],
    ['Android with a BCP-47 folder', {
      'res/values/strings.xml': xml(EN), 'res/values-b+fr+CA/strings.xml': xml(EN),
    }, 'res/values-b+fr+CA/strings.xml'],
    ['Java', {
      'src/main/resources/messages.properties': `hi=${EN}\n`, 'src/main/resources/messages_fr.properties': `hi=${EN}\n`,
    }, 'src/main/resources/messages_fr.properties'],
    ['Apple', { 'App/Base.lproj/L.strings': `"hi" = "${EN}";\n`, 'App/fr.lproj/L.strings': `"hi" = "${EN}";\n` }, 'App/fr.lproj/L.strings'],
    ['Rails', { 'config/locales/devise.en.yml': `hi: ${EN}\n`, 'config/locales/devise.fr.yml': `hi: ${EN}\n` }, 'config/locales/devise.fr.yml'],
    ['Flutter', { 'l10n/app_en.arb': `{"hi":"${EN}"}\n`, 'l10n/app_fr.arb': `{"hi":"${EN}"}\n` }, 'l10n/app_fr.arb'],
    ['a suffixed JSON', { 'locales/app-en.json': `{"hi":"${EN}"}\n`, 'locales/app-fr.json': `{"hi":"${EN}"}\n` }, 'locales/app-fr.json'],
    ['a TypeScript module', {
      'src/locales/en.ts': `export default { hi: '${EN}' }\n`, 'src/locales/fr.ts': `export default { hi: '${EN}' }\n`,
    }, 'src/locales/fr.ts'],
  ]

  it.each(cases)('%s', (_name, files, target) => {
    const f = new Fixture(files)
    // Without an accent, which `.properties` and `.strings` files spell as an escape.
    const said = 'Vos documents sont ici'
    f.folded('en', 'fr', () => said)
    f.ok('apply', '--write')
    for (const [rel, body] of Object.entries(files)) {
      expect(f.read(rel), rel).toBe(rel === target ? body.replace(EN, said) : body)
    }
  })

  it.each(['pt-pt', 'pt_PT', 'pt-PT', 'zh-hant', 'EN'])('--to pt-BR leaves %s.json alone', (other) => {
    const f = new Fixture({ 'locales/en-US.json': { hi: EN }, 'locales/pt-BR.json': { hi: EN }, [`locales/${other}.json`]: { hi: EN } })
    f.folded('en', 'pt-BR', () => 'Os seus documentos guardados')
    f.ok('apply', '--write')
    expect(f.read('locales/pt-BR.json')).toContain('Os seus documentos')
    expect(f.read(`locales/${other}.json`)).toContain(EN)
    expect(f.read('locales/en-US.json')).toContain(EN)
  })

  it('--to pt-BR writes in pt-br.json', () => {
    const f = new Fixture({ 'locales/en.json': { hi: EN }, 'locales/pt-br.json': { hi: EN }, 'locales/pt.json': { hi: EN } })
    f.folded('en', 'pt-BR', () => 'Os seus documentos')
    f.ok('apply', '--write')
    expect(f.read('locales/pt-br.json')).toContain('Os seus')
    expect(f.read('locales/pt.json')).toContain(EN)
  })

  it('still translates a default catalog that is the only one, or that the source language left', () => {
    const alone = new Fixture({ 'res/values/strings.xml': xml(FR) })
    alone.folded('fr', 'en', () => EN)
    alone.ok('apply', '--write')
    expect(alone.read('res/values/strings.xml')).toBe(xml(EN))

    const beside = new Fixture({ 'res/values/strings.xml': xml(FR), 'res/values-fr/strings.xml': xml(FR) })
    beside.folded('fr', 'en', () => EN)
    beside.ok('apply', '--write')
    expect(beside.read('res/values/strings.xml')).toBe(xml(EN))
    expect(beside.read('res/values-fr/strings.xml')).toBe(xml(FR))
  })

  it('does not read an ordinary file name as a locale', () => {
    const f = new Fixture({ 'locales/to-do.json': { hi: EN }, 'messages/sign_in.json': { hi: EN } })
    f.folded('en', 'fr', () => FR)
    f.ok('apply', '--write')
    expect(f.read('locales/to-do.json')).toContain(FR)
    expect(f.read('messages/sign_in.json')).toContain(FR)
  })
})

describe('sync sees every locale', () => {
  it.each(['es', 'lo', 'ca'])('reports each key an empty locales/%s.json misses', (locale) => {
    const f = new Fixture({ 'locales/en.json': { hi: EN, bye: 'Delete the documents' }, [`locales/${locale}.json`]: {} })
    f.ok('scan', '--from', 'en', '--to', 'fr')
    const report = JSON.parse(f.run('sync', '--json').stdout) as { locales: string[]; byLocale: Record<string, { missing: number }> }
    expect(report.locales).toEqual([locale])
    expect(report.byLocale[locale]!.missing).toBe(2)
  })
})

describe('the glossary belongs to whoever wrote it', () => {
  const TABLE = '# My terms\n\nNotes of mine.\n\n| source | target | pin |\n|---|---|---|\n| Drawer | Tiroir | yes |\n'
  const plan = (glossary: string): Fixture => {
    const f = new Fixture({ 'README.md': `# ${EN}\n`, 'a.md': '# Close the drawer of the kitchen\n' })
    f.write({ '.ultrai18n/glossary.md': glossary })
    f.ok('scan', '--from', 'en', '--to', 'fr')
    f.ok('plan')
    return f
  }

  it('keeps a file written by hand, and adds its proposals below', () => {
    const f = plan(TABLE)
    expect(f.read('.ultrai18n/glossary.md').startsWith(TABLE)).toBe(true)
    expect(f.read('.ultrai18n/glossary.md')).toContain(`| ${EN} |  |  | doc-prose |`)
    const once = f.read('.ultrai18n/glossary.md')
    f.ok('plan')
    f.ok('glossary', '--seed')
    expect(f.read('.ultrai18n/glossary.md')).toBe(once)
  })

  it('keeps text beside a marker that lost its pair', () => {
    for (const broken of [`<!-- ul:gen key=proposals -->\n${TABLE}`, `<!-- /ul:gen key=proposals -->\n${TABLE}`]) {
      const f = plan(broken)
      f.ok('plan')
      expect(f.read('.ultrai18n/glossary.md').startsWith(broken.trimEnd())).toBe(true)
    }
  })

  it('keeps a target filled in inside the proposals', () => {
    const f = plan('')
    const filled = f.read('.ultrai18n/glossary.md').replace(`| ${EN} |  |  |`, `| ${EN} | ${FR} |  |`)
    f.write({ '.ultrai18n/glossary.md': filled })
    for (let i = 0; i < 2; i++) {
      f.ok('plan')
      expect(f.read('.ultrai18n/glossary.md')).toContain(`| ${EN} | ${FR} |  | doc-prose |`)
    }
    const plan2 = JSON.parse(f.read('.ultrai18n/PLAN.json')) as { counts: { memo: number } }
    expect(plan2.counts.memo).toBe(1)
  })

  it('reads a term that holds a pipe as one term', () => {
    const f = plan('')
    f.write({ '.ultrai18n/glossary.md': '| source | target | pin |\n|---|---|---|\n| Save \\| Cancel | Enregistrer \\| Annuler | |\n| Open \\| Close |  |  |\n' })
    const { entries } = JSON.parse(f.run('glossary', '--json').stdout) as { entries: unknown }
    expect(entries).toEqual([{ source: 'Save | Cancel', target: 'Enregistrer | Annuler', pin: false }])
  })
})

describe('a placeholder survives every way a translation comes in', () => {
  it('refuses a renamed %name% before punctuation, and a glossary entry that drops one', () => {
    const files = { a: 'Hello %name%.', b: 'Hello {{name}}' }
    const f = new Fixture({ 'locales/en.json': files, 'locales/fr.json': files })
    f.write({ '.ultrai18n/glossary.md': '| source | target | pin |\n|---|---|---|\n| Hello {{name}} | Bonjour | |\n' })
    f.ok('scan', '--from', 'en', '--to', 'fr')
    f.ok('plan')
    f.answer(() => 'Bonjour %nom%.')
    const r = f.run('translate', '--apply', 'results')
    expect(r.status).toBe(1)
    expect(r.out).toContain('0 accepted, 2 rejected')
    expect(r.out).toContain('%name% was dropped or renamed')
    expect(r.out).toContain('glossary: "Hello {{name}}"')
    f.run('apply', '--write')
    expect(f.read('locales/fr.json')).toBe(JSON.stringify(files, null, 2) + '\n')

    f.write({ '.ultrai18n/glossary.md': '| source | target | pin |\n|---|---|---|\n| Hello {{name}} | Bonjour {{name}} | |\n' })
    f.ok('plan')
    f.answer(() => 'Bonjour %name%.')
    f.ok('translate', '--apply', 'results')
    f.ok('apply', '--write')
    expect(JSON.parse(f.read('locales/fr.json'))).toEqual({ a: 'Bonjour %name%.', b: 'Bonjour {{name}}' })
  })
})

describe('credentials stay out of the output', () => {
  const MARK = 'synthetic' + 'Marker' + '42'

  it('shows that a header or an endpoint secret is set, never its value', () => {
    const f = new Fixture({ 'README.md': 'x\n' })
    const local = `http://user:${MARK}@127.0.0.1:9/v1?api_key=${MARK}`
    f.write({ '.ultrai18n/config.json': { translate: { headers: { Authorization: `Bearer ${MARK}`, 'x-gateway': MARK }, endpoint: local } } })
    f.ok('scan', '--from', 'en', '--to', 'fr')
    f.ok('plan')
    for (const args of [['--json'], []]) {
      const r = f.run('translate', '--backend', 'api', '--provider', 'openai-compatible', ...args)
      expect(r.status, r.out).toBe(0)
      expect(r.out).not.toContain(MARK)
      expect(r.out).toContain('REDACTED')
    }
    const shown = JSON.parse(f.run('translate', '--backend', 'api', '--provider', 'openai-compatible', '--json').stdout) as {
      provider: { headers: Record<string, string> }
    }
    expect(Object.keys(shown.provider.headers)).toEqual(['Authorization', 'x-gateway'])
  })

  it('leaves the value out of FAILED.json and the error too', () => {
    const f = new Fixture({ 'README.md': `# ${EN}\n` })
    f.write({ '.ultrai18n/config.json': { translate: { headers: { Authorization: `Bearer ${MARK}\n` }, endpoint: `http://127.0.0.1:9/v1?k=${MARK}` } } })
    f.ok('scan', '--from', 'en', '--to', 'fr')
    f.ok('plan')
    const r = f.run('translate', '--backend', 'api', '--provider', 'openai-compatible')
    expect(r.status).toBe(1)
    expect(r.out + f.read('.ultrai18n/FAILED.json')).not.toContain(MARK)
  })
})

describe('a verdict is about the files as they are', () => {
  const SOURCE = `export function f(n: number) {
  // ultrai18n:plural count=n one="One item in your cart" other="{0} items in your cart"
  const label = \`\${n} item\${n > 1 ? 's' : ''} in your cart\`
  return label
}
`
  const claimed = (): Fixture => {
    const f = new Fixture({ 'src/cart.ts': SOURCE })
    f.folded('en', 'de', (t) => t.replace('One item', 'Ein Artikel').replace('items', 'Artikel').replace('in your cart', 'im Warenkorb'))
    const [family] = (JSON.parse(f.read('.ultrai18n/PLURALS.todo.json')) as { families: { familyId: string }[] }).families
    f.write({ '.ultrai18n/returns.json': [{ familyId: family!.familyId, file: 'src/cart.ts', note: 'done' }] })
    return f
  }
  const verify = (f: Fixture) => f.run('plurals', '--apply', join(f.root, '.ultrai18n/returns.json'))

  it('refuses a plural edit that removed the plural', () => {
    const f = claimed()
    f.write({ 'src/cart.ts': "export const f = () => 'cart'\n" })
    const r = verify(f)
    expect(r.status).toBe(1)
    expect(r.out).toContain('cannot see')
  })

  it('refuses a plural edit nobody made', () => {
    const r = verify(claimed())
    expect(r.status).toBe(1)
    expect(r.out).toContain('still reads')
  })

  it('accepts the edit once the file shows it, with or without the new scan of the runbook', () => {
    const f = claimed()
    f.write({
      'src/cart.ts': SOURCE.replace('One item in your cart', 'Ein Artikel im Warenkorb').replace('{0} items in your cart', '{0} Artikel im Warenkorb'),
    })
    expect(verify(f).status).toBe(0)
    f.ok('scan', '--from', 'en', '--to', 'de')
    expect(verify(f).status).toBe(0)
  })

  it('plurals prints what its exit code says', () => {
    const forms = { n_one: '{{count}} файл', n_other: '{{count}} файла' }
    const f = new Fixture({ 'locales/ru.json': forms })
    f.ok('scan', '--from', 'en', '--to', 'ru')
    expect(f.run('plurals').out).toContain('VERDICT  fail')
    f.write({ 'locales/ru.json': { ...forms, n_few: '{{count}} файла', n_many: '{{count}} файлов' } })
    expect(f.ok('plurals')).toContain('VERDICT  ok')
    f.write({ 'locales/ru.json': forms })
    f.ok('scan', '--from', 'en', '--to', 'ru')
    f.write({ 'locales/ru.json': { n_other: forms.n_other } })
    expect(f.run('plurals').out).toContain('missing one, few, many')
  })

  it('init --baseline accepts what check reports now, not what an old scan saw', () => {
    const f = new Fixture({ 'README.md': `# ${EN}\n` })
    f.ok('scan', '--from', 'fr', '--to', 'en')
    f.write({ 'README.md': `# ${EN}\n\n${FR}, et rien de plus pour le moment.\n` })
    f.ok('init', '--baseline')
    f.ok('check')
  })

  it('a verdict given before a correction does not count for the correction', () => {
    const f = new Fixture({ 'README.md': `# ${FR}\n` })
    f.folded('fr', 'en', () => EN)
    f.ok('apply', '--write')
    f.ok('verify', '--sample-rate', '1')
    const { pairs } = JSON.parse(f.read('.ultrai18n/VERIFY.todo.json')) as { pairs: { claimId: string; citation: string }[] }
    f.write({ '.ultrai18n/v.json': pairs.map(({ claimId, citation }) => ({ claimId, citation, verdict: 'supported' })) })
    const verdicts = join(f.root, '.ultrai18n/v.json')
    f.ok('verify', '--apply', verdicts)
    expect(f.run('check', '--semantic').out).not.toContain('G8')
    f.write({ 'README.md': '# Your deleted documents are gone from here\n' })
    f.ok('verify', '--sample-rate', '1')
    const r = f.run('verify', '--apply', verdicts)
    expect(r.status).toBe(1)
    expect(r.out).toContain('no such claim')
  })
})

describe('what a run recorded is still there after the next one', () => {
  const written = (...flags: string[]): Fixture => {
    const f = new Fixture({ 'README.md': `# ${FR}\n`, 'caf\u00e9 "x".md': `# ${FR}\n` })
    f.folded('fr', 'en', () => EN)
    f.ok('apply', '--write', ...flags)
    return f
  }

  it('APPLY.json outlives a preview and an attempt that wrote nothing', () => {
    const f = written()
    const record = f.read('.ultrai18n/APPLY.json')
    expect(JSON.parse(record)).toMatchObject({ write: true, files: { written: 2 } })
    f.run('apply')
    f.run('apply', '--write', '--no-git')
    expect(f.read('.ultrai18n/APPLY.json')).toBe(record)
  })

  it('a preview leaves no record', () => {
    const f = new Fixture({ 'README.md': `# ${FR}\n` })
    f.folded('fr', 'en', () => EN)
    f.ok('apply')
    expect(existsSync(join(f.root, '.ultrai18n/APPLY.json'))).toBe(false)
  })

  it('--backup keeps the bytes from before each write, the first ones included', () => {
    const f = written('--backup')
    for (const rel of ['README.md', 'caf\u00e9 "x".md']) {
      expect(f.read(rel)).toBe(`# ${EN}\n`)
      expect(f.read(`.ultrai18n/backup/${rel}`)).toBe(`# ${FR}\n`)
    }
    f.commit()
    f.folded('en', 'de', () => DE)
    f.ok('apply', '--write', '--backup')
    expect(f.read('README.md')).toBe(`# ${DE}\n`)
    expect(f.read('.ultrai18n/backup/README.md')).toBe(`# ${EN}\n`)
    expect(f.read('.ultrai18n/backup/README.md.~1~')).toBe(`# ${FR}\n`)
    // A copy beside the source would be walked by the next scan.
    expect(readdirSync(f.root).filter((n) => /~|\.bak$/.test(n))).toEqual([])
  })

  it('a second round of rulings does not reopen the hazards of the first', () => {
    const dual = (name: string, word: string): string =>
      `export type ${name} = '${word}' | 'other-${word}'\nexport const ${name}Label = { label: '${word}' }\n`
    const f = new Fixture({ 'src/a.ts': dual('A', 'Enregistrer les documents') })
    f.ok('scan', '--from', 'fr', '--to', 'en')
    f.write({ '.ultrai18n/adjudications.json': { schemaVersion: 1, entries: [{ siteKey: 'kept.ts#x', contentHash: 'h', verdict: 'exclude' }] } })
    f.run('plan')
    f.write({ '.ultrai18n/rulings.json': [] })
    f.ok('adjudicate', '--apply', join(f.root, '.ultrai18n/rulings.json'))
    expect(f.read('.ultrai18n/adjudications.json')).toContain('kept.ts#x')
  })

  it('a plural worklist from an earlier plan is emptied', () => {
    const f = new Fixture({ 'README.md': `# ${FR}\n` })
    f.write({ '.ultrai18n/PLURALS.todo.json': { schemaVersion: 1, families: [{ familyId: 'pf_old' }] } })
    f.folded('fr', 'en', () => EN)
    expect(JSON.parse(f.read('.ultrai18n/PLURALS.todo.json'))).toEqual({ schemaVersion: 1, families: [] })
  })
})
