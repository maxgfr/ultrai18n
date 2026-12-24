// Which locale a catalog's path declares, and when two tags mean the same one.

/**
 * language, optional script, optional region: `fr`, `fil`, `pt-BR`, `zh-Hant`, `es-419`.
 *
 * Case carries no meaning in a tag, and projects do write `pt-pt.json`. A tag
 * read without its region is worse than one not read at all: the file then
 * belongs to every locale, and a run into Brazilian Portuguese rewrites it.
 */
const SCRIPT = '(?:[A-Z][a-z]{3}|arab|cyrl|deva|hans|hant|latn|ARAB|CYRL|DEVA|HANS|HANT|LATN)'
const TAG = `((?:[a-z]{2,3}|[A-Z]{2})(?:[-_]${SCRIPT})?(?:[-_](?:[A-Za-z]{2}|\\d{3}))?)`
const DIR = '(?:locales?|i18n|langs?|translations|messages)'
const DATA = '(?:jsonc?|ya?ml|arb|ftl|pot?|properties|strings|toml)'
/** Everything before the tag is group 1, so its position is never searched for. */
const PATTERNS = [
  new RegExp(`((?:^|/)${DIR}/)${TAG}/`),
  new RegExp(`((?:^|/)${DIR}/)${TAG}\\.`),
  new RegExp(`((?:^|/)_locales/)${TAG}/`),
  /((?:^|\/)res\/values-)(b\+[a-z]{2,3}(?:\+[A-Za-z0-9]+)*)(?:-[^/]+)?\//,
  /((?:^|\/)res\/values-)([a-z]{2,3}(?:-r[A-Za-z]{2})?)(?:-[^/]+)?\//,
  new RegExp(`((?:^|/))${TAG}\\.lproj/`),
  // `config/locales/devise.fr.yml`, `l10n/app_fr.arb`.
  new RegExp(`((?:^|/)${DIR}/(?:.*/)?[^/]+\\.)${TAG}\\.${DATA}$`),
  new RegExp(`((?:^|/)[^/]+_)${TAG}\\.arb$`),
]
/** Suffixes that also end ordinary names (`sign_in.json`): a sibling in another locale settles it. */
const WEAK_PATTERNS = [
  new RegExp(`((?:^|/)${DIR}/(?:.*/)?[^/]+?[-_])${TAG}\\.(?:${DATA}|ts)$`),
  new RegExp(`((?:^|/)[^/]+?_)${TAG}\\.properties$`),
]
const DATA_FILE = new RegExp(`\\.${DATA}$`)
/** Names of languages that are, in a source tree, something else. */
const NOT_A_LOCALE = new Set(['new', 'run', 'nav', 'mac', 'src', 'car', 'min', 'map'])
/** Ordinary words that read as a language and a country. */
const NOT_A_TAG = new Set(['to-do', 'as-is', 'my-id', 'no-id'])

/** A format that holds messages and nothing else, so its path alone says what it is. */
export const isBundleFormat = (file: string): boolean => DATA_FILE.test(file) || file.endsWith('.xml')

export interface CatalogPath {
  /** BCP-47 spelling, whatever the path used: `pt_BR`, `pt-br` and `pt-rBR` are `pt-BR`. */
  locale: string
  /** The path with its locale cut out: what the same catalog shares across locales. */
  template: string
}

/** The locale a path declares on its own. `catalogIndex` also reads what its siblings settle. */
export function catalogPath(file: string): CatalogPath | null {
  return match(PATTERNS, file)
}

function match(patterns: RegExp[], file: string): CatalogPath | null {
  for (const re of patterns) {
    const m = re.exec(file)
    if (!m) continue
    const written = m[2]!
    const at = m.index + m[1]!.length
    const locale = canonical(written)
    if (locale === null) continue
    // A three-letter folder is a locale only when it names a language and holds
    // catalogs: `i18n/api/` is a folder, `locales/fil/` is Filipino.
    const language = localeLanguage(locale)
    if (language.length === 3) {
      if (NOT_A_LOCALE.has(language) || !named('language', language)) continue
      if (!DATA_FILE.test(file) && !/(?:^|\/)_?locales?\/$/.test(file.slice(0, at))) continue
    }
    return { locale, template: file.slice(0, at) + '*' + file.slice(at + written.length) }
  }
  return null
}

/** The BCP-47 spelling of a written tag, or null when it is a word that only looks like one. */
function canonical(written: string): string | null {
  const parts = written.replace(/^b\+/, '').replace(/-r([A-Za-z]{2})$/, '-$1').split(/[-_+]/)
  const language = parts[0]!.toLowerCase()
  if (parts[0] !== language && !named('language', language)) return null
  if (NOT_A_TAG.has(parts.join('-'))) return null
  const rest: string[] = []
  for (const part of parts.slice(1)) {
    if (/^[a-z]{2}$/.test(part) && !named('region', part.toUpperCase())) return null
    rest.push(part.length === 4 ? part[0]!.toUpperCase() + part.slice(1).toLowerCase() : part.toUpperCase())
  }
  return [language, ...rest].join('-')
}

export interface CatalogIndex {
  of(file: string): CatalogPath | null
  /**
   * The catalog that names no locale because it holds the default language:
   * `res/values/`, `messages.properties` beside `messages_fr.properties`,
   * `Base.lproj`. `locales` are those its siblings name.
   */
  defaultOf(file: string): { template: string; locales: ReadonlySet<string>; variant: boolean } | null
  /** Does this catalog exist in more than one locale? */
  shared(template: string): boolean
  locales: ReadonlySet<string>
}

/** Read the locales of a whole tree, where one file can say what another one is. */
export function catalogIndex(files: Iterable<string>): CatalogIndex {
  const all = new Set(files)
  const byTemplate = new Map<string, Set<string>>()
  const paths = new Map<string, CatalogPath>()
  const weak: [string, CatalogPath][] = []
  const count = (at: CatalogPath): void => {
    const known = byTemplate.get(at.template)
    if (known) known.add(at.locale)
    else byTemplate.set(at.template, new Set([at.locale]))
  }
  for (const file of all) {
    const at = catalogPath(file)
    if (at) {
      paths.set(file, at)
      count(at)
      continue
    }
    const maybe = match(WEAK_PATTERNS, file)
    if (maybe) weak.push([file, maybe])
  }
  const candidates = new Map<string, Set<string>>()
  for (const [, at] of weak) candidates.set(at.template, (candidates.get(at.template) ?? new Set()).add(at.locale))
  for (const [file, at] of weak) {
    if (candidates.get(at.template)!.size < 2 && !all.has(at.template.replace(/_\*\.properties$/, '.properties'))) continue
    paths.set(file, at)
    count(at)
  }

  const none: ReadonlySet<string> = new Set()
  return {
    of: (file) => paths.get(file) ?? null,
    defaultOf(file) {
      if (paths.has(file)) return null
      const android = /^(|.*\/)res\/values(-[^/]+)?\/([^/]+)$/.exec(file)
      const template = android
        ? `${android[1]}res/values-*/${android[3]}`
        : file.endsWith('.properties')
          ? file.replace(/\.properties$/, '_*.properties')
          : /(?:^|\/)Base\.lproj\//.test(file) ? file.replace(/Base\.lproj\//, '*.lproj/') : null
      if (template === null) return null
      const locales = byTemplate.get(template)
      return locales || android ? { template, locales: locales ?? none, variant: !!android?.[2] } : null
    },
    shared: (template) => (byTemplate.get(template)?.size ?? 0) > 1,
    locales: new Set([...paths.values()].map((p) => p.locale)),
  }
}

/**
 * Does a run from `from` to `to` write in the default-language catalog?
 *
 * It does when that catalog stands alone, or when the source language has a
 * catalog of its own beside it, which makes the default the other one. In every
 * other case the default holds the source text the run reads.
 */
export function isTargetDefault(locales: ReadonlySet<string>, from: string | null, to: string): boolean {
  if (locales.size === 0) return true
  const has = (tag: string): boolean => [...locales].some((l) => sameLocale(l, tag))
  return !has(to) && from !== null && has(from)
}

/**
 * A site's key as every locale spells it. Rails puts the locale at the root of
 * the file (`fr: buttons: save`), and with it no key exists in two languages.
 */
export function catalogKey(siteKey: string, locale: string): string {
  // Anchors are `file#pointer`, and a key may hold a `#` of its own.
  const key = siteKey.slice(siteKey.indexOf('#') + 1)
  const root = /^\/([^/]+)(?=\/)/.exec(key)
  return root && root[1]!.replace(/_/g, '-').toLowerCase() === locale.toLowerCase() ? key.slice(root[0].length) : key
}

const names: Partial<Record<'language' | 'region', Intl.DisplayNames>> = {}
function named(type: 'language' | 'region', code: string): boolean {
  names[type] ??= new Intl.DisplayNames(['en'], { type, fallback: 'none' })
  return names[type].of(code) !== undefined
}

/** The language of a tag, which is all a text detector can tell. */
export function localeLanguage(tag: string): string {
  return tag.split(/[-_]/)[0]!.toLowerCase()
}

/**
 * A bare language covers its regions, in either position: `--to pt` writes
 * `locales/pt-BR.json`. Two different regions or scripts never match, or one
 * would be written over with the other's text.
 */
export function sameLocale(a: string, b: string): boolean {
  return sameTag(a, b) || (localeLanguage(a) === localeLanguage(b) && (!hasSubtag(a) || !hasSubtag(b)))
}

/**
 * Does a run from `from` to `to` write in the catalogs of `locale`?
 *
 * The bare-language rule stops where the repository is more precise: with a
 * `pt-BR.json` in it, `--to pt-BR` is not about `pt.json`. It never reaches
 * the source: `--from pt --to pt-BR` would write over the text it reads.
 */
export function isTargetLocale(locale: string, from: string | null, to: string, present: ReadonlySet<string>): boolean {
  if (sameTag(locale, to)) return true
  if (from !== null && sameTag(locale, from)) return false
  return sameLocale(locale, to) && ![...present].some((l) => sameTag(l, to))
}

const hasSubtag = (tag: string): boolean => /[-_]/.test(tag)

function sameTag(a: string, b: string): boolean {
  return a.replace(/_/g, '-').toLowerCase() === b.replace(/_/g, '-').toLowerCase()
}
