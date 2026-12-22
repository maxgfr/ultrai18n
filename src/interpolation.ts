// `${name}` in the code, `{name}` in the catalog: the same value, when the
// library that reads the catalog takes single braces. i18next does not, and the
// page then shows the braces.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Finding } from './check'
import { catalogPath } from './locale'
import { gatherEvidence } from './plural/dialect/evidence'
import type { Inventory, Site } from './types'

/** Libraries that show `{name}` as it is, and what they fill instead. */
const NOT_SINGLE = new Map([
  ['i18next', '{{name}}'],
  ['react-i18next', '{{name}}'],
  ['next-i18next', '{{name}}'],
  ['i18next-vue', '{{name}}'],
  ['next-translate', '{{name}}'],
  ['@ngx-translate/core', '{{name}}'],
  ['@jsverse/transloco', '{{name}}'],
  ['@ngneat/transloco', '{{name}}'],
  ['node-polyglot', '%{name}'],
])
/** Libraries that read `{name}`. With one of them in the repository, nothing is claimed. */
const SINGLE = [
  'vue-i18n', '@nuxtjs/i18n', 'petite-vue-i18n', 'react-intl', '@formatjs/intl', 'intl-messageformat', 'next-intl',
  'use-intl', 'svelte-i18n', 'i18next-icu', '@lingui/core', 'typesafe-i18n', 'next-international', 'messageformat',
  '@messageformat/core', '@inlang/paraglide-js', 'react-intl-universal',
]
/** Delimiters of the project's own: i18next's `prefix`, transloco's pair, a parser class. */
const CONFIGURED = /\binterpolation\s*:\s*(?:\[|\{[\s\S]{0,600}?\bprefix(?:Escaped)?\b)|\bTranslateParser\b|\bTranslocoTranspiler\b/
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/
const SINGLE_BRACES = /(?<![{$%])\{\s*([\w$.]+)\s*\}(?!\})/g

export function bracesNotRead(repo: string, inv: Inventory): Finding[] {
  const templates = new Map<string, Site>()
  for (const site of inv.sites) {
    if (site.kind === 'template' && site.holes.length && !catalogPath(site.file)) templates.set(shapeOf(site), site)
  }
  if (templates.size === 0) return []

  const pairs: { message: Site; code: Site; name: string }[] = []
  for (const message of inv.sites) {
    if (message.kind === 'key' || message.kind === 'template' || !catalogPath(message.file)) continue
    const names = [...message.value.matchAll(SINGLE_BRACES)].map((m) => m[1]!)
    const code = names.length ? templates.get(message.value.replace(SINGLE_BRACES, (_, name: string) => `{${last(name)}}`)) : undefined
    if (code) pairs.push({ message, code, name: names[0]! })
  }
  if (pairs.length === 0) return []

  const files = inv.census.map((e) => e.file)
  const { dependencies } = gatherEvidence(repo, files, inv.sites)
  const library = [...NOT_SINGLE.keys()].find((name) => dependencies.has(name))
  if (!library || SINGLE.some((name) => dependencies.has(name)) || files.some((f) => CODE.test(f) && configures(join(repo, f)))) return []
  const declared = dependencies.get(library)!

  return pairs.map(({ message, code, name }) => ({
    file: message.file,
    line: message.line,
    siteKey: message.siteKey,
    kind: 'placeholder-syntax',
    message:
      `{${name}} is shown as it is written: ${library} (${declared.file}:${declared.line}) fills ` +
      `${NOT_SINGLE.get(library)!.replace('name', name)}, and ${code.file}:${code.line} fills the same text with \${…}`,
  }))
}

/** The text of a template as a catalog would name its values: `${user.name}` is `{name}`. */
function shapeOf(site: Site): string {
  const names = new Map(site.holes.map((h) => [String(h.index), last(h.expr)]))
  return site.value.replace(/\{(\d+)\}/g, (raw, index: string) => (names.has(index) ? `{${names.get(index)}}` : raw))
}

const last = (expr: string): string => /([\w$]+)\W*$/.exec(expr)?.[1] ?? expr

function configures(path: string): boolean {
  return existsSync(path) && CONFIGURED.test(readFileSync(path, 'utf8'))
}
