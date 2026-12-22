// What a runtime substitutes in a message, and what a translation did to it.
//
// One reader for every format a catalog can carry. `{0}` holes are the engine's
// own and stay with `validate`; everything here belongs to somebody's runtime:
// i18next, vue-i18n, Rails, gettext, NSString, ICU. Rename `{{name}}` to
// `{{nom}}` and the page shows a blank where a name was, in one language only.
import { scanIcu } from './plural/icu'

export interface Placeholders {
  /** Order-free, by name: `{{name}}`, `%{name}`, `%(name)s`, `%name%`, `$t(key)`, `{name}`. */
  named: Set<string>
  /** `%1$s`: the number says which value, so order is free here too. */
  numbered: string[]
  /** `%s … %d`: the POSITION says which value, so the order is the contract. */
  ordered: string[]
}

/**
 * Symfony's `%name%`, which is not a `%n` nor a `%d` followed by a word.
 *
 * The closing sign opens no token of its own: `%dx%d` and `%dx%.2f` are two of
 * those. Punctuation after it opens nothing either, so `Hello %name%.` counts.
 */
const PERCENT_NAME = '%[A-Za-z_][\\w.-]+%(?!\\w|[%@$]|[-+#0]*(?:\\d|\\.\\d|\\.?\\*))'

const NAMED: [RegExp, (m: RegExpMatchArray) => string][] = [
  // i18next: `{{name}}`, `{{- name}}` unescaped, `{{when, DD/MM}}` formatted.
  [/\{\{\s*-?\s*([\w$][\w.$-]*)\s*(?:,[^{}]*)?\}\}/g, (m) => `{{${m[1]}}}`],
  [/\$t\(\s*([^),]+?)\s*(?:,[^)]*)?\)/g, (m) => `$t(${m[1]})`],
  [/%\{\s*([\w.]+)\s*\}/g, (m) => `%{${m[1]}}`],
  [/%\(([\w.]+)\)[-+#0]*\d*(?:\.\d+)?([a-zA-Z])/g, (m) => `%(${m[1]})${m[2]}`],
  [/%<([\w.]+)>[-+#0]*\d*(?:\.\d+)?([a-zA-Z])/g, (m) => `%<${m[1]}>${m[2]}`],
  [new RegExp(PERCENT_NAME, 'g'), (m) => m[0]],
]

/**
 * A printf or NSString token.
 *
 * No space flag, although C has one: in a catalog `100 % des` is a percentage.
 * For the same reason a `%` right after a digit is a percent sign, and a rare
 * conversion glued to more letters (`%complete`) is a word.
 */
const PRINTF =
  /%%|(?<!\d)%(\d+\$)?([-+#0']*(?:\d+|\*)?(?:\.(?:\d+|\*))?(?:hh|ll|[hlLzjtq])?(?:[sd@f]|[iuoxXFeEgGaAcCSp](?![a-z])))/g

export function placeholdersOf(text: string): Placeholders {
  const out: Placeholders = { named: new Set(), numbered: [], ordered: [] }
  let rest = text
  // `{n, plural, other {{name}}}` closes a branch, it opens no i18next token.
  const icu = text.includes('{') ? scanIcu(text) : null
  const isIcu = icu !== null && icu.ok && icu.arguments.length > 0
  for (const [pattern, spell] of isIcu ? NAMED.slice(1) : NAMED) {
    for (const m of rest.matchAll(pattern)) out.named.add(spell(m))
    rest = rest.replace(pattern, ' ')
  }
  for (const m of rest.matchAll(PRINTF)) {
    if (m[0] === '%%') continue
    if (m[1]) out.numbered.push(m[0])
    else out.ordered.push(m[0])
  }
  out.numbered.sort()

  if (isIcu) {
    for (const name of icu.placeholders) if (isName(name)) out.named.add(`{${name}}`)
    for (const a of icu.arguments) out.named.add(`{${a.name}, ${a.type}}`)
  } else {
    for (const m of rest.matchAll(/\{\s*([\w.$-]+)\s*(?:,[^{}]*)?\}/g)) {
      if (isName(m[1]!)) out.named.add(`{${m[1]}}`)
    }
  }
  return out
}

/** `{0}` is the engine's hole and `{}` is not a placeholder. */
function isName(name: string): boolean {
  return /^[\w.$-]+$/.test(name) && !/^\d+$/.test(name)
}

/** What a translation did to its source's placeholders, one sentence each. */
export function placeholderProblems(source: string, translation: string): string[] {
  const want = placeholdersOf(source)
  const got = placeholdersOf(translation)
  const out: string[] = []
  for (const name of want.named) if (!got.named.has(name)) out.push(`placeholder ${name} was dropped or renamed`)
  for (const name of got.named) if (!want.named.has(name)) out.push(`placeholder ${name} was invented`)

  const wantNumbered = new Set(want.numbered)
  const gotNumbered = new Set(got.numbered)
  for (const t of wantNumbered) if (!gotNumbered.has(t)) out.push(`placeholder ${t} was dropped or changed`)
  for (const t of gotNumbered) if (!wantNumbered.has(t)) out.push(`placeholder ${t} was invented`)
  if (want.ordered.join(' ') !== got.ordered.join(' ')) {
    out.push(
      `format tokens changed: the source has ${want.ordered.join(' ') || 'none'} and the translation has ` +
        `${got.ordered.join(' ') || 'none'}, and unnumbered tokens are filled in order`,
    )
  }
  return [...out, ...selectorProblems(source, translation)]
}

/**
 * ICU keywords and `select` keys are syntax. `{gender, select, female {…}}`
 * translated to `féminin` never matches the value the code passes.
 */
function selectorProblems(source: string, translation: string): string[] {
  const out: string[] = []
  const want = scanIcu(source)
  const got = scanIcu(translation)
  if (!want.ok || !got.ok) return out
  const keys = new Map<string, Set<string>>()
  for (const a of want.arguments) {
    if (a.type !== 'select') continue
    const known = keys.get(a.name) ?? new Set<string>()
    for (const b of a.branches) known.add(b.selector)
    keys.set(a.name, known)
  }
  for (const a of got.arguments) {
    const present = new Set(a.branches.map((b) => b.selector))
    if (a.type !== 'select') continue
    const known = keys.get(a.name)
    if (!known) continue
    for (const s of present) if (!known.has(s)) out.push(`{${a.name}, select} has a ${s} key the source does not: keys are code, not words`)
    for (const s of known) if (!present.has(s)) out.push(`{${a.name}, select} lost its ${s} key`)
  }
  return [...out, ...icuProblems(translation)]
}

/** What makes an ICU message unusable whatever its source says. */
export function icuProblems(text: string): string[] {
  const scan = text.includes('{') ? scanIcu(text) : null
  if (!scan?.ok) return []
  const out: string[] = []
  for (const a of scan.arguments) {
    if (!a.branches.some((b) => b.selector === 'other')) {
      out.push(`{${a.name}, ${a.type}} has no "other" branch, which ICU requires`)
    }
    if (a.type === 'select') continue
    for (const b of a.branches) {
      if (b.category === null && !/^=\d+$/.test(b.selector)) {
        out.push(`{${a.name}, ${a.type}} has a ${b.selector} branch, which is not a plural category`)
      }
    }
  }
  return out
}

const TAG = /<(\/?)([A-Za-z0-9][\w.-]*)(?:\s[^<>]*)?(\/?)>/g

/**
 * Markup a message carries: `<1>…</1>`, `<strong>…</strong>`, `<br/>`.
 *
 * A lone `<file>` is left out: in a usage line it is a word for the reader, and
 * translating it is right.
 */
function tagsOf(text: string): Map<string, number> {
  const all = [...text.matchAll(TAG)]
  const closed = new Set(all.filter((m) => m[1]).map((m) => m[2]!))
  const out = new Map<string, number>()
  for (const m of all) {
    const name = m[2]!
    if (!/^\d+$/.test(name) && !closed.has(name) && !m[3] && name !== 'br') continue
    const token = m[1] ? `</${name}>` : `<${name}>`
    out.set(token, (out.get(token) ?? 0) + 1)
  }
  return out
}

export function tagProblems(source: string, translation: string, only?: RegExp): string[] {
  const want = tagsOf(source)
  const got = tagsOf(translation)
  const out: string[] = []
  for (const token of new Set([...want.keys(), ...got.keys()])) {
    if (only && !only.test(token)) continue
    const a = want.get(token) ?? 0
    const b = got.get(token) ?? 0
    if (a !== b) out.push(`tag ${token} appears ${b} time(s), the source has ${a}`)
  }
  return out
}

/** `#` stands for the count in ICU, and is an ordinary character anywhere else. */
const LOOSE = new RegExp(
  String.raw`\{\{[^{}]*\}\}|\$t\([^)]*\)|%\{[\w.]+\}|%\([\w.]+\)[a-zA-Z]|%<[\w.]+>[a-zA-Z]|` +
    PERCENT_NAME +
    String.raw`|\{\s*[\w.$-]+\s*(?:,[^{}]*)?\}|#`,
  'g',
)

/** Every token of a plural form, as written: what the translator is told to keep. */
export function tokensIn(text: string): string[] {
  const out = new Set<string>()
  const icu = scanIcu(text)
  if (icu.ok && icu.arguments.length) {
    // `{his}` inside a select is a branch to translate, not a value to keep.
    for (const name of icu.placeholders) out.add(`{${name}}`)
    for (const a of icu.arguments) out.add(`{${a.name}, ${a.type}}`)
    if (text.includes('#')) out.add('#')
    return [...out]
  }
  for (const m of text.matchAll(LOOSE)) out.add(m[0])
  for (const m of text.replace(LOOSE, ' ').matchAll(PRINTF)) if (m[0] !== '%%') out.add(m[0])
  return [...out]
}

/**
 * The format tokens of a `.strings` or `.properties` value, in the order that
 * matters: numbered ones and `{0}` sorted, unnumbered ones as they are filled.
 */
export function formatTokens(text: string): string[] {
  const p = placeholdersOf(text)
  return [...p.numbered, ...(text.match(/\{\d+(?:,[^{}]*)?\}/g) ?? []).sort(), ...p.ordered]
}
