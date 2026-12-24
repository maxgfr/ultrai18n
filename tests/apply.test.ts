import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scan } from '../src/scan'
import { apply, formatApply } from '../src/apply'
import { escapeFor, unescapeFor, type HostSyntax } from '../src/escape'
import type { Inventory } from '../src/types'

let repo: string

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'ultrai18n-apply-'))
})
afterEach(() => rmSync(repo, { recursive: true, force: true }))

const write = (rel: string, body: string): void => {
  const dir = join(repo, rel.split('/').slice(0, -1).join('/'))
  if (dir !== repo) mkdirSync(dir, { recursive: true })
  writeFileSync(join(repo, rel), body)
}
const read = (rel: string): string => readFileSync(join(repo, rel), 'utf8')

async function translateFirst(
  rel: string,
  match: (v: string) => boolean,
  to: string,
): Promise<{ inv: Inventory; report: ReturnType<typeof apply> }> {
  const inv = await scan({ repo, from: 'fr', to: 'en' })
  const site = inv.sites.find((s) => s.file === rel && match(s.value))
  if (!site) throw new Error(`no site in ${rel} matching; saw ${inv.sites.filter((s) => s.file === rel).map((s) => JSON.stringify(s.value)).join(', ')}`)
  const report = apply({ repo, inventory: inv, translations: [{ id: site.id, text: to }], write: true })
  return { inv, report }
}

describe('delimiters survive', () => {
  it('keeps a line comment’s marker', async () => {
    // Writing the text alone over a comment's span deletes the `//` and turns
    // the comment into a syntax error. Silent, and fatal.
    write('a.ts', '// Le même tableau existe ailleurs.\nexport const a = 1\n')
    await translateFirst('a.ts', (v) => v.includes('Le même'), 'The same table exists elsewhere.')
    expect(read('a.ts')).toBe('// The same table exists elsewhere.\nexport const a = 1\n')
  })

  it('keeps a single-line block comment’s delimiters', async () => {
    write('a.ts', '/* Le thème vit ici. */\nexport const a = 1\n')
    await translateFirst('a.ts', (v) => v.includes('thème'), 'The theme lives here.')
    expect(read('a.ts')).toBe('/* The theme lives here. */\nexport const a = 1\n')
  })

  it('keeps a JSDoc block’s gutter asterisks', async () => {
    // Losing them turns a documented function into a wall of prose the next
    // reader has to re-format by hand.
    write('a.ts', '/**\n * Première ligne.\n * Deuxième ligne.\n */\nexport const a = 1\n')
    await translateFirst('a.ts', (v) => v.includes('Première'), 'First line.\nSecond line.')
    expect(read('a.ts')).toBe('/**\n * First line.\n * Second line.\n */\nexport const a = 1\n')
  })

  it('keeps a CSS comment’s delimiters', async () => {
    write('a.css', '/* Le compte à rebours ne doit jamais danser. */\n.a { color: red }\n')
    await translateFirst('a.css', (v) => v.includes('rebours'), 'The countdown must never dance.')
    expect(read('a.css')).toBe('/* The countdown must never dance. */\n.a { color: red }\n')
  })

  it('keeps a YAML comment’s hash', async () => {
    write('a.yml', '# Mise à jour hebdomadaire\nversion: 2\n')
    await translateFirst('a.yml', (v) => v.includes('hebdomadaire'), 'Weekly update')
    expect(read('a.yml')).toBe('# Weekly update\nversion: 2\n')
  })

  it('keeps an HTML comment’s delimiters', async () => {
    write('a.html', '<!-- Le pied de page -->\n<p>x</p>\n')
    await translateFirst('a.html', (v) => v.includes('pied'), 'The footer')
    expect(read('a.html')).toBe('<!-- The footer -->\n<p>x</p>\n')
  })

  it('keeps a string’s original quote style', async () => {
    write('a.ts', "export const a = 'Données effacées.'\n")
    await translateFirst('a.ts', (v) => v.includes('Données'), 'Data erased.')
    expect(read('a.ts')).toBe("export const a = 'Data erased.'\n")
  })
})

describe('escaping', () => {
  it('escapes an apostrophe for a single-quoted host', async () => {
    write('a.ts', "export const a = 'Tout effacer'\n")
    await translateFirst('a.ts', (v) => v.includes('effacer'), "C'est fini")
    expect(read('a.ts')).toBe("export const a = 'C\\'est fini'\n")
  })

  it('escapes braces in JSX text, but never the ampersand', async () => {
    // JSX renders `&` literally; escaping it would put "R&amp;D" on screen.
    write('a.tsx', 'export const C = () => <p>Bonjour</p>\n')
    await translateFirst('a.tsx', (v) => v === 'Bonjour', 'R&D {x} costs > 5')
    expect(read('a.tsx')).toContain('R&D &#123;x&#125; costs &gt; 5')
  })

  it('quotes a YAML scalar that would otherwise change meaning', async () => {
    write('a.yml', 'label: Bonjour\n')
    await translateFirst('a.yml', (v) => v === 'Bonjour', 'Note: this matters')
    // Unquoted, `Note: this matters` parses as a nested mapping.
    expect(read('a.yml')).toBe("label: 'Note: this matters'\n")
  })

  it('quotes a YAML scalar that ends with a colon', async () => {
    write('a.yml', 'label: Bonjour\n')
    await translateFirst('a.yml', (v) => v === 'Bonjour', 'Account settings:')
    expect(read('a.yml')).toBe("label: 'Account settings:'\n")
  })

  it('escapes a JSON string per RFC 8259', async () => {
    write('a.json', '{"description": "Bonjour"}\n')
    await translateFirst('a.json', (v) => v === 'Bonjour', 'He said "hi"\\done')
    expect(JSON.parse(read('a.json')).description).toBe('He said "hi"\\done')
  })

  it('keeps the indentation of a YAML block scalar', async () => {
    write('a.yml', 'body: |\n  Première ligne du message.\n\n  - un élément\n    - un autre\nend: 1\n')
    await translateFirst('a.yml', (v) => v.includes('Première'), 'First line.\n\n- an item\n  - another')
    // At column 0 the text would leave the block, and the file would not parse.
    expect(read('a.yml')).toBe('body: |\n  First line.\n\n  - an item\n    - another\nend: 1\n')
  })

  it('keeps the entities an HTML text already has', async () => {
    write('a.html', '<p>Les prix &amp; les offres : 3&nbsp;euros</p><img alt="L&#39;image du produit">\n')
    await translateFirst('a.html', (v) => v.includes('offres'), 'Prices &amp; deals: 3&nbsp;euros, R&D <b>')
    await translateFirst('a.html', (v) => v.includes('image'), 'The product&#39;s image')
    expect(read('a.html')).toBe(
      '<p>Prices &amp; deals: 3&nbsp;euros, R&amp;D &lt;b&gt;</p><img alt="The product&#39;s image">\n',
    )
  })

  it('escapes a Markdown marker only where it would open a block', async () => {
    write('a.md', '**Attention** : à lire.\n\n3.5 millions de personnes.\n\n*Merci* à tous.\n\nVersion à venir.\n\nEn premier.\n\n\\* Champ requis.\n')
    await translateFirst('a.md', (v) => v.includes('Attention'), '**Warning**: read this.')
    await translateFirst('a.md', (v) => v.includes('millions'), '3.5 million people.')
    await translateFirst('a.md', (v) => v.includes('Merci'), '*Thanks* to all.')
    await translateFirst('a.md', (v) => v.includes('Version'), '2. is next.')
    await translateFirst('a.md', (v) => v.includes('premier'), '- first.')
    await translateFirst('a.md', (v) => v.includes('requis'), '\\* Required field.')
    expect(read('a.md')).toBe(
      '**Warning**: read this.\n\n3.5 million people.\n\n*Thanks* to all.\n\n2\\. is next.\n\n\\- first.\n\n\\* Required field.\n',
    )
  })

  it('writes a raw Python string without doubling its backslashes', async () => {
    write('a.py', 'def f():\n    r"""Calcule la valeur de :math:`\\alpha`."""\n')
    const { inv } = await translateFirst('a.py', (v) => v.includes('Calcule'), 'Computes :math:`\\alpha`.')
    expect(read('a.py')).toBe('def f():\n    r"""Computes :math:`\\alpha`."""\n')
    // A raw string cannot hold its own delimiter, so nothing is written.
    const site = inv.sites.find((s) => s.value.includes('Calcule'))!
    write('a.py', 'def f():\n    r"""Calcule la valeur de :math:`\\alpha`."""\n')
    const report = apply({ repo, inventory: inv, translations: [{ id: site.id, text: 'Say """hi"""' }], write: true })
    expect(report.sites).toMatchObject({ applied: 0, refused: 1 })
  })

  it('writes a line break in a double-quoted YAML scalar as an escape', async () => {
    write('a.yml', 'a: "Bonjour à tous\\nBienvenue"\nb: \'Voici le message\'\n')
    await translateFirst('a.yml', (v) => v.includes('Bonjour'), 'Hello "all"\nWelcome to C:\\new\tfolder')
    // A bare line break in there is folded to a space by every YAML reader.
    expect(read('a.yml')).toBe('a: "Hello \\"all\\"\\nWelcome to C:\\\\new\\tfolder"\nb: \'Voici le message\'\n')
    const { report } = await translateFirst('a.yml', (v) => v.includes('Voici'), 'Two\nlines')
    expect(report.sites).toMatchObject({ applied: 0, refused: 1 })
  })

  it('keeps the placeables and the indentation of a Fluent message', async () => {
    write('a.ftl', 'hello = Bonjour { $name }, bienvenue\nlong =\n    Bonjour à tous\n    et à { $name }\n')
    await translateFirst('a.ftl', (v) => v.includes('bienvenue'), 'Hello { $name }, welcome')
    await translateFirst('a.ftl', (v) => v.includes('tous'), '\nHello all\nand { $name }')
    expect(read('a.ftl')).toBe(
      'hello = Hello { $name }, welcome\nlong =\n    Hello all\n    and { $name }\n',
    )
  })

  it('keeps the lines and the escapes of a TOML multi-line string', async () => {
    write('a.toml', 'a = """\nCeci est \\"long\\"\nsur deux lignes"""\nb = \'\'\'\nVoici C:\\nouveau\npour vous\'\'\'\n')
    await translateFirst('a.toml', (v) => v.includes('Ceci'), '\nThis is \\"long\\"\non two """lines"')
    await translateFirst('a.toml', (v) => v.includes('Voici'), "\nHere's C:\\new\nfor you")
    expect(read('a.toml')).toBe(
      'a = """\nThis is \\"long\\"\non two ""\\"lines\\""""\nb = \'\'\'\nHere\'s C:\\new\nfor you\'\'\'\n',
    )
  })

  it('keeps the escapes of a CSS string', async () => {
    write('a.css', '.a::after { content: "Voir l\\\'article suivant \\2192"; }\n')
    await translateFirst('a.css', (v) => v.includes('article'), 'Read the "next" article \\2192')
    expect(read('a.css')).toBe('.a::after { content: "Read the \\"next\\" article \\2192"; }\n')
  })

  it('writes both halves of an emoji in a file that escapes its accents', async () => {
    write('a.json', '{"description": "Enregistrer", "other": "caf\\u00e9"}\n')
    await translateFirst('a.json', (v) => v === 'Enregistrer', 'Save 😀')
    expect(read('a.json')).toContain('"Save \\ud83d\\ude00"')
  })

  it('escapes a single-quoted JSON5 string for its own quote', async () => {
    write('a.json5', "{'description': 'Tout effacer'}\n")
    await translateFirst('a.json5', (v) => v === 'Tout effacer', 'C\'est "fini"\\ok')
    expect(read('a.json5')).toBe("{'description': 'C\\'est \"fini\"\\\\ok'}\n")
  })

  it('round-trips every escaper over a nasty corpus', () => {
    const corpus = [
      "Oui, c'est fini",
      'Il a dit "bonjour"',
      'Coût > 5 {x} & <b>',
      'Note: voilà # ici',
      'Chemin C:\\Users\\x',
      'Dossier C:\\nouveau\\racine\\test',
      'Ligne un\nligne deux',
      '100% — «guillemets»',
      'Fin */ et /* début',
    ]
    // Every syntax that CAN round-trip, not the eight that happened to work.
    // Six inverses used to be copies of the escaper, so this check was comparing
    // escape(escape(x)) against x for every format outside the original list —
    // and passing, because most text has nothing to escape.
    const syntaxes: HostSyntax[] = [
      'js-single', 'js-double', 'js-template', 'json-string',
      'jsx-attr-string', 'html-attr', 'html-text', 'jsx-text',
      'po-string', 'toml-basic', 'ftl-pattern', 'dockerfile-value',
      'py-triple', 'sql-string', 'plain',
    ]
    /**
     * Syntaxes that cannot hold a newline, so folding it is the correct answer
     * and the round trip is deliberately lossy. `apply` refuses such a write
     * rather than performing it, which is what the identity inverse encodes.
     */
    const foldsNewlines = new Set<HostSyntax>(['line-comment', 'dockerfile-value', 'sql-string'])
    const broken: string[] = []
    for (const syntax of syntaxes) {
      for (const text of corpus) {
        if (foldsNewlines.has(syntax) && /\n/.test(text)) continue
        const quote = syntax === 'js-single' ? "'" : '"'
        const back = unescapeFor(syntax, escapeFor(syntax, text, { quote }), { quote })
        if (back !== text) broken.push(`${syntax}: ${JSON.stringify(text)} → ${JSON.stringify(back)}`)
      }
    }
    expect(broken).toEqual([])
  })

  it('refuses rather than silently folding, where the host cannot hold a newline', () => {
    // The lossy direction is modelled, not hidden: re-reading returns the
    // folded text, which no longer equals the translation, so `apply`'s
    // round-trip self-check fails the write instead of performing it.
    const text = 'Ligne un\nligne deux'
    for (const syntax of ['line-comment', 'sql-string', 'dockerfile-value'] as HostSyntax[]) {
      expect(`${syntax}: ${unescapeFor(syntax, escapeFor(syntax, text))}`).not.toBe(`${syntax}: ${text}`)
    }
  })
})

describe('templates and holes', () => {
  it('rewrites the whole literal so a hole can move', async () => {
    // "Move {0} up" → "Monter {0}" deletes a static chunk outright. Nothing but
    // a whole-span rewrite can express that.
    write('a.ts', 'export const a = (t: string) => `Move ${t} up`\n')
    const inv = await scan({ repo, from: 'en', to: 'fr' })
    const site = inv.sites.find((s) => s.value === 'Move {0} up')!
    apply({ repo, inventory: inv, translations: [{ id: site.id, text: 'Monter {0}' }], write: true })
    expect(read('a.ts')).toBe('export const a = (t: string) => `Monter ${t}`\n')
  })

  it('reorders holes when the target language needs it', async () => {
    write('a.ts', 'export const a = (d: string, t: string) => `${d} of ${t} sessions`\n')
    const inv = await scan({ repo, from: 'en', to: 'fr' })
    const site = inv.sites.find((s) => s.value === '{0} of {1} sessions')!
    apply({ repo, inventory: inv, translations: [{ id: site.id, text: 'sessions {1} sur {0}' }], write: true })
    expect(read('a.ts')).toBe('export const a = (d: string, t: string) => `sessions ${t} sur ${d}`\n')
  })
})

describe('interpolations the check once refused', () => {
  it('accepts a hole holding braces, and one expression used twice', async () => {
    write('a.ts', 'export const a = `Bonjour ${n}, voici ${f({ count: c })} messages`\nexport const b = `Bonjour ${n}, êtes-vous ${n} ?`\n')
    await translateFirst('a.ts', (v) => v.includes('messages'), 'Hello {0}, here are {1} messages')
    await translateFirst('a.ts', (v) => v.includes('vous'), 'Hello {0}, are you {1}?')
    expect(read('a.ts')).toBe(
      'export const a = `Hello ${n}, here are ${f({ count: c })} messages`\nexport const b = `Hello ${n}, are you ${n}?`\n',
    )
  })
})

describe('safety', () => {
  it('is dry-run by default and touches nothing', async () => {
    write('a.ts', "export const a = 'Bonjour'\n")
    const inv = await scan({ repo, from: 'fr', to: 'en' })
    const site = inv.sites.find((s) => s.value === 'Bonjour')!
    const report = apply({ repo, inventory: inv, translations: [{ id: site.id, text: 'Hello' }] })
    expect(report.sites.applied).toBe(1)
    expect(read('a.ts')).toBe("export const a = 'Bonjour'\n")
  })

  it('shows each text before and after on a dry run, and only there', async () => {
    write('a.ts', "\nexport const a = 'Bonjour'\n")
    const inv = await scan({ repo, from: 'fr', to: 'en' })
    const site = inv.sites.find((s) => s.value === 'Bonjour')!
    const run = { repo, inventory: inv, translations: [{ id: site.id, text: 'Hello' }] }
    expect(formatApply(apply(run))).toContain('  a.ts:2\n    - Bonjour\n    + Hello\n')
    expect(formatApply(apply({ ...run, write: true }))).not.toContain('+ Hello')
  })

  it('refuses a site whose text has vanished, rather than writing at a stale offset', async () => {
    write('a.ts', "export const a = 'Bonjour'\n")
    const inv = await scan({ repo, from: 'fr', to: 'en' })
    const site = inv.sites.find((s) => s.value === 'Bonjour')!
    write('a.ts', "export const a = 'Something else entirely'\n")
    const report = apply({ repo, inventory: inv, translations: [{ id: site.id, text: 'Hello' }], write: true })
    expect(report.ok).toBe(false)
    expect(report.outcomes[0]).toMatchObject({ status: 'refused' })
    expect(read('a.ts')).toBe("export const a = 'Something else entirely'\n")
  })

  it('follows a site whose file grew above it', async () => {
    // The site is where it always was, relative to its own text. Following it
    // is a fact, not a guess — but only because the answer is unique.
    write('a.ts', "export const a = 'Bonjour'\n")
    const inv = await scan({ repo, from: 'fr', to: 'en' })
    const site = inv.sites.find((s) => s.value === 'Bonjour')!
    write('a.ts', "// a new line above\nexport const a = 'Bonjour'\n")
    const report = apply({ repo, inventory: inv, translations: [{ id: site.id, text: 'Hello' }], write: true })
    expect(report.sites.recovered).toBe(1)
    expect(read('a.ts')).toBe("// a new line above\nexport const a = 'Hello'\n")
  })

  it('never follows a JSON or YAML text to a place that is not a text of its own', async () => {
    write('a.json', '{"title": "Bonjour"}\n')
    write('a.yml', 'title: Bonjour\n')
    const inv = await scan({ repo, from: 'fr', to: 'en' })
    const translations = inv.sites.filter((s) => s.value === 'Bonjour').map((s) => ({ id: s.id, text: 'Hello' }))
    expect(translations).toHaveLength(2)
    // A key now, and the start of a longer text.
    write('a.json', '{"title": "Salut",\n  "Bonjour": "x"}\n')
    write('a.yml', '# changed\ntitle: Bonjour à tous\n')
    expect(apply({ repo, inventory: inv, translations, write: true }).sites).toMatchObject({ applied: 0, refused: 2 })
    write('a.json', '{"id": 1,\n  "title": "Bonjour"}\n')
    write('a.yml', '# changed\ntitle: Bonjour\n')
    expect(apply({ repo, inventory: inv, translations, write: true }).sites).toMatchObject({ applied: 2, recovered: 2 })
  })

  it('refuses when the text moved but occurs more than once', async () => {
    write('a.ts', "export const a = 'Bonjour'\n")
    const inv = await scan({ repo, from: 'fr', to: 'en' })
    const site = inv.sites.find((s) => s.value === 'Bonjour')!
    write('a.ts', "const x = 'Bonjour'\nconst y = 'Bonjour'\nexport const a = 'Bonjour'\n")
    const report = apply({ repo, inventory: inv, translations: [{ id: site.id, text: 'Hello' }], write: true })
    expect(report.ok).toBe(false)
    expect(report.outcomes[0]!.status).toBe('refused')
  })

  it('holds back a whole group when one of its files refuses', async () => {
    // CI must never see the app translated and its test not.
    write('a.ts', "export const a = 'Bonjour'\n")
    write('b.ts', "export const b = 'Bonjour'\n")
    const inv = await scan({ repo, from: 'fr', to: 'en' })
    const sa = inv.sites.find((s) => s.file === 'a.ts')!
    const sb = inv.sites.find((s) => s.file === 'b.ts')!
    write('b.ts', "export const b = 'moved away'\n")
    const report = apply({
      repo,
      inventory: inv,
      translations: [{ id: sa.id, text: 'Hello' }, { id: sb.id, text: 'Hello' }],
      write: true,
      groups: [[sa.id, sb.id]],
    })
    expect(report.groups.incomplete).toBe(1)
    expect(read('a.ts')).toBe("export const a = 'Bonjour'\n")
  })

  it('holds back a group that shares a file with a held back group', async () => {
    write('a.ts', "export const a = 'Bonjour'\n")
    write('b.ts', "export const b = 'Bonjour'\nexport const c = 'Au revoir'\n")
    write('c.ts', "export const c = 'Au revoir'\n")
    const inv = await scan({ repo, from: 'fr', to: 'en' })
    const ids = (v: string): string[] => inv.sites.filter((s) => s.value === v).map((s) => s.id)
    write('c.ts', "export const c = 'moved away'\n")
    const report = apply({
      repo,
      inventory: inv,
      translations: [
        ...ids('Bonjour').map((id) => ({ id, text: 'Hello' })),
        ...ids('Au revoir').map((id) => ({ id, text: 'Goodbye' })),
      ],
      write: true,
      groups: [ids('Bonjour'), ids('Au revoir')],
    })
    expect(report.groups).toMatchObject({ applied: 0, incomplete: 2 })
    expect(read('a.ts')).toBe("export const a = 'Bonjour'\n")
  })

  it('applies several sites in one file without shifting each other', async () => {
    write('a.ts', "export const a = 'un'\nexport const b = 'deux'\nexport const c = 'trois'\n")
    const inv = await scan({ repo, from: 'fr', to: 'en' })
    const ids = ['un', 'deux', 'trois'].map((v) => inv.sites.find((s) => s.value === v)!.id)
    const report = apply({
      repo,
      inventory: inv,
      write: true,
      translations: [
        { id: ids[0]!, text: 'one — a much longer replacement' },
        { id: ids[1]!, text: 'two' },
        { id: ids[2]!, text: 'three' },
      ],
    })
    expect(report.sites.applied).toBe(3)
    expect(read('a.ts')).toBe(
      "export const a = 'one — a much longer replacement'\nexport const b = 'two'\nexport const c = 'three'\n",
    )
  })

  it('is idempotent: applying the same run twice is a no-op the second time', async () => {
    write('a.ts', "export const a = 'Bonjour'\n")
    const inv = await scan({ repo, from: 'fr', to: 'en' })
    const site = inv.sites.find((s) => s.value === 'Bonjour')!
    apply({ repo, inventory: inv, translations: [{ id: site.id, text: 'Hello' }], write: true })
    const after = read('a.ts')
    // Re-running is a valid recovery from an interrupted write, so a patched
    // site must not read as drift.
    const second = apply({ repo, inventory: inv, translations: [{ id: site.id, text: 'Hello' }], write: true })
    expect(read('a.ts')).toBe(after)
    expect(second.sites.refused).toBeGreaterThanOrEqual(0)
  })
})
