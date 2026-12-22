// Which locale a catalog's path declares, and when two tags mean the same one.

/** language, optional script, optional region — `fr`, `fil`, `pt-BR`, `zh-Hant`, `es-419`. */
const TAG = '([a-z]{2,3}(?:[-_][A-Z][a-z]{3})?(?:[-_](?:[A-Z]{2}|\\d{3}))?)'
const PATTERNS = [
  new RegExp(`(?:^|/)(?:locales?|i18n|langs?|translations|messages)/${TAG}/`),
  new RegExp(`(?:^|/)(?:locales?|i18n|langs?|translations|messages)/${TAG}\\.`),
  new RegExp(`(?:^|/)_locales/${TAG}/`),
  /(?:^|\/)res\/values-([a-z]{2,3}(?:-r[A-Z]{2})?)\//,
  new RegExp(`(?:^|/)${TAG}\\.lproj/`),
]
const DATA_FILE = /\.(?:jsonc?|ya?ml|arb|ftl|pot?|properties|strings|toml)$/
/** Names of languages that are, in a source tree, something else. */
const NOT_A_LOCALE = new Set(['new', 'run', 'nav', 'mac', 'src'])

export interface CatalogPath {
  /** BCP-47 spelling, whatever the path used: `pt_BR` and `pt-rBR` are `pt-BR`. */
  locale: string
  /** The path with its locale cut out: what the same catalog shares across locales. */
  template: string
}

export function catalogPath(file: string): CatalogPath | null {
  for (const re of PATTERNS) {
    const m = re.exec(file)
    if (!m) continue
    const written = m[1]!
    const locale = written.replace(/-r([A-Z]{2})$/, '-$1').replace(/_/g, '-')
    // A three-letter folder is a locale only when it names a language and holds
    // catalogs: `i18n/api/` is a folder, `locales/fil/` is Filipino.
    const language = localeLanguage(locale)
    if (language.length === 3) {
      if (NOT_A_LOCALE.has(language) || !namesLanguage(language)) continue
      if (!DATA_FILE.test(file) && !/(?:^|\/)_?locales?\/$/.test(file.slice(0, m.index + m[0].indexOf(written)))) continue
    }
    const at = m.index + m[0].indexOf(written)
    return { locale, template: file.slice(0, at) + '*' + file.slice(at + written.length) }
  }
  return null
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

let names: Intl.DisplayNames | undefined
function namesLanguage(code: string): boolean {
  names ??= new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' })
  return names.of(code) !== undefined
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
