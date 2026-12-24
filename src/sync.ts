// sync: keep locale catalogs in step.
//
// The hard part is STALENESS, and catalogs do not record it. A target value
// tells you what it says, never whether the source has moved since someone
// wrote it. So a sidecar records a hash of each source value at the moment a
// translation was accepted — never a mutation of the user's own files.
//
// The honest consequence: the first run has no baseline. It can report what is
// present and what is missing, and it says plainly that it cannot yet report
// what is stale. No heuristic is offered, because none is sound.
import { existsSync, readFileSync } from 'node:fs'
import { sha256 } from './identity'
import type { Inventory, Site } from './types'
import { catalogIndex, catalogKey, localeLanguage, sameLocale } from './locale'
import { icuProblems, placeholdersOf, tagProblems } from './placeholders'
import { categoriesFor, renderedArguments, splitPluralKey, type Category } from './plural'
import { isCognate } from './lang/detect'
import { compileGlobs } from './glob'

export type DiffClass =
  | 'missing'
  | 'stale'
  | 'orphan'
  | 'untranslated'
  | 'identical-ok'
  | 'arity-mismatch'
  /** The locale is short of a plural form its own rules select. */
  | 'plural-incomplete'
  | 'ok'

export interface KeyState {
  srcHash: string
  locales: Record<string, { tgtHash: string; srcHashAtTranslation: string }>
}

export interface CatalogState {
  schemaVersion: 1
  sourceLocale: string
  keys: Record<string, KeyState>
}

export interface SyncFinding {
  key: string
  locale: string
  class: DiffClass
  source: string
  target?: string
  detail?: string
}

export interface SyncReport {
  sourceLocale: string
  locales: string[]
  totals: { keys: number }
  byLocale: Record<string, Record<DiffClass, number>>
  findings: SyncFinding[]
  /** True when no prior state existed, so staleness could not be computed. */
  baselineOnly: boolean
  /** Why nothing could be compared, when nothing was. */
  problem?: string
  /** Nothing is broken as it stands. `complete` says whether anything is behind. */
  ok: boolean
  /** Every source key has a current translation in every locale. */
  complete: boolean
  /** What the next run needs to know what moved. Written by the caller. */
  state: CatalogState
}

export interface SyncOptions {
  repo: string
  inventory: Inventory
  sourceLocale?: string
  statePath?: string
  /** Compare only the catalogs this glob matches. */
  catalog?: string
}

/** One locale's messages: catalog template, then key. */
type Messages = Map<string, Map<string, Site>>

export function sync(opts: SyncOptions): SyncReport {
  const state = readState(opts.statePath)
  const baselineOnly = state === null

  const { byLocale, unnamed } = readCatalogs(opts)
  const sourceLocale = pickSource(opts, byLocale, unnamed.size > 0)
  // Android keeps its default language in `res/values/`, Java in
  // `messages.properties`: neither names a locale.
  if (unnamed.size && !byLocale.has(sourceLocale)) byLocale.set(sourceLocale, unnamed)

  const sourceCatalogs: Messages = byLocale.get(sourceLocale) ?? new Map()
  const targets = [...byLocale.keys()].filter((l) => l !== sourceLocale).sort()
  // A key is only a name inside its own file: `en/common.json` and
  // `en/errors.json` can both have a `/title`, and merging them hides whichever
  // one a translation is missing.
  const manyCatalogs = sourceCatalogs.size > 1
  const source = flatten(sourceCatalogs, manyCatalogs)
  const nextState: CatalogState = { schemaVersion: 1, sourceLocale, keys: {} }
  // The record names the file whatever the number of files, or the day a second
  // one is added every key has a new name and what was stale is forgotten.
  const names = new Map<Site, string>()
  const former = new Map<string, string>()
  for (const [name, site] of flatten(sourceCatalogs, true)) {
    names.set(site, name)
    if (site.formerKey) former.set(name, `${name.slice(0, name.indexOf('#'))}#${catalogKey(site.formerKey, sourceLocale)}`)
    nextState.keys[name] = { srcHash: hash(site.value), locales: {} }
  }

  // A translation answers to the source it was written from, so the record moves
  // only when the translation does.
  const moved = (key: string, locale: string, from: string, to: string): boolean => {
    const srcHash = hash(from)
    const tgtHash = hash(to)
    const recorded = (k: string) => state?.keys[k] ?? state?.keys[k.slice(k.indexOf('#') + 1)]
    const record = (recorded(key) ?? recorded(former.get(key) ?? key))?.locales[locale]
    const answersTo = record?.tgtHash === tgtHash ? record.srcHashAtTranslation : srcHash
    const entry = (nextState.keys[key] ??= { srcHash, locales: {} })
    entry.locales[locale] = { tgtHash, srcHashAtTranslation: answersTo }
    return answersTo !== srcHash
  }

  const findings: SyncFinding[] = []
  const counts: SyncReport['byLocale'] = {}

  // Plural forms are compared as FAMILIES, never key by key. Comparing them one
  // key at a time is not merely noisy, it is backwards: Russian's `_few` and
  // `_many` have no English counterpart, so every one of them reads as an
  // orphan — while the case that actually matters, a Russian catalog with no
  // `_few` at all, produces no finding, because English never had one to miss.
  for (const locale of targets) {
    // Two locales can be laid out differently. With no file in common there is
    // no file to compare by, so keys are compared across the whole locale.
    const catalogs = byLocale.get(locale)!
    const aligned = [...catalogs.keys()].some((t) => sourceCatalogs.has(t))
    const source = flatten(sourceCatalogs, manyCatalogs && aligned)
    const sourceFamilies = familiesOf(source)
    const target = flatten(catalogs, manyCatalogs && aligned)
    const tally: Record<DiffClass, number> = {
      missing: 0, stale: 0, orphan: 0, untranslated: 0, 'identical-ok': 0,
      'arity-mismatch': 0, 'plural-incomplete': 0, ok: 0,
    }

    const targetFamilies = familiesOf(target)
    const required = categoriesFor(locale)
    for (const [base, src] of sourceFamilies) {
      const have = targetFamilies.get(base)
      if (!have) {
        tally.missing++
        findings.push({
          key: base,
          locale,
          class: 'missing',
          source: [...src.values()][0]?.value ?? '',
          detail: `the whole plural family is absent; ${locale} selects ${required?.join(', ') ?? '?'}`,
        })
        continue
      }
      const stale = moved(`${pluralKey(names.get([...src.values()][0]!)!)!.base} (plural)`, locale, formsText(src), formsText(have))
      const absent = (required ?? []).filter((c) => !have.has(c))
      if (absent.length) {
        tally['plural-incomplete']++
        findings.push({
          key: base,
          locale,
          class: 'plural-incomplete',
          source: [...src.values()][0]?.value ?? '',
          detail:
            `no ${absent.join(' or ')} form, and ${locale} selects ${required!.join(', ')} — ` +
            `the runtime falls back for the numbers those forms cover`,
        })
        continue
      }
      const empty = (required ?? []).filter((c) => !have.get(c)!.value.trim())
      if (empty.length) {
        tally.missing++
        findings.push({
          key: base, locale, class: 'missing', source: [...src.values()][0]?.value ?? '',
          detail: `the ${empty.join(' and ')} form is there and its value is empty`,
        })
        continue
      }
      const lost = familyProblem(src, have)
      if (lost) {
        tally['arity-mismatch']++
        findings.push({
          key: base,
          locale,
          class: 'arity-mismatch',
          source: [...src.values()][0]?.value ?? '',
          target: [...have.values()][0]?.value ?? '',
          detail: lost,
        })
        continue
      }
      if (stale) {
        tally.stale++
        findings.push({
          key: base,
          locale,
          class: 'stale',
          source: [...src.values()][0]?.value ?? '',
          detail: 'a source form changed after these were translated — revise rather than retranslate',
        })
        continue
      }
      tally.ok++
    }

    for (const [key, srcSite] of source) {
      if (pluralKey(key)) continue
      const tgtSite = target.get(key)
      if (!tgtSite) {
        tally.missing++
        findings.push({ key, locale, class: 'missing', source: srcSite.value })
        continue
      }
      if (!tgtSite.value.trim() && srcSite.value.trim()) {
        tally.missing++
        findings.push({
          key, locale, class: 'missing', source: srcSite.value, target: tgtSite.value,
          detail: 'the key is there and its value is empty',
        })
        continue
      }

      // A locale that lost a placeholder is a runtime bug already living in the
      // repository, and it is usually the most valuable thing sync reports.
      const stale = moved(names.get(srcSite)!, locale, srcSite.value, tgtSite.value)
      const broken = messageProblem(srcSite.value, tgtSite.value)
      if (broken) {
        tally['arity-mismatch']++
        findings.push({
          key, locale, class: 'arity-mismatch', source: srcSite.value, target: tgtSite.value, detail: broken,
        })
        continue
      }

      if (stale) {
        tally.stale++
        findings.push({
          key,
          locale,
          class: 'stale',
          source: srcSite.value,
          target: tgtSite.value,
          detail: 'the source changed after this was translated — revise rather than retranslate',
        })
        continue
      }

      if (tgtSite.value === srcSite.value && /\p{L}{2,}/u.test(srcSite.value)) {
        // Identical is correct for a cognate or a product name, and suspect
        // otherwise. Reporting all of them as untranslated is how a sync report
        // becomes noise.
        if (mayBeIdentical(tgtSite, sourceLocale, locale)) {
          tally['identical-ok']++
        } else {
          tally.untranslated++
          findings.push({ key, locale, class: 'untranslated', source: srcSite.value, target: tgtSite.value })
        }
        continue
      }

      tally.ok++
    }

    for (const key of target.keys()) {
      if (source.has(key)) continue
      // A form this locale requires is not an orphan just because the source
      // language has no equivalent. Russian needs `few`; English does not have
      // one to be missing.
      const plural = pluralKey(key)
      if (plural && sourceFamilies.has(plural.base)) continue
      tally.orphan++
      findings.push({
        key,
        locale,
        class: 'orphan',
        source: '',
        detail: 'absent from the source catalog; it may still be referenced dynamically, so it is reported and never pruned',
      })
    }

    counts[locale] = tally
  }

  // Both failing classes describe a catalog that is broken as it stands, rather
  // than one that is merely behind.
  const broken = findings.filter(
    (f) => f.class === 'arity-mismatch' || f.class === 'plural-incomplete',
  ).length
  const problem = source.size === 0
    ? `no catalog found for the source locale ${sourceLocale}` +
      (targets.length ? `; found ${targets.join(', ')} — name the source with --source-locale` : '')
    : targets.length === 0
      ? `only ${sourceLocale} has a catalog, so there is nothing to compare it with`
      : undefined
  return {
    sourceLocale,
    locales: targets,
    totals: { keys: source.size },
    byLocale: counts,
    findings: sortFindings(findings),
    baselineOnly,
    ...(problem ? { problem } : {}),
    ok: broken === 0 && source.size > 0,
    complete: !problem && !findings.some((f) => f.class !== 'orphan'),
    state: nextState,
  }
}

/** Group every catalog site by locale, then by file, then by key. */
function readCatalogs(opts: SyncOptions): { byLocale: Map<string, Messages>; unnamed: Messages } {
  const byLocale = new Map<string, Messages>()
  const unnamed: Messages = new Map()
  const wanted = opts.catalog ? compileGlobs([opts.catalog]) : null
  const index = catalogIndex([
    ...opts.inventory.sites.map((s) => s.file),
    ...opts.inventory.census.map((c) => c.file),
  ])
  for (const site of opts.inventory.sites) {
    if (site.kind === 'key') continue
    if (wanted && !wanted(site.file)) continue
    const at = index.of(site.file)
    // `values-night/` overrides a few entries: no locale owes it a translation.
    const byDefault = at ? null : index.defaultOf(site.file)
    if (!at && (!byDefault || byDefault.variant)) continue
    const template = at ? at.template : byDefault!.template
    let locale = unnamed
    if (at) {
      if (!byLocale.has(at.locale)) byLocale.set(at.locale, new Map())
      locale = byLocale.get(at.locale)!
    }
    if (!locale.has(template)) locale.set(template, new Map())
    locale.get(template)!.set(catalogKey(site.siteKey, at?.locale ?? ''), site)
  }
  // An empty catalog holds no text, so no site names it. It is also the one that
  // misses everything.
  const templates = new Set([...unnamed.keys(), ...[...byLocale.values()].flatMap((m) => [...m.keys()])])
  for (const { file } of opts.inventory.census) {
    if (wanted && !wanted(file)) continue
    const at = index.of(file)
    if (!at || !templates.has(at.template)) continue
    const catalogs = byLocale.get(at.locale) ?? new Map<string, Map<string, Site>>()
    byLocale.set(at.locale, catalogs)
    if (!catalogs.has(at.template)) catalogs.set(at.template, new Map())
  }
  return { byLocale, unnamed }
}

/**
 * The locale everything else is measured against.
 *
 * Unless it is named, that is the language the scan translates FROM. After a
 * swap that language is gone from the catalogs, and the target takes its place.
 */
function pickSource(opts: SyncOptions, byLocale: Map<string, Messages>, hasUnnamed: boolean): string {
  const candidates = opts.sourceLocale
    ? [opts.sourceLocale]
    : [opts.inventory.sourceLanguage, opts.inventory.targetLanguage].filter((l): l is string => !!l)
  for (const wanted of candidates) {
    const found = [...byLocale.keys()].sort()
    const match = found.find((l) => l.toLowerCase() === wanted.replace(/_/g, '-').toLowerCase()) ??
      found.find((l) => sameLocale(l, wanted))
    if (match) return match
    if (hasUnnamed) return wanted
  }
  return candidates[0] ?? opts.inventory.targetLanguage
}

function flatten(catalogs: Messages, named: boolean): Map<string, Site> {
  const out = new Map<string, Site>()
  for (const [template, keys] of catalogs) {
    for (const [key, site] of keys) out.set(named ? `${template}#${key}` : key, site)
  }
  return out
}

/** `splitPluralKey` on the key alone, keeping the file it was qualified with. */
function pluralKey(key: string): { base: string; category: Category } | null {
  const cut = key.startsWith('/') ? 0 : key.indexOf('#/') + 1
  const plural = splitPluralKey(key.slice(cut))
  return plural && { base: key.slice(0, cut) + plural.base, category: plural.category }
}

/** Group a locale's keys into plural families: base → category → site. */
function familiesOf(keys: Map<string, Site>): Map<string, Map<string, Site>> {
  const out = new Map<string, Map<string, Site>>()
  for (const [key, site] of keys) {
    const plural = pluralKey(key)
    if (!plural) continue
    let family = out.get(plural.base)
    if (!family) {
      family = new Map()
      out.set(plural.base, family)
    }
    family.set(plural.category, site)
  }
  return out
}

/** Severity order: broken now, then silently wrong, then absent, then dead. */
const ORDER: DiffClass[] = [
  'arity-mismatch', 'plural-incomplete', 'stale', 'missing', 'untranslated',
  'orphan', 'identical-ok', 'ok',
]

function sortFindings(findings: SyncFinding[]): SyncFinding[] {
  return findings.sort(
    (a, b) =>
      ORDER.indexOf(a.class) - ORDER.indexOf(b.class) ||
      (a.locale < b.locale ? -1 : a.locale > b.locale ? 1 : 0) ||
      (a.key < b.key ? -1 : 1),
  )
}

/**
 * What the runtime would get wrong rendering this translation, or null.
 *
 * Braces are read from the ICU arguments whenever they balance, because a
 * pattern cannot tell an argument from a branch body: `\{\w+\}` read the
 * `{Arzt}` of `{gender, select, female {Ärztin} other {Arzt}}` as a placeholder,
 * and every gendered German noun became an arity mismatch against an English
 * source with no variable at all.
 */
function messageProblem(source: string, target: string): string | null {
  const a = holesOf(source)
  const b = holesOf(target)
  if (!sameSet(a, b)) {
    return `source has ${[...a].join(', ') || 'none'}; target has ${[...b].join(', ') || 'none'}`
  }
  const [x, y] = [placeholdersOf(source).ordered, placeholdersOf(target).ordered]
  if (x.join() !== y.join()) {
    return `source fills ${x.join(' ')} in that order; target has ${y.join(' ')}`
  }
  // `<1>` is a component of the calling code. A lost `<strong>` is a style.
  return icuProblems(target)[0] ?? tagProblems(source, target, /^<\/?\d+>$/)[0] ?? null
}

function holesOf(text: string): Set<string> {
  const p = placeholdersOf(text)
  const out = new Set([...p.named].filter((n) => !/^\{[^{,]+, /.test(n)))
  for (const t of [...p.numbered, ...p.ordered]) out.add(t)
  const icu = text.includes('{') && !text.includes('{{') ? renderedArguments(text) : null
  for (const name of icu ?? text.match(/\{\d+\}/g) ?? []) {
    if (/^\{[\w.$-]+\}$/.test(name)) out.add(name)
  }
  return out
}

function formsText(family: Map<string, Site>): string {
  return JSON.stringify([...family].map(([c, site]) => [c, site.value]).sort())
}

/** A form may leave the number out. None may invent a value, nor all lose one. */
function familyProblem(source: Map<string, Site>, target: Map<string, Site>): string | null {
  const union = (family: Map<string, Site>): Set<string> =>
    new Set([...family.values()].flatMap((s) => [...holesOf(s.value)]))
  const want = union(source)
  for (const [category, site] of target) {
    for (const hole of holesOf(site.value)) {
      if (!want.has(hole)) return `the ${category} form has ${hole}, which no source form has`
    }
  }
  const got = union(target)
  for (const hole of want) if (!got.has(hole)) return `no form keeps ${hole}`
  return null
}

/** Can this text be right in the target although it is the source's, letter for letter? */
function mayBeIdentical(site: Site, from: string, to: string): boolean {
  if (localeLanguage(from) === localeLanguage(to)) return true
  if (site.reason === 'already-target-language' || site.lang.detected === localeLanguage(to)) return true
  if (isCognate(site.value)) return true
  if (site.lang.detected !== null) return false
  // Too short for the detector. Two words are rarely the same in two languages,
  // and an ordinary Latin word has no business in an Arabic catalog.
  const words = site.value.replace(/[{%<$][^\s]*/g, ' ').match(/\p{L}{2,}/gu) ?? []
  if (words.length > 1) return false
  const word = words[0] ?? ''
  return !/^\p{Script=Latin}\p{Ll}+$/u.test(word) || scriptOf(to) === 'Latn'
}

function scriptOf(locale: string): string | undefined {
  try {
    return new Intl.Locale(locale).maximize().script
  } catch {
    return undefined
  }
}

function hash(text: string): string {
  return sha256(text).slice(0, 16)
}

function sameSet(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const x of a) if (!b.has(x)) return false
  return true
}

function readState(path?: string): CatalogState | null {
  if (!path || !existsSync(path)) return null
  // Unreadable is not absent: starting over would forget what is stale.
  try {
    const read = JSON.parse(readFileSync(path, 'utf8')) as CatalogState
    if (read && typeof read.keys === 'object' && read.keys !== null) return read
  } catch {
    /* said below */
  }
  throw new Error(`${path} is not readable as catalog state; restore it, or delete it to record a new baseline`)
}

export function formatSync(r: Omit<SyncReport, 'state'>): string {
  const lines: string[] = [`ultrai18n sync  source ${r.sourceLocale}  →  ${r.locales.join(', ') || '(no other locale found)'}`, '']
  if (r.baselineOnly) {
    lines.push(
      '  No prior state: this run records the baseline. Presence and placeholder',
      '  arity are checked; staleness cannot be, and no heuristic is offered for it.',
      '',
    )
  }
  for (const [locale, tally] of Object.entries(r.byLocale)) {
    const parts = ORDER.filter((c) => tally[c] > 0).map((c) => `${tally[c]} ${c}`)
    lines.push(`  ${locale}: ${parts.join(', ') || 'nothing to do'}`)
  }
  const arity = r.findings.filter((f) => f.class === 'arity-mismatch')
  if (arity.length) {
    lines.push('')
    lines.push(`ARITY MISMATCH (${arity.length}) — a runtime bug already in the repository`)
    for (const f of arity.slice(0, 10)) {
      lines.push(`  ${f.locale} ${f.key}: ${f.detail}`)
    }
  }
  const plural = r.findings.filter((f) => f.class === 'plural-incomplete')
  if (plural.length) {
    lines.push('')
    lines.push(`PLURAL INCOMPLETE (${plural.length}) — the wrong string renders for some numbers, today`)
    for (const f of plural.slice(0, 10)) {
      lines.push(`  ${f.locale} ${f.key}: ${f.detail}`)
    }
  }
  for (const [kind, title] of [
    ['stale', 'the source changed after these were translated'],
    ['missing', 'no translation: the runtime shows its fallback or the key'],
    ['untranslated', 'still word for word the source'],
    ['orphan', 'absent from the source catalog; may still be built at run time, never pruned'],
  ] as const) {
    const found = r.findings.filter((f) => f.class === kind)
    if (!found.length) continue
    lines.push('', `${kind.toUpperCase()} (${found.length}) — ${title}`)
    for (const f of found.slice(0, 10)) lines.push(`  ${f.locale} ${f.key}${f.source ? `: ${JSON.stringify(f.source.slice(0, 60))}` : ''}`)
    if (found.length > 10) lines.push(`  … ${found.length - 10} more, all in --json`)
  }
  const behind = (['missing', 'stale', 'untranslated'] as const)
    .map((c) => [r.findings.filter((f) => f.class === c).length, c] as const)
    .filter(([n]) => n > 0)
    .map(([n, c]) => `${n} ${c}`)
    .join(', ')
  if (r.problem) {
    lines.push('', `VERDICT  ${r.ok ? 'ok' : 'fail'} — ${r.problem}`)
    return lines.join('\n')
  }
  lines.push(
    '',
    r.ok && behind
      ? `VERDICT  ok, INCOMPLETE — nothing is broken, but ${behind} against ${r.sourceLocale}`
      : r.ok
      ? `VERDICT  ok — ${r.locales.length} locale(s) in step with ${r.sourceLocale}`
      : `VERDICT  fail — ${r.findings.length} finding(s) across ${r.locales.length} locale(s)`,
  )
  return lines.join('\n')
}
