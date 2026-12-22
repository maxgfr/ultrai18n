// plan: turn an inventory into work.
//
// The unit of work is a GROUP, never a site. The same sentence at four sites
// must get one translation, and making the group the unit means divergence is
// not representable rather than merely detected — there is no reconciliation
// pass that can fail to run.
//
// Grouping on text alone is the trap. In a real repository `'done'` is both a
// rendered label and a persisted enum value, so one translation for both
// silently invalidates every existing user's stored data. Hence the key is
// (text × roleClass × translatabilityClass), and a text carrying two
// incompatible verdicts becomes a HAZARD the engine refuses to plan at all.
import type { Inventory, Site, Surface } from './types'
import { sha256, normalizeForGrouping } from './identity'
import { icuSentence, type Category, type PluralFamily, type WriteMode } from './plural'
import type { Adjudication } from './adjudicate'
import { tokensIn } from './placeholders'
import { catalogIndex, catalogKey, localeLanguage, sameLocale } from './locale'

/** Register vocabulary handed to a translator. One token replaces a paragraph of instructions. */
export type Role =
  | 'button' | 'link' | 'tab' | 'menu-item' | 'label'
  | 'paragraph' | 'list-item' | 'doc-prose' | 'tooltip'
  | 'aria-label' | 'alt' | 'title-attr'
  | 'status' | 'error' | 'heading' | 'doc-heading'

/** Roles that may share a translation. `Focus` as a button and as a link must not diverge. */
export type RoleClass = 'ui-short' | 'ui-long' | 'a11y' | 'doc'

export type GroupStatus = 'pending' | 'memo' | 'hazard' | 'structural' | 'skip'

/**
 * A plural family as a unit of work.
 *
 * This is the field that makes plurals possible at all. Everywhere else a group
 * is one source text and one target text, and that shape simply cannot express
 * the operation: English has two forms and Russian needs four, so there is no
 * single string to return. The family carries every form in and expects every
 * form the TARGET requires back.
 *
 * `op` distinguishes the two jobs that look alike from the outside. Translating
 * an English family into Russian is one. COMPLETING a Russian family that only
 * ever had `one` and `other` — a bug already rendering the wrong string for 2,
 * 3 and 4 — is the other, and a translator told to "translate ru to ru" would
 * rightly be confused by it.
 */
export interface PluralPlan {
  familyId: string
  shape: string
  writeMode: WriteMode
  op: 'translate' | 'complete'
  locale: string | null
  /** Source forms, keyed by CLDR category. */
  forms: Record<string, string>
  sourceCategories: Category[]
  /** Exactly the keys the answer must come back with. */
  targetCategories: Category[]
  /**
   * `=0`-style ICU branches. Translated like the forms and answered by their
   * selector: an exact match is copy a reader sees, and carried through as
   * written it stayed in the source language.
   */
  exact: { selector: string; value: string }[]
  /** Placeholders that appear somewhere in the source forms. */
  placeholders: string[]
}

export interface Group {
  id: string
  text: string
  role: Role
  roleClass: RoleClass
  status: GroupStatus
  /** Character budget for the target, when the host constrains it. */
  max: number | null
  /** Placeholder indices the translation must preserve exactly. */
  holes: number[]
  /** Gloss per hole, derived from the expression, for a translator with no file access. */
  holeGloss: Record<string, string>
  /** Sites this group will patch. */
  sites: string[]
  /** Test assertions that must move with it, or CI goes red on a correct repo. */
  mirrors: string[]
  /** Set when status is hazard or structural: why the engine will not plan it. */
  blocked?: string
  /** Populated for `memo`: where the translation came from without a model call. */
  memo?: { text: string; origin: 'glossary' | 'tm' }
  /** Set when this group is a plural family rather than a single string. */
  plural?: PluralPlan
  /** `agent` when a human ruling unblocked what the engine refused to plan. */
  decidedBy?: 'engine' | 'agent'
}

export interface Plan {
  schemaVersion: 1
  sourceLang: string
  targetLang: string
  mode: 'audit' | 'swap' | 'i18n' | 'sync'
  groups: Group[]
  hazards: Group[]
  structural: Group[]
  /** Test literals in an assertion position that match no group — these block a run. */
  unlinked: { file: string; line: number; value: string }[]
  /**
   * Rulings whose text has since changed, reported rather than re-anchored.
   *
   * A silent re-anchor is how a stale ruling launders a site nobody looked at,
   * so the group goes back to being a hazard and this says why.
   */
  staleAdjudications: { siteKey: string; why: string }[]
  /**
   * What `planDigest` said when this was planned. Absent on a plan made before
   * it was recorded.
   */
  sourceDigest?: string
  counts: {
    sites: number
    groups: number
    toTranslate: number
    memo: number
    hazard: number
    structural: number
    skipped: number
    plural: number
    /** Families that will gain forms their locale requires and does not have. */
    pluralCompleting: number
  }
}

export interface PlanOptions {
  mode?: Plan['mode']
  /** Human-authored term store: source text → target text. Wins over everything. */
  glossary?: Map<string, string>
  /** Machine translation memory from previous runs. */
  tm?: Map<string, string>
  /**
   * Rulings that resolve a hazard, keyed by siteKey.
   *
   * A hazard is BLOCKED, not merely unready, so unblocking one demands all
   * three of: a ruling for every site in the group, every `contentHash` still
   * matching, and the excluded sites dropped. Anything less and the group stays
   * a hazard — the failure mode this rule exists to prevent is a hazard that
   * silently becomes plannable.
   */
  adjudications?: Map<string, Adjudication>
}

/** The ruling on a site, under the anchor it has or the one it had. */
export function rulingOf(site: Site, adjudications: Map<string, Adjudication>): Adjudication | undefined {
  const ruling = adjudications.get(site.siteKey) ?? (site.formerKey ? adjudications.get(site.formerKey) : undefined)
  return ruling && { ...ruling, siteId: site.id }
}

/**
 * Has this hazard been fully and currently ruled on?
 *
 * All three conditions, and each one closes a different hole: one ruling per
 * site (a half-decided group is not decided), every hash still matching (a
 * ruling is about bytes, not about a location), and the excluded sites actually
 * removed (otherwise the group would be planned WITH the identifier in it).
 */
function rulingFor(
  group: Group,
  adjudications: Map<string, Adjudication>,
  byId: Map<string, Site>,
  stale: { siteKey: string; why: string }[],
): 'resolved' | 'all-excluded' | 'open' {
  const members = [...group.sites, ...group.mirrors]
  if (members.length === 0) return 'open'

  const rulings: Adjudication[] = []
  for (const id of members) {
    const site = byId.get(id)
    if (!site) return 'open'
    const ruling = rulingOf(site, adjudications)
    if (!ruling) return 'open'
    if (ruling.contentHash !== site.contentHash) {
      stale.push({
        siteKey: site.siteKey,
        why: 'the text changed since this was ruled on, so the ruling is void and the hazard is open again',
      })
      return 'open'
    }
    rulings.push(ruling)
  }

  const excluded = new Set(rulings.filter((r) => r.verdict === 'exclude').map((r) => r.siteId))
  if (excluded.size === members.length) return 'all-excluded'
  group.sites = group.sites.filter((id) => !excluded.has(id))
  group.mirrors = group.mirrors.filter((id) => !excluded.has(id))
  return 'resolved'
}

/**
 * Which text this plan answers for, as one hash.
 *
 * A site id names a PLACE, and the place outlives its text: after an edit and a
 * new scan the same id points at new words. An answer is only worth what it was
 * an answer to, so everything downstream of the plan carries this and refuses
 * to be used on anything else.
 */
export function planDigest(p: Plan, inv: Inventory): string {
  const hash = new Map(inv.sites.map((s) => [s.id, s.contentHash]))
  const texts = (ids: string[]): (string | null)[][] => ids.map((id) => [id, hash.get(id) ?? null])
  return sha256(
    JSON.stringify([
      p.sourceLang, p.targetLang, inv.sourceLanguage, inv.targetLanguage,
      p.groups.map((g) => [
        g.id, g.status, g.text, g.memo?.text ?? null, g.plural?.forms ?? null, g.plural?.targetCategories ?? null,
        texts(g.sites), texts(g.mirrors),
      ]),
    ]),
  ).slice(0, 16)
}

const TEST_FILE = /(\.|\/)(test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|e2e)\//

export function plan(inv: Inventory, opts: PlanOptions = {}): Plan {
  const mode = opts.mode ?? 'swap'
  const glossary = opts.glossary ?? new Map()
  const adjudications = opts.adjudications ?? new Map<string, Adjudication>()
  const staleAdjudications: { siteKey: string; why: string }[] = []
  const tm = opts.tm ?? new Map()

  // A site that is one form of a plural family is never grouped on its own.
  // Grouping it by text would put `{{count}} item` and `{{count}} items` in
  // two unrelated batches, and no answer to either can be right without the
  // other: the target decides how many forms there are.
  const families = (inv.plurals ?? []) as PluralFamily[]
  const familySites = new Set(families.flatMap((f) => f.sites))

  const translated = alreadyTranslated(inv)
  const translatable = inv.sites.filter(
    (s) => s.verdict === 'translate' && !familySites.has(s.id) && !translated.has(s.id),
  )
  const excluded = inv.sites.filter((s) => s.verdict === 'do-not-translate')

  // A text asserted as copy in one place and as an IDENTIFIER in another is the
  // dual-use hazard, seen from the planning side. Detect it before grouping so
  // it never reaches a batch.
  //
  // Only genuine conflicts count. A test fixture holding the same words is not
  // a conflict — it is a mirror, and mirrors are meant to move WITH the copy
  // they assert. Treating them as conflicts would make every well-tested string
  // unplannable, which is precisely backwards: the better the test coverage,
  // the less the tool could do.
  const CONFLICTING = new Set([
    'identifier', 'module-specifier', 'enum-member', 'persisted-value',
    'api-contract', 'interop-format',
  ])
  const conflicting = excluded.filter((s) => s.reason !== null && CONFLICTING.has(s.reason))
  const excludedText = new Set(conflicting.map((s) => normalizeForGrouping(s.value)))

  const byId = new Map(inv.sites.map((s) => [s.id, s]))
  const byKey = new Map<string, Site[]>()
  for (const site of translatable) {
    const key = groupKey(site)
    const list = byKey.get(key)
    if (list) list.push(site)
    else byKey.set(key, [site])
  }

  const groups: Group[] = []
  for (const [key, sites] of [...byKey.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const first = sites[0]!
    const normalized = normalizeForGrouping(first.value)
    const role = roleOf(first)
    const group: Group = {
      id: groupId(inv, key),
      text: first.value,
      role,
      roleClass: classOf(role),
      status: 'pending',
      max: first.constraints.maxLength ?? maxFor(role, first.value),
      holes: first.constraints.mustKeepHoles,
      holeGloss: glossFor(sites),
      sites: sites.map((s) => s.id),
      mirrors: [],
    }

    if (first.holes.some((h) => h.grammar)) {
      group.status = 'structural'
      group.blocked =
        'a plural or agreement rule is baked into the interpolation; the target language may need a different number of agreement sites, so this needs a code edit rather than a translated string'
    } else if (excludedText.has(normalized)) {
      const ruling = rulingFor(group, adjudications, byId, staleAdjudications)
      if (ruling !== 'open') {
        // `skip` when every site was excluded: a human ruled that this text is
        // an identifier everywhere it appears, which is a DECISION. Leaving it
        // a hazard would make `plan` exit 1 forever after the question was
        // answered, which is how a gate stops being believed.
        group.status = ruling === 'resolved' ? 'pending' : 'skip'
        group.decidedBy = 'agent'
      } else {
        group.status = 'hazard'
        group.blocked = `the same text is an identifier elsewhere (${conflicting
          .filter((s) => normalizeForGrouping(s.value) === normalized)
          .slice(0, 3)
          .map((s) => `${s.file}:${s.line}`)
          .join(', ')}); translating both would break the identifier, translating neither leaves the label untranslated`
      }
    } else {
      const hit = glossary.get(first.value) ?? tm.get(memoKey(first.value, group.roleClass))
      if (hit !== undefined) {
        group.status = 'memo'
        group.memo = {
          text: hit,
          origin: glossary.has(first.value) ? 'glossary' : 'tm',
        }
      }
    }

    groups.push(group)
  }

  const bySiteId = new Map(inv.sites.map((s) => [s.id, s]))
  // The forms of every family in the source locale's bundles, to recognise a
  // target bundle that was seeded from them.
  const sourceForms = new Set(
    families
      .filter((f) => inv.sourceLanguage !== null && f.locale !== null && sameLocale(f.locale, inv.sourceLanguage))
      .map((f) => formsKey(Object.fromEntries(f.forms.map((x) => [x.category, x.value])))),
  )
  for (const family of families) {
    const group = pluralGroup(family, inv.targetLanguage, inv.sourceLanguage, sourceForms, bySiteId)
    if (!group) continue
    group.id = groupId(inv, JSON.stringify([family.id, group.plural]))
    groups.push(group)
  }

  attachMirrors(groups, inv)

  const unlinked = findUnlinked(inv, groups)

  const pending = groups.filter((g) => g.status === 'pending')
  const plural = groups.filter((g) => g.plural)
  const result: Plan = {
    schemaVersion: 1,
    sourceLang: inv.sourceLanguage ?? 'unknown',
    targetLang: inv.targetLanguage,
    mode,
    groups,
    hazards: groups.filter((g) => g.status === 'hazard'),
    structural: groups.filter((g) => g.status === 'structural'),
    unlinked,
    staleAdjudications,
    counts: {
      sites: inv.sites.length,
      groups: groups.length,
      toTranslate: pending.length,
      memo: groups.filter((g) => g.status === 'memo').length,
      hazard: groups.filter((g) => g.status === 'hazard').length,
      structural: groups.filter((g) => g.status === 'structural').length,
      skipped: inv.sites.length - groups.reduce((n, g) => n + g.sites.length, 0),
      plural: plural.length,
      pluralCompleting: plural.filter((g) => g.plural!.op === 'complete').length,
    },
  }
  result.sourceDigest = planDigest(result, inv)
  return result
}

/**
 * The id a translator answers with.
 *
 * It says what was asked: these words, into this language. An answer kept from
 * an earlier plan then matches nothing once either has changed, instead of
 * putting French in a German catalog.
 */
function groupId(inv: Inventory, key: string): string {
  return 'g_' + sha256(`${inv.sourceLanguage}\0${inv.targetLanguage}\0${key}`).slice(0, 12)
}

/**
 * Entries of the target catalog somebody has translated.
 *
 * `Enregistrer` is too short for the detector, and planning it asks a
 * translator to translate French into French, over the team's own wording. The
 * source catalog settles it: the same key says something else there, and this
 * text does not read as the source language.
 */
function alreadyTranslated(inv: Inventory): Set<string> {
  const out = new Set<string>()
  const from = inv.sourceLanguage
  if (!from || localeLanguage(from) === localeLanguage(inv.targetLanguage)) return out
  const source = new Map<string, string>()
  const target: [Site, string][] = []
  const catalogs = catalogIndex(inv.sites.map((s) => s.file))
  for (const site of inv.sites) {
    const at = catalogs.of(site.file)
    if (!at) continue
    const key = `${at.template}\0${catalogKey(site.siteKey, at.locale)}`
    if (sameLocale(at.locale, inv.targetLanguage)) target.push([site, key])
    else if (sameLocale(at.locale, from)) source.set(key, site.value)
  }
  for (const [site, key] of target) {
    const original = source.get(key)
    if (original === undefined || original === site.value || !site.value.trim()) continue
    if (site.lang.detected !== localeLanguage(from)) out.add(site.id)
  }
  return out
}

/**
 * One group per plural family, or none.
 *
 * A family is planned when its sites are translatable, and separately when an
 * ANNOTATION declared it — because an annotated family sits on a site the
 * engine has verdicted `grammar-hole`, which is a refusal to translate the
 * string, not a refusal to act on forms someone supplied by hand.
 */
/** A family's forms as one comparable string, whatever order they were read in. */
function formsKey(forms: Record<string, string>): string {
  return JSON.stringify(Object.entries(forms).sort(([a], [b]) => a.localeCompare(b)))
}

function pluralGroup(
  family: PluralFamily,
  targetLang: string,
  sourceLang: string | null,
  sourceForms: Set<string>,
  bySiteId: Map<string, Site>,
): Group | null {
  const sites = family.sites.map((id) => bySiteId.get(id)).filter((s): s is Site => s !== undefined)
  if (sites.length === 0) return null

  const translatable = sites.some((s) => s.verdict === 'translate')
  if (!translatable && family.declaredBy !== 'annotation') return null

  const targetCategories = family.targetRequired ?? family.sourceCategories
  const read: Record<string, string> = {}
  for (const form of family.forms) read[form.category] = form.value

  // A plural inside a sentence is translated as the sentence. Handed its
  // branches alone, the translator never saw the words around the argument and
  // the writer kept them as written — English around every count of a German
  // catalog. Where the words can move into the branches exactly, every form and
  // every exact match is offered whole, and the writer makes the argument the
  // message. `writeFamily` reads the same frame from the same site.
  const frame =
    family.primitive === 'icu' && family.writeMode === 'replace' && sites[0]
      ? icuSentence(sites[0].value, family.base)
      : null
  const whole = (body: string): string => (frame ? frame.prefix + body + frame.suffix : body)
  const forms: Record<string, string> = {}
  for (const [category, body] of Object.entries(read)) forms[category] = whole(body)
  const exact = family.exact.map((e) => ({ selector: e.selector, value: whole(e.value) }))

  // A family already in the target locale is not being translated, it is being
  // COMPLETED — which is a different instruction, and one the model needs.
  //
  // The bundle's path is not enough to say so. A target bundle seeded from the
  // source, which is how a locale is added, sits at the target's path with its
  // forms still the source's, byte for byte; calling that `complete` told the
  // translator to keep them as written. Plural forms are too short for the
  // language detector, so the copy is recognised as a copy.
  const seeded = sourceForms.has(formsKey(read)) ||
    sites.some((s) => sourceLang !== null && s.lang?.detected === localeLanguage(sourceLang))
  const op = family.locale !== null && sameLocale(family.locale, targetLang) && !seeded ? 'complete' : 'translate'

  const canonical = forms.other ?? family.forms[0]?.value ?? ''
  const group: Group = {
    id: '',
    text: canonical,
    role: 'label',
    roleClass: 'ui-short',
    status: 'pending',
    max: null,
    holes: [],
    holeGloss: {},
    sites: family.sites,
    mirrors: [],
    plural: {
      familyId: family.id,
      shape: family.shape,
      writeMode: family.writeMode,
      op,
      locale: family.locale,
      forms,
      sourceCategories: family.sourceCategories,
      targetCategories,
      exact,
      placeholders: placeholdersIn([...Object.values(forms), ...exact.map((e) => e.value)]),
    },
  }

  // A family needing a code edit is still translated: the forms are what the
  // structural worklist is FOR, and withholding them would leave whoever makes
  // that edit to translate by hand.
  if (family.writeMode === 'code-edit') {
    group.blocked =
      family.blocked ?? 'the forms cannot be written mechanically here; they go to the structural worklist'
  }

  return group
}

/** Every placeholder token appearing in any source form, deduplicated. */
export function placeholdersIn(values: string[]): string[] {
  return [...new Set(values.flatMap(tokensIn))].sort()
}

/**
 * Case is preserved and role CLASS (not role) is part of the key.
 *
 * Preserved case, because `focus: 'Focus'` puts a persisted enum and a display
 * label one token apart. Role class rather than role, because a word used on a
 * button and on a link must not diverge, while the same word in a button and in
 * a paragraph legitimately may.
 */
export function groupKey(site: Site): string {
  const role = classOf(roleOf(site))
  const translatability = site.holes.length > 0 ? 'holes' : 'plain'
  return sha256(`${normalizeForGrouping(site.value)}\0${role}\0${translatability}`)
}

export function memoKey(text: string, roleClass: RoleClass): string {
  return sha256(`${normalizeForGrouping(text)}\0${roleClass}`)
}

export function roleOf(site: Site): Role {
  const attr = site.evidence.siblingKeys // unused, kept for shape parity
  void attr
  switch (site.surface as Surface) {
    case 'doc.markdown-prose':
    case 'doc.changelog':
      return site.kind === 'prose-run' && /^#/.test(site.raw) ? 'doc-heading' : 'doc-prose'
    case 'ui.release-notes':
      return 'doc-prose'
    case 'meta.head':
    case 'meta.package.description':
    case 'meta.webmanifest':
    case 'meta.extension-manifest':
    case 'meta.oci-label':
    case 'meta.store-listing':
      return 'paragraph'
    case 'comment.line':
    case 'comment.block':
    case 'comment.docstring':
      return 'doc-prose'
    case 'error.message':
      return 'error'
    case 'log.message':
      return 'status'
    case 'ui.issue-form':
      return 'label'
    case 'ui.attribute-text':
      return 'aria-label'
    case 'ui.jsx-text':
      return site.value.length > 48 ? 'paragraph' : 'button'
    default:
      return site.value.length > 48 ? 'paragraph' : 'label'
  }
}

export function classOf(role: Role): RoleClass {
  switch (role) {
    case 'button': case 'link': case 'tab': case 'menu-item': case 'label': case 'heading':
      return 'ui-short'
    case 'aria-label': case 'alt': case 'title-attr':
      return 'a11y'
    case 'doc-prose': case 'doc-heading':
      return 'doc'
    default:
      return 'ui-long'
  }
}

/**
 * A character budget for the target.
 *
 * French runs 15–20% longer than English, and a button label that overflows its
 * container is a visible regression the translator cannot see. Only short UI
 * roles get a budget: constraining a paragraph would trade a real problem for
 * an invented one.
 */
/**
 * How long a translated label may grow, by the length of its source.
 *
 * Short text grows the most: one English word becomes a German compound, a
 * two-letter abbreviation a whole French word. A single ratio was right for a
 * sentence and wrong for a button — `Stops` (5) allowed 11 and `Haltestellen`
 * is 12. The tiers are the expansion table the W3C cites, at their upper end:
 * https://www.w3.org/International/articles/article-text-size
 */
const EXPANSION: [maxSourceLength: number, factor: number][] = [
  [10, 3],
  [20, 2],
  [30, 1.8],
  [50, 1.6],
  [70, 1.4],
]

export function maxFor(role: Role, source: string): number | null {
  const roleClass = classOf(role)
  if (roleClass !== 'ui-short') return null
  const length = [...source].length
  const factor = EXPANSION.find(([upTo]) => length <= upTo)?.[1] ?? 1.3
  return Math.ceil(length * factor)
}

function glossFor(sites: Site[]): Record<string, string> {
  const gloss: Record<string, string> = {}
  for (const site of sites) {
    for (const hole of site.holes) {
      if (gloss[hole.index] !== undefined) continue
      // `task.title` → "task title". Enough for word order, and it costs four
      // tokens rather than a file.
      gloss[hole.index] = hole.expr
        .replace(/[.[\]]+/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .trim()
        .split(/\s+/)
        .slice(-4)
        .join(' ')
    }
  }
  return gloss
}

/**
 * Attach test assertions to the group they mirror.
 *
 * A test asserting `'Yes, erase it all'` has to change in the same commit as
 * the button it asserts, or CI goes red on an otherwise-correct repository.
 * Mirrors form no group of their own; they ride the group whose text they match
 * and are written in the same atomic pass.
 */
function attachMirrors(groups: Group[], inv: Inventory): void {
  const byText = new Map<string, Group>()
  for (const g of groups) byText.set(normalizeForGrouping(g.text), g)

  for (const site of inv.sites) {
    if (site.reason !== 'test-fixture') continue
    const group = byText.get(normalizeForGrouping(site.value))
    if (group) group.mirrors.push(site.id)
  }
}

/**
 * Test literals that assert copy but match no group.
 *
 * The engine cannot tell one of these from a legitimately untranslatable
 * fixture, and getting it wrong means a red build on a correct translation. So
 * they are reported and they block the run, rather than being guessed at.
 */
function findUnlinked(inv: Inventory, groups: Group[]): Plan['unlinked'] {
  const known = new Set(groups.map((g) => normalizeForGrouping(g.text)))
  const out: Plan['unlinked'] = []
  for (const site of inv.sites) {
    if (!TEST_FILE.test(site.file)) continue
    if (site.reason !== 'test-fixture') continue
    const normalized = normalizeForGrouping(site.value)
    if (known.has(normalized)) continue
    // Two words, or one long one: below that it is a token, not copy.
    if (!/\p{L}{2,}\s+\p{L}{2,}/u.test(site.value) && site.value.length < 8) continue
    out.push({ file: site.file, line: site.line, value: site.value })
  }
  return out
}

export function formatPlan(p: Plan): string {
  const lines: string[] = []
  lines.push(`ultrai18n plan  ${p.sourceLang} → ${p.targetLang}  (${p.mode})`)
  lines.push('')
  lines.push(
    `  ${p.counts.sites} sites → ${p.counts.groups} groups: ` +
      `${p.counts.toTranslate} to translate, ${p.counts.memo} already known`,
  )
  if (p.counts.plural) {
    lines.push(
      `  ${p.counts.plural} plural family(ies)` +
        (p.counts.pluralCompleting
          ? `, ${p.counts.pluralCompleting} of them being completed for a locale that already needs more forms than it has`
          : ''),
    )
  }

  if (p.hazards.length) {
    lines.push('')
    lines.push(`HAZARDS (${p.hazards.length}) — not planned; the engine will not guess these`)
    for (const g of p.hazards) lines.push(`  ${JSON.stringify(g.text)}\n      ${g.blocked}`)
  }
  if (p.structural.length) {
    lines.push('')
    lines.push(`STRUCTURAL (${p.structural.length}) — needs a code edit, not a translation`)
    for (const g of p.structural) lines.push(`  ${JSON.stringify(g.text)}\n      ${g.blocked}`)
  }
  if (p.unlinked.length) {
    lines.push('')
    lines.push(`UNLINKED TEST LITERALS (${p.unlinked.length}) — assert copy but match no group`)
    for (const u of p.unlinked.slice(0, 10)) lines.push(`  ${u.file}:${u.line}  ${JSON.stringify(u.value)}`)
  }
  const blocked = p.hazards.length + p.unlinked.length
  lines.push(
    '',
    blocked
      ? `VERDICT  fail — ${p.counts.groups} group(s) planned, ${p.hazards.length} hazard(s) and ${p.unlinked.length} unlinked literal(s) blocking`
      : `VERDICT  ok — ${p.counts.groups} group(s), ${p.counts.toTranslate} to translate`,
  )
  return lines.join('\n')
}
