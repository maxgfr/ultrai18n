// Re-encoding a translation for the syntax that will host it.
//
// This is where a write-back tool quietly corrupts files. A translation
// containing an apostrophe, a quote, a backtick, a brace or a colon is not
// unusual — in French it is the common case — and each host syntax breaks on a
// different one of those. So there is one escaper per syntax, and an UNKNOWN
// syntax is never written: refusing is recoverable, writing a broken file is not.
import type { Hole, SiteKind } from './types'
import { decodeCatalog, encodeCatalog } from './extract/catalog'

export type HostSyntax =
  | 'strings'
  | 'properties'
  | 'js-single'
  | 'js-double'
  | 'js-template'
  | 'jsx-text'
  | 'jsx-attr-string'
  | 'json-string'
  | 'yaml-scalar'
  | 'yaml-block'
  | 'md-text'
  | 'html-text'
  | 'html-attr'
  | 'css-comment'
  | 'css-string'
  | 'line-comment'
  | 'block-comment'
  | 'po-string'
  | 'toml-basic'
  | 'toml-literal'
  /** `"""…"""` and `'''…'''`: line breaks are legal, and the site holds the raw text. */
  | 'toml-multi-basic'
  | 'toml-multi-literal'
  | 'ftl-pattern'
  | 'dockerfile-value'
  /**
   * A Python triple-quoted string — a docstring, chiefly.
   *
   * Its own syntax rather than a parameter on the single-quoted one: a real
   * newline is legal inside it and must survive, which is the opposite of what
   * `js-double` does, and the only sequence that can terminate it early is the
   * closing delimiter itself.
   */
  | 'py-triple'
  /** `r"…"`: no escape at all, and a backslash still keeps the quote after it. */
  | 'py-raw'
  | 'sql-string'
  | 'rust-string'
  /** No escape mechanism at all; the delimiter is the only thing it cannot hold. */
  | 'rust-raw'
  /** A block comment that nests, so a stray opener is as fatal as a stray closer. */
  | 'rust-block-comment'
  | 'plain'

export class UnknownSyntaxError extends Error {
  constructor(readonly detail: string) {
    super(detail)
    this.name = 'UnknownSyntaxError'
  }
}

/** Work out which syntax hosts a site, from what the extractor recorded. */
export function syntaxFor(site: {
  kind: SiteKind
  quote: string | null
  extractor: string
  raw: string
}): HostSyntax {
  switch (site.extractor) {
    case 'strings': return 'strings'
    case 'properties': return 'properties'
    case 'ts-ast':
      if (site.kind === 'jsx-text') return 'jsx-text'
      if (site.kind === 'comment') return site.raw.startsWith('/*') ? 'block-comment' : 'line-comment'
      if (site.quote === '`') return 'js-template'
      if (site.quote === '"') return site.kind === 'attr' ? 'jsx-attr-string' : 'js-double'
      if (site.quote === "'") return 'js-single'
      return 'js-single'
    case 'json':
      if (site.kind === 'comment') return site.raw.startsWith('/*') ? 'block-comment' : 'line-comment'
      return 'json-string'
    case 'yaml':
      if (site.kind === 'comment') return 'line-comment'
      if (site.kind === 'block-scalar') return 'yaml-block'
      return 'yaml-scalar'
    case 'markdown':
      return 'md-text'
    case 'html':
      if (site.kind === 'attr') return 'html-attr'
      if (site.kind === 'comment') return 'block-comment'
      return 'html-text'
    case 'css':
      return site.kind === 'comment' ? 'css-comment' : 'css-string'
    case 'text':
      return 'plain'
    case 'po':
      return site.kind === 'comment' ? 'line-comment' : 'po-string'
    case 'toml':
      if (site.kind === 'comment') return 'line-comment'
      if (site.raw.startsWith('"""')) return 'toml-multi-basic'
      if (site.raw.startsWith("'''")) return 'toml-multi-literal'
      // A TOML literal string has no escape mechanism AT ALL, not even for its
      // own delimiter, so the two quote styles are genuinely different syntaxes
      // rather than one with a parameter.
      return site.quote === "'" ? 'toml-literal' : 'toml-basic'
    case 'ftl':
      return site.kind === 'comment' ? 'line-comment' : 'ftl-pattern'
    case 'dockerfile':
      return site.kind === 'comment' ? 'line-comment' : 'dockerfile-value'
    case 'python-ast':
      // A docstring arrives as `comment`, but it is a STRING and a newline
      // inside it is legal — so it must not go to `line-comment`, which folds
      // newlines to spaces. The quote is what decides, exactly as it does for
      // TypeScript.
      if (site.quote && /^[a-z]*r[a-z]*["']/i.test(site.raw)) return 'py-raw'
      if (site.quote === '"""' || site.quote === "'''") return 'py-triple'
      if (site.kind === 'comment') return 'line-comment'
      return site.quote === '"' ? 'js-double' : 'js-single'
    case 'shell-ast':
      return 'line-comment'
    case 'sql':
      if (site.kind === 'comment') return site.raw.startsWith('/*') ? 'block-comment' : 'line-comment'
      return 'sql-string'
    case 'rust':
      if (site.kind === 'comment') return site.raw.startsWith('/*') ? 'rust-block-comment' : 'line-comment'
      return site.quote?.startsWith('r') ? 'rust-raw' : 'rust-string'
    default:
      throw new UnknownSyntaxError(`no escaper for extractor "${site.extractor}"`)
  }
}

export interface EscapeOptions {
  /** The quote character the site is delimited by, when it has one. */
  quote?: string | null
  /**
   * The host file contains only ASCII. Writing a literal accented character
   * into a file whose style is `é` produces a diff the repo's own lint
   * rejects, so the escape has to follow the file rather than the language.
   */
  asciiOnly?: boolean
  /** Indentation to re-apply to each line of a YAML block scalar, or to a Fluent pattern's lines after the first. */
  blockIndent?: string
  /**
   * Whether the site begins its own line.
   *
   * Only meaningful for Markdown, and it decides whether a leading `*` or `-`
   * needs escaping at all. A block construct can only start at the start of a
   * block, so text sitting inside a table cell or after other prose cannot
   * begin one — and escaping it there inserts a backslash the reader sees.
   * Defaults to true, which is the cautious reading when nobody said.
   */
  atLineStart?: boolean
}

/** An `&` that opens no entity. The extractor keeps entities as written. */
const BARE_AMPERSAND = /&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#[xX][0-9a-fA-F]+);)/g

/**
 * Syntaxes whose sites hold the text as the file spells it, not decoded.
 *
 * Two spellings of one text are then equal, so a round trip is compared after
 * decoding both sides.
 */
export const HOST_SPELLED: ReadonlySet<HostSyntax> = new Set<HostSyntax>([
  'md-text', 'html-text', 'html-attr', 'ftl-pattern', 'toml-multi-basic', 'css-string',
])

/**
 * Produce the bytes to write for `text` inside `syntax`.
 *
 * The result replaces the site's VALUE span, never its delimiters — the quotes
 * stay where they were, which is what makes an unchanged delimiter style a
 * property of the patch rather than a hope.
 */
export function escapeFor(syntax: HostSyntax, text: string, opts: EscapeOptions = {}): string {
  const out = escapeRaw(syntax, text, opts)
  return opts.asciiOnly ? toAscii(out, syntax) : out
}

function escapeRaw(syntax: HostSyntax, text: string, opts: EscapeOptions): string {
  switch (syntax) {
    case 'strings':
    case 'properties': return encodeCatalog(text, syntax)
    case 'js-single':
      return text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r')
    case 'js-double':
      return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r')
    case 'jsx-attr-string':
      return opts.quote === "'"
        ? text.replace(/'/g, '&apos;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        : text.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    case 'js-template':
      // A real newline is legal in a template and must survive; `${` must not.
      return text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${')
    case 'jsx-text':
      // Braces and angle brackets open JSX syntax. `&` is deliberately NOT
      // escaped: JSX renders it literally, and escaping it would turn every
      // "R&D" into "R&amp;D" on screen.
      return text.replace(/[{}]/g, (c) => (c === '{' ? '&#123;' : '&#125;')).replace(/</g, '&lt;').replace(/>/g, '&gt;')
    case 'json-string':
      // RFC 8259, minus the surrounding quotes JSON.stringify would add.
      // JSON5 has single-quoted strings too, where the other quote is escaped.
      return opts.quote === "'"
        ? JSON.stringify(text).slice(1, -1).replace(/\\[\s\S]|'/g, (m) => (m === "'" ? "\\'" : m === '\\"' ? '"' : m))
        : JSON.stringify(text).slice(1, -1)
    case 'yaml-scalar':
      if (opts.quote === '"') {
        return text
          .replace(/\\/g, '\\\\').replace(/"/g, '\\"')
          .replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
      }
      // The other two styles fold a line break into a space.
      if (/[\r\n]/.test(text)) {
        throw new Error('only a double-quoted or block YAML scalar can hold a line break')
      }
      if (opts.quote === "'") return text.replace(/'/g, "''")
      // An unquoted scalar that starts with an indicator, or contains `: ` or
      // ` #`, silently becomes a different YAML value. Quote it rather than
      // hoping.
      return needsYamlQuoting(text) ? `'${text.replace(/'/g, "''")}'` : text
    case 'yaml-block':
      return opts.blockIndent
        ? text.split('\n').map((l) => (l === '' ? l : opts.blockIndent + l)).join('\n')
        : text
    case 'md-text':
      // Escape only where a character would START a construct at that position.
      // Escaping every `*` would turn prose into a thicket of backslashes, and
      // escaping one mid-line — in a table cell, say — turns `**bold**` into a
      // visible `\**bold**`, which is the same class of damage in miniature.
      if (opts.atLineStart === false) return text
      return text
        .replace(/^(\s*)(?=(?:#{1,6}|[*+-])(?:\s|$)|>)/, '$1\\')
        .replace(/^(\s*\d{1,9})(?=[.)](?:\s|$))/, '$1\\')
    case 'html-text':
      return text.replace(BARE_AMPERSAND, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    case 'html-attr':
      return opts.quote === "'"
        ? text.replace(BARE_AMPERSAND, '&amp;').replace(/'/g, '&#39;').replace(/</g, '&lt;')
        : text.replace(BARE_AMPERSAND, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
    case 'css-string':
      // The site holds the escapes as written: `\2192` is an arrow, not text.
      return text
        .replace(/\\[\s\S]|["']/g, (m) => (m === (opts.quote ?? '"') ? '\\' + m : m))
        .replace(/\r?\n/g, '\\a ')
    case 'css-comment':
    case 'block-comment':
      // `*/` inside a block comment terminates it early and the rest of the
      // file becomes code.
      return text.replace(/\*\//g, '*\\/')
    case 'line-comment':
      // A newline would move the remainder outside the comment.
      return text.replace(/\r?\n/g, ' ')
    case 'po-string':
      // C-style, as gettext defines it. `\n` matters: a PO string is written on
      // one line and a real newline would end the string.
      return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
    case 'toml-basic':
      return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
    case 'toml-literal':
      // Nothing is escapable here, so nothing is escaped. A value containing an
      // apostrophe or a line break CANNOT be written into a literal string, so
      // the write is refused here. Not left to the round-trip check, which
      // `apply` skips for a file written in `\u` escapes.
      if (/['\r\n]/.test(text)) {
        throw new Error('a TOML literal string has no escapes, so it cannot hold an apostrophe or a line break')
      }
      return text
    case 'toml-multi-basic':
      // Only a third quote in a row, or one against the delimiter, ends it.
      return text.replace(/\\[\s\S]|""(?=")|"$/g, (m) => (m === '""' ? '""\\' : m === '"' ? '\\"' : m))
    case 'toml-multi-literal':
      if (text.includes("'''") || text.endsWith("'")) {
        throw new Error('a TOML literal string has no escapes, so it cannot hold its own delimiter')
      }
      return text
    case 'ftl-pattern':
      // A placeable goes back as written. A `{` that opens none has Fluent's
      // own literal form, `{"{"}`. A line at column 0 would end the message.
      return indentContinuations(hasBalancedPlaceables(text) ? text : text.replace(/\{/g, '{"{"}'), opts.blockIndent ?? '')
    case 'dockerfile-value':
      return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')
    case 'py-triple': {
      // A real newline is legal here and must survive — a docstring is written
      // across lines, and folding it would reformat the file. The only sequence
      // that can end the string early is the delimiter itself, and a trailing
      // quote would fuse with the closing one.
      const delimiter = opts.quote === "'''" ? "'''" : '"""'
      const q = delimiter[0]!
      return text
        .replace(/\\/g, '\\\\')
        .split(delimiter)
        .join(`\\${q}\\${q}\\${q}`)
        .replace(new RegExp(`\\${q}$`), `\\${q}`)
    }
    case 'py-raw': {
      const quote = opts.quote ?? '"'
      const bare = text.replace(/\\[\s\S]/g, '')
      const ends = bare.includes(quote) || bare.endsWith('\\') || bare.endsWith(quote[0]!)
      if (ends || (quote.length === 1 && /[\r\n]/.test(text))) {
        throw new Error(`a raw string delimited by ${quote} has no escapes, so it cannot hold this text`)
      }
      return text
    }
    case 'sql-string':
      // Standard SQL has exactly one escape and it is doubling the quote. There
      // is no backslash mechanism, so introducing one would write a backslash.
      return text.replace(/'/g, "''").replace(/\r?\n/g, ' ')
    case 'rust-string':
      return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
    case 'rust-raw': {
      // Thrown here rather than left to the round-trip check, which `apply`
      // skips for a file written in `\u` escapes.
      const closer = '"' + (opts.quote ?? '').replace(/[^#]/g, '')
      if (text.includes(closer)) {
        throw new Error(`a raw string delimited by ${closer} cannot contain it; refusing to end the string early`)
      }
      return text
    }
    case 'rust-block-comment': {
      // Balanced nesting is legal and is how a comment holding a comment reads
      // back. Anything else would swallow the rest of the file, or close early.
      let depth = 0
      for (const m of text.matchAll(/\/\*|\*\//g)) {
        depth += m[0] === '/*' ? 1 : -1
        if (depth < 0) break
      }
      if (depth !== 0) throw new Error('unbalanced block-comment markers would change where this Rust comment ends')
      return text
    }
    case 'plain':
      return text
  }
}

/** An ordinal, or a doubled brace, which is literal text and must be stepped over. */
const BRACE_ORDINAL = /\{\{|\}\}|\{(\d+)\}/g

/**
 * Put a site's interpolations back over a translation's ordinals, in the
 * spelling its host language reads.
 *
 * Splicing happens after escaping, because the escaper would otherwise escape
 * the interpolation about to be written.
 */
export function spliceHoles(extractor: string, escaped: string, holes: Hole[]): string {
  const holeAt = (n: string): Hole | undefined => holes.find((h) => h.index === Number(n))
  switch (extractor) {
    case 'ts-ast':
      return escaped.replace(/\{(\d+)\}/g, (whole, n: string) => {
        const hole = holeAt(n)
        return hole ? '${' + hole.expr + '}' : whole
      })
    case 'python-ast':
      return escaped.replace(BRACE_ORDINAL, (whole, n: string | undefined) => {
        const hole = n === undefined ? undefined : holeAt(n)
        return hole ? `{${hole.expr}}` : whole
      })
    case 'rust':
      return spliceRustHoles(escaped, holes)
    default:
      throw new UnknownSyntaxError(`no interpolation syntax for extractor "${extractor}"`)
  }
}

/**
 * Put a Rust format string's placeholders back over a translation's ordinals.
 *
 * A translator may move a placeholder, and for `{}` that is not free: an
 * implicit placeholder takes the NEXT argument, so swapping two of them swaps
 * what they print. When the order changes they are written with their explicit
 * position, `{1}` and `{0:?}`. `{:.*}` consumes two arguments and has no
 * explicit spelling for the pair, so that one case is refused.
 */
export function spliceRustHoles(escaped: string, holes: Hole[]): string {
  const implicit = holes
    .filter((h) => h.expr === '' || h.expr.startsWith(':'))
    .sort((a, b) => a.index - b.index)
  const seen: number[] = []
  for (const m of escaped.matchAll(BRACE_ORDINAL)) {
    if (m[1] !== undefined && implicit.some((h) => h.index === Number(m[1]))) seen.push(Number(m[1]))
  }
  const inOrder = seen.length === implicit.length && seen.every((v, i) => v === implicit[i]!.index)
  if (!inOrder && implicit.some((h) => h.expr.includes('.*'))) {
    throw new Error('a `{:.*}` placeholder takes two arguments and cannot be reordered; keep the source order')
  }
  const position = new Map(implicit.map((h, i) => [h.index, i]))
  return escaped.replace(BRACE_ORDINAL, (whole, n: string | undefined) => {
    if (n === undefined) return whole
    const hole = holes.find((h) => h.index === Number(n))
    if (!hole) return whole
    const at = inOrder ? undefined : position.get(hole.index)
    return `{${at ?? ''}${hole.expr}}`
  })
}

function needsYamlQuoting(text: string): boolean {
  if (text === '') return true
  if (/^[-?:,[\]{}#&*!|>'"%@`]/.test(text)) return true
  if (/:(?:\s|$)|\s#/.test(text)) return true
  if (/^(y|Y|yes|Yes|YES|n|N|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF|null|Null|NULL|~)$/.test(text)) return true
  if (/^[\d.+-]/.test(text) && !Number.isNaN(Number(text))) return true
  if (/^\s|\s$/.test(text)) return true
  return false
}

/** Do the braces of a Fluent pattern pair up, once its string literals are out? */
function hasBalancedPlaceables(text: string): boolean {
  let depth = 0
  for (const c of text.replace(/\{\s*"(?:[^"\\]|\\.)*"\s*\}/g, '')) {
    if (c === '{') depth++
    else if (c === '}' && --depth < 0) return false
  }
  return depth === 0
}

function indentContinuations(text: string, indent: string): string {
  return text.split('\n').map((l, i) => (i === 0 || l === '' ? l : indent + l)).join('\n')
}

function dedentContinuations(text: string, indent: string): string {
  return text.split('\n').map((l, i) => (i > 0 && l.startsWith(indent) ? l.slice(indent.length) : l)).join('\n')
}

/** Re-encode non-ASCII the way the host file already does. */
function toAscii(text: string, syntax: HostSyntax): string {
  // eslint-disable-next-line no-control-regex
  if (!/[^\x00-\x7F]/.test(text)) return text
  switch (syntax) {
    case 'js-single':
    case 'js-double':
    case 'js-template':
    case 'json-string':
      return [...text]
        .map((c) => {
          const code = c.codePointAt(0)!
          if (code < 128) return c
          return code > 0xffff
            ? c.split('').map((u) => '\\u' + u.charCodeAt(0).toString(16).padStart(4, '0')).join('')
            : '\\u' + code.toString(16).padStart(4, '0')
        })
        .join('')
    case 'rust-string':
      return [...text].map((c) => (c.codePointAt(0)! < 128 ? c : `\\u{${c.codePointAt(0)!.toString(16)}}`)).join('')
    case 'html-text':
    case 'html-attr':
    case 'jsx-text':
      return [...text].map((c) => (c.codePointAt(0)! < 128 ? c : `&#${c.codePointAt(0)};`)).join('')
    default:
      // No ASCII-safe encoding exists for this syntax, so keep the real
      // characters rather than inventing one.
      return text
  }
}

/**
 * Undo backslash escapes, in one pass.
 *
 * Chained replaces read the `\\n` of a literal backslash followed by an n as a
 * newline, and refused to write a Windows path.
 */
function unescapeBackslashes(text: string): string {
  return text.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|[\s\S])/g, (_, esc: string) => {
    if (esc.startsWith('u{')) return String.fromCodePoint(parseInt(esc.slice(2, -1), 16))
    if (esc.length > 1) return String.fromCharCode(parseInt(esc.slice(1), 16))
    return esc === 'n' ? '\n' : esc === 'r' ? '\r' : esc === 't' ? '\t' : esc
  })
}

/**
 * Decode a value back out of its host syntax.
 *
 * Used by the round-trip self-check: after building the patched buffer, the
 * patched span is re-decoded and compared to the intended translation. That
 * turns an escaper bug from silent corruption into a loud refusal, which is the
 * write-back analogue of re-reading a citation before trusting it.
 */
export function unescapeFor(syntax: HostSyntax, text: string, opts: EscapeOptions = {}): string {
  switch (syntax) {
    case 'strings':
    case 'properties': return decodeCatalog(text, syntax)
    case 'js-single':
    case 'js-double':
    case 'js-template':
      return unescapeBackslashes(text)
    case 'json-string':
      try {
        const body = opts.quote === "'"
          ? text.replace(/\\[\s\S]|"/g, (m) => (m === '"' ? '\\"' : m === "\\'" ? "'" : m))
          : text
        return JSON.parse(`"${body}"`) as string
      } catch {
        return text
      }
    case 'jsx-attr-string':
    case 'html-attr':
    case 'html-text':
    case 'jsx-text':
      return text
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
        .replace(/&#123;/g, '{')
        .replace(/&#125;/g, '}')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
    case 'yaml-scalar':
      if (opts.quote === '"') return unescapeBackslashes(text)
      if (opts.quote === "'") return text.replace(/''/g, "'")
      return text.startsWith("'") && text.endsWith("'") ? text.slice(1, -1).replace(/''/g, "'") : text
    case 'yaml-block':
      return opts.blockIndent
        ? text.split('\n').map((l) => (l.startsWith(opts.blockIndent!) ? l.slice(opts.blockIndent!.length) : l)).join('\n')
        : text
    case 'md-text':
      return text.replace(/^(\s*)\\([#>*+-])/, '$1$2').replace(/^(\s*\d{1,9})\\([.)])/, '$1$2')
    case 'css-string':
      return text.replace(/\\a /g, '\n').replace(/\\(["'])/g, '$1')
    case 'css-comment':
    case 'block-comment':
      return text.replace(/\*\\\//g, '*/')
    // Six of these used to hold a COPY OF THE ESCAPER rather than its inverse,
    // and the round-trip corpus in `tests/apply.test.ts` covered exactly the
    // eight syntaxes that were right — so `apply`'s self-check, the thing that
    // turns an escaper bug into a loud refusal, was comparing escape(escape(x))
    // against x for every format below. It passed on text with nothing to
    // escape, which is most text, and would have refused a correct write on any
    // comment containing a backslash.
    case 'line-comment':
      // Folding a newline to a space is LOSSY and the inverse is identity, on
      // purpose. Re-reading returns the folded text, which no longer equals the
      // intended translation, so `apply` refuses — which is right: a newline
      // cannot be written into a line comment at all.
      return text
    case 'po-string':
      return unescapeBackslashes(text)
    case 'toml-basic':
      return unescapeBackslashes(text)
    case 'toml-literal':
      // Nothing is escapable here, so the inverse is identity. A value this
      // syntax cannot hold never gets this far: the escaper refuses it.
      return text
    case 'toml-multi-basic':
      return text.replace(/\\"/g, '"')
    case 'toml-multi-literal':
      return text
    case 'ftl-pattern':
      return dedentContinuations(text, opts.blockIndent ?? '').replace(/\{"\{"\}/g, '{')
    case 'dockerfile-value':
      return text.replace(/\\(["\\])/g, '$1')
    case 'py-triple': {
      const q = opts.quote === "'''" ? "'" : '"'
      return text.split(`\\${q}\\${q}\\${q}`).join(q.repeat(3)).replace(/\\([\\"'])/g, '$1')
    }
    case 'sql-string':
      return text.replace(/''/g, "'")
    case 'rust-string':
      // One pass: chained replaces would read the `\\n` of a literal backslash
      // followed by an n as a newline.
      return text.replace(/\\(u\{[0-9a-fA-F_]+\}|x[0-9a-fA-F]{2}|[\s\S])/g, (_, esc: string) => {
        if (esc.startsWith('u{')) return String.fromCodePoint(parseInt(esc.slice(2, -1).replace(/_/g, ''), 16))
        if (esc.length === 3 && esc[0] === 'x') return String.fromCharCode(parseInt(esc.slice(1), 16))
        const simple: Record<string, string> = { n: '\n', r: '\r', t: '\t', '0': '\0' }
        return simple[esc] ?? esc
      })
    case 'py-raw':
    case 'rust-raw':
    case 'rust-block-comment':
      return text
    case 'plain':
      return text
  }
}
