// apply: write the translations, by byte offset.
//
// Dry-run by default. Everything that can fail is checked before the first
// write, so a mid-run failure is a disk failure rather than a logic failure —
// and the overwhelmingly common outcome of a bad run is a repository that was
// never touched.
//
// Two guarantees, and both are structural rather than best-effort. Per file:
// one buffer, one rename, so a file is either fully patched or untouched. Per
// group: every file is validated before any file is written, so a translation
// landing in four files never lands in three.
import {
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  mkdirSync,
  statSync,
  openSync,
  closeSync,
  fstatSync,
  fchmodSync,
  existsSync,
  copyFileSync,
  constants,
} from 'node:fs'
import { join, dirname } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { OffsetMap, readTextEx } from './text'
import { anchor, pointerSegment } from './identity'
import { extractJson } from './extract/json'
import { extractYaml } from './extract/yaml'
import type { RawSite } from './extract/raw'
import { formatTokens } from './placeholders'
import type { Inventory, Site } from './types'
import { escapeFor, unescapeFor, syntaxFor, spliceHoles, HOST_SPELLED, UnknownSyntaxError, type HostSyntax } from './escape'

export interface Translation {
  /** Site id. */
  id: string
  text: string
}

/**
 * A key that does not exist yet, written after one that does.
 *
 * The single case where replacing bytes cannot express the result. Russian
 * needs `few` and `many`; an English source has neither, so there is no span to
 * overwrite. Refusing outright would mean the tool can find the problem and not
 * fix it, and pushing it to an agent would put a model back in charge of
 * writing files — the one thing this design does not do.
 *
 * So: bounded insertion, JSON and YAML locale bundles only. The new entry is a
 * sibling of an existing one, written directly after it, taking its
 * indentation. Anything else refuses.
 */
export interface Insertion {
  /** The site whose entry the new one follows. */
  afterSiteId: string
  /** The key to create — `item_few`, or just `few` inside a forms object. */
  key: string
  text: string
  /** Ordering hint, so two new forms land in a deterministic order. */
  order?: number
}

export interface ApplyOptions {
  repo: string
  inventory: Inventory
  translations: Translation[]
  /** New sibling keys — plural forms the target locale needs and the source lacks. */
  insertions?: Insertion[]
  write?: boolean
  /**
   * Recover a site whose recorded offsets no longer hold its raw text, when the
   * text occurs exactly once elsewhere in the file. Off means any drift refuses.
   */
  recover?: boolean
  /** Groups whose members must all apply or none: [[siteId, ...], ...]. */
  groups?: string[][]
  /**
   * Where to keep each file's original before it is rewritten.
   *
   * Under the RUN directory, never beside the source: a `.bak` next to a file
   * is walked by the next scan and becomes a phantom duplicate site, which
   * fails G6 on a repository that is entirely correct.
   */
  backupDir?: string
  /** Recorded on the report so a bypassed guard survives the terminal. */
  vcs?: ApplyReport['vcs']
}

export type SiteOutcome =
  | {
      id: string
      status: 'applied'
      file: string
      /** Where the site was when it was scanned. */
      line: number
      /** The text it replaces; null for a new key. */
      before: string | null
      after: string
      recovered: boolean
      inserted?: boolean
    }
  | { id: string; status: 'skipped'; file: string; why: string }
  | { id: string; status: 'refused'; file: string; why: string }

export interface ApplyReport {
  write: boolean
  ok: boolean
  sites: {
    total: number
    applied: number
    skipped: number
    refused: number
    recovered: number
    inserted: number
  }
  files: { touched: number; written: number; skipped: number }
  groups: { total: number; applied: number; incomplete: number }
  outcomes: SiteOutcome[]
  /** Files that would change, with their before/after digests. */
  written: { file: string; sha256Before: string; sha256After: string }[]
  drift: { hard: number; recovered: number; files: string[] }
  /** Originals kept under the run directory, when `--backup` was passed. */
  backups: string[]
  /**
   * What git said, and whether a guard was bypassed.
   *
   * Recorded on the artifact rather than only printed: a bypassed safety check
   * that exists solely in a terminal nobody kept is not a record of anything.
   */
  vcs?: { state: 'clean' | 'dirty' | 'not-a-repo'; bypassedBy: 'allow-dirty' | 'no-git' | null }
  /** Planned work with no accepted translation: these keep the source text. */
  leftInSource?: { groupId: string; at: string; text: string }[]
}

interface Patch {
  site: Site
  syntax: HostSyntax
  /** Byte span to replace — the VALUE, so delimiters keep their original style. */
  start: number
  end: number
  replacement: Buffer
  intended: string
  recovered: boolean
  /** Reporting id: the site's, or `<site>+<key>` for an inserted sibling. */
  id: string
  /** How many entries this patch writes. Above 1 only for grouped insertions. */
  writes: number
  inserted?: boolean
}

export function apply(opts: ApplyOptions): ApplyReport {
  const { repo, inventory } = opts
  const write = opts.write ?? false
  const recover = opts.recover !== false

  const byId = new Map(inventory.sites.map((s) => [s.id, s]))
  const outcomes: SiteOutcome[] = []
  const byFile = new Map<string, Patch[]>()
  const refusedFiles = new Set<string>()
  let recoveredCount = 0
  // Entries written, not patches applied: several new plural keys sharing one
  // anchor are one patch, and reporting them as one write would make the total
  // look short by however many forms the locale needed.
  let appliedWrites = 0

  for (const t of opts.translations) {
    const site = byId.get(t.id)
    if (!site) {
      outcomes.push({ id: t.id, status: 'refused', file: '?', why: 'no such site in the inventory' })
      continue
    }
    try {
      const patch = buildPatch(repo, site, t.text, recover)
      if (patch.recovered) recoveredCount++
      const list = byFile.get(site.file)
      if (list) list.push(patch)
      else byFile.set(site.file, [patch])
    } catch (err) {
      const why = (err as Error).message
      outcomes.push({ id: t.id, status: 'refused', file: site.file, why })
      // A file with any unresolvable site is skipped whole. Writing the sites
      // that did resolve would leave the file in a state nobody chose.
      refusedFiles.add(site.file)
    }
  }

  // Every new sibling of one anchor becomes ONE patch. Two zero-width patches
  // at the same offset would otherwise land in whichever order the sort
  // happened to produce, and `few` before `many` is not something to leave to
  // an unstable comparison.
  for (const [afterSiteId, group] of groupBy(opts.insertions ?? [], (i) => i.afterSiteId)) {
    const site = byId.get(afterSiteId)
    if (!site) {
      outcomes.push({
        id: afterSiteId,
        status: 'refused',
        file: '?',
        why: 'the site this new key would follow is not in the inventory',
      })
      continue
    }
    try {
      const patch = buildInsertion(repo, site, group)
      const list = byFile.get(site.file)
      if (list) list.push(patch)
      else byFile.set(site.file, [patch])
    } catch (err) {
      outcomes.push({ id: patch_id(afterSiteId, group), status: 'refused', file: site.file, why: (err as Error).message })
      refusedFiles.add(site.file)
    }
  }

  // Overlapping patches mean the inventory is malformed — most often a template
  // whose fragments were not coalesced. Writing them would interleave bytes.
  for (const [file, patches] of byFile) {
    patches.sort((a, b) => a.start - b.start || Number(a.inserted) - Number(b.inserted))
    for (let i = 0; i + 1 < patches.length; i++) {
      if (patches[i]!.end > patches[i + 1]!.start) {
        refusedFiles.add(file)
        outcomes.push({
          id: patches[i]!.id,
          status: 'refused',
          file,
          why: `overlaps the next site at byte ${patches[i + 1]!.start} — the inventory is inconsistent`,
        })
      }
    }
  }

  // Group atomicity, enforced above file atomicity: a group whose members touch
  // a refused file must not apply anywhere, or CI sees a half-translated state.
  const groups = opts.groups ?? []
  const pending = new Set(
    groups.map((group) => new Set(group.flatMap((id) => byId.get(id)?.file ?? []))),
  )
  // Holding one group back refuses its files, and another group may share one.
  for (let held = true; held; ) {
    held = false
    for (const files of pending) {
      if (![...files].some((f) => refusedFiles.has(f))) continue
      for (const f of files) refusedFiles.add(f)
      pending.delete(files)
      held = true
    }
  }
  const incompleteGroups = groups.length - pending.size

  const written: ApplyReport['written'] = []
  const backups: string[] = []
  let filesWritten = 0

  for (const [file, patches] of [...byFile.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (refusedFiles.has(file)) {
      for (const p of patches) {
        if (!outcomes.some((o) => o.id === p.id)) {
          outcomes.push({ id: p.id, status: 'skipped', file, why: 'another site in this file or group refused' })
        }
      }
      continue
    }

    const abs = join(repo, file)
    const before = readFileSync(abs)
    // Read alongside the bytes, because the rename below replaces the inode:
    // whatever mode the original carried has to be carried over explicitly, or
    // a translated `task.sh` comes back at the umask default and stops running.
    const mode = statSync(abs).mode & MODE_BITS
    let patched: Buffer
    try {
      patched = applyPatches(before, patches)
    } catch (err) {
      for (const p of patches) {
        outcomes.push({ id: p.id, status: 'refused', file, why: (err as Error).message })
      }
      continue
    }

    written.push({ file, sha256Before: digest(before), sha256After: digest(patched) })
    for (const p of patches) {
      appliedWrites += p.writes
      outcomes.push({
        id: p.id,
        status: 'applied',
        file,
        line: p.site.line,
        before: p.inserted ? null : p.site.value,
        after: p.intended,
        recovered: p.recovered,
        ...(p.inserted ? { inserted: true } : {}),
      })
    }

    if (write && opts.backupDir) {
      // The original, from the buffer already in hand — the same bytes
      // `sha256Before` was computed from, so no re-read can race the write.
      //
      // Under the run directory rather than a `.bak` beside the source: a
      // backup sitting next to the file would be WALKED by the next scan,
      // producing phantom duplicate sites and a G6 duplicate-divergence finding
      // on a repository that is perfectly correct.
      //
      // Same bits as the original, too. A backup of a 0600 file that lands at
      // 0644 is a copy of a secret that outlives the run, in a directory
      // nobody thinks to go back and check.
      const dest = join(opts.backupDir, file)
      mkdirSync(dirname(dest), { recursive: true })
      const aside = keepEarlierBackup(dest, before)
      try {
        writeExactly(dest, before, mode)
      } catch (err) {
        // `dest` still holds the earlier copy, so the one set aside is a repeat.
        if (aside) unlinkSync(aside)
        throw err
      }
      backups.push(dest)
    }

    if (write) {
      // One buffer, one rename — inside `writeExactly`, which owns both the
      // temporary file and the mode. A reader sees the old file or the new
      // one, never a partial, and never a window in which the patched content
      // sits at bits the original did not have.
      writeExactly(abs, patched, mode)
      filesWritten++
    }
  }

  const applied = appliedWrites
  const skipped = outcomes.filter((o) => o.status === 'skipped').length
  const refused = outcomes.filter((o) => o.status === 'refused').length
  const inserted = (opts.insertions ?? []).length

  return {
    write,
    ok: refused === 0 && incompleteGroups === 0,
    sites: {
      total: opts.translations.length + inserted,
      applied,
      skipped,
      refused,
      recovered: recoveredCount,
      inserted,
    },
    files: { touched: byFile.size, written: write ? filesWritten : written.length, skipped: refusedFiles.size },
    groups: { total: groups.length, applied: groups.length - incompleteGroups, incomplete: incompleteGroups },
    outcomes: outcomes.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.id < b.id ? -1 : 1)),
    written,
    drift: { hard: refusedFiles.size, recovered: recoveredCount, files: [...refusedFiles].sort() },
    backups,
    ...(opts.vcs ? { vcs: opts.vcs } : {}),
  }
}

/**
 * Set aside the copy an earlier run kept, as `<name>.~1~`, then `.~2~`…
 *
 * The second write of a run backs up what the first one wrote. Without this the
 * text from before either of them would be gone, in the one place it was kept.
 */
function keepEarlierBackup(dest: string, next: Buffer): string | null {
  if (!existsSync(dest) || readFileSync(dest).equals(next)) return null
  for (let n = 1; ; n++) {
    const aside = `${dest}.~${n}~`
    try {
      copyFileSync(dest, aside, constants.COPYFILE_EXCL)
      return aside
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
  }
}

/** The POSIX permission bits, setuid/setgid/sticky included. */
const MODE_BITS = 0o7777

/** How many taken temp names to walk past before giving up on the directory. */
const TEMP_ATTEMPTS = 8

/**
 * Replace `path` with `data`, at exactly `mode`, atomically.
 *
 * Passing `mode` to `writeFileSync` is necessary and not sufficient. It is
 * masked by the process umask, so under 077 a 0644 original comes back 0600
 * and a file the rest of the team could read yesterday cannot be read today;
 * and it is ignored outright for a path that already exists, which would leave
 * an overwritten backup at whatever bits it happened to have.
 *
 * Removing the destination first would fix the mode and break something worse.
 * Every failure between the unlink and the rewrite is then a LOSS: the backup
 * of an earlier run is gone before the copy meant to supersede it exists, and
 * the run reports a disk error over a directory it has already emptied. So
 * nothing is unlinked. A fresh file is built beside the destination and renamed
 * over it, which replaces it in one step or not at all.
 *
 * The temp is created with 'wx' — O_CREAT|O_EXCL — so the name is claimed by
 * the create rather than assumed by the caller. A name that is already taken
 * belongs to another writer, and this walks to the next name rather than
 * removing theirs. Its creation bits are a subset of the mode being aimed at,
 * so no extra permissions become visible while its bytes are written. The
 * writable descriptor is then fchmod'd to the mode itself, on the file this call
 * created and no other path. That chmod is conditional because a filesystem
 * that does not implement one — a mounted FAT volume, say — reports the same
 * fixed mode for source and copy, and refusing the write there would be a
 * worse answer than the one this function exists to give.
 *
 * POSIX bits only. Ownership, ACLs and extended attributes are not preserved
 * and are not claimed to be.
 */
function writeExactly(path: string, data: Buffer, mode: number): void {
  const dir = dirname(path)
  let fd = -1
  // Owned strictly: set once the create succeeded, cleared once the rename
  // took it away. Cleanup below acts on this and never on a name it only tried.
  let tmp = ''
  for (let attempt = 0; ; attempt++) {
    // Random rather than derived from the pid: two runs in one process, or two
    // processes that recycled a pid, otherwise pick the same name — and one of
    // them is then writing over the other's file.
    const candidate = join(dir, `.ultrai18n-${randomBytes(9).toString('hex')}.tmp`)
    try {
      fd = openSync(candidate, 'wx', mode & 0o600)
      tmp = candidate
      break
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST' || attempt >= TEMP_ATTEMPTS) throw err
    }
  }
  try {
    writeFileSync(fd, data)
    // Writing may clear setuid/setgid, so restore the final bits afterwards.
    if ((fstatSync(fd).mode & MODE_BITS) !== mode) fchmodSync(fd, mode)
    closeSync(fd)
    fd = -1
    renameSync(tmp, path)
    tmp = ''
  } finally {
    if (fd !== -1) {
      try {
        closeSync(fd)
      } catch {
        /* the descriptor is being abandoned either way */
      }
    }
    if (tmp) {
      try {
        unlinkSync(tmp)
      } catch {
        /* a temp this call created and could not remove is not worth failing over */
      }
    }
  }
}

function buildPatch(repo: string, site: Site, text: string, recover: boolean): Patch {
  const buf = readFileSync(join(repo, site.file))
  const syntax = syntaxFor(site)
  if (syntax === 'strings' || syntax === 'properties') {
    const read = readTextEx(join(repo, site.file))
    if (!read.byteAddressable) throw new Error(`unsupported catalog write encoding: ${read.encoding}; use UTF8 source files`)
    if (JSON.stringify(formatTokens(site.value)) !== JSON.stringify(formatTokens(text))) {
      throw new Error('catalog placeholders changed; keep every format token, and the order of unnumbered ones')
    }
  }

  let start = site.span.start
  let end = site.span.end
  let recovered = false

  // Three-valued drift. The recorded offsets are checked against the recorded
  // raw text; a mismatch is then given exactly one chance to recover, and only
  // when the answer is unambiguous.
  if (buf.subarray(start, end).toString('utf8') !== site.raw) {
    if (!recover) {
      throw new Error(`drift at ${site.file}:${site.line} — the recorded bytes no longer match, and --no-recover is set`)
    }
    const needle = Buffer.from(site.raw, 'utf8')
    const found = allIndexesOf(buf, needle)
    if (found.length === 1 && isTextAt(site, buf, found[0]!)) {
      // Lines were inserted above. The site is where it always was, relative to
      // its own text, so following it is a fact rather than a guess.
      const delta = found[0]! - start
      start += delta
      end += delta
      recovered = true
    } else {
      throw new Error(
        found.length === 0
          ? `drift at ${site.file}:${site.line} — the recorded text is no longer in the file`
          : found.length === 1
          ? `drift at ${site.file}:${site.line} — the recorded text is now a key or part of another text`
          : `drift at ${site.file}:${site.line} — the recorded text occurs ${found.length} times, so its position is ambiguous`,
      )
    }
  }

  // The delimiters keep their original style: only the interior is rewritten.
  const valueStart = start + (site.valueSpan.start - site.span.start)
  const valueEnd = end - (site.span.end - site.valueSpan.end)

  const asciiOnly = usesUnicodeEscapes(buf)
  const blockIndent =
    syntax === 'yaml-block' ? /^(?:[ \t]*\r?\n)*([ \t]*)/.exec(site.raw)![1]!
    : syntax === 'ftl-pattern' ? /\n([ \t]+)\S/.exec(site.raw)?.[1] ?? '    '
    : undefined
  let escaped = escapeFor(syntax, text, {
    quote: site.quote,
    asciiOnly,
    ...(blockIndent !== undefined ? { blockIndent } : {}),
    atLineStart: startsItsLine(buf, start),
  })

  // Put the interpolations back. The translation carries ordinal placeholders,
  // which is what let the translator MOVE them; splicing happens after escaping
  // because the template escaper would otherwise escape the `${` we are about
  // to write.
  const ordinals = escaped
  if (site.holes.length > 0) escaped = spliceHoles(site.extractor, escaped, site.holes)

  // A comment carries its own delimiters, which live INSIDE its span. Writing
  // the text alone over that span deletes the marker and turns the comment into
  // a syntax error, so a site that records a prefix rebuilds itself around the
  // new value rather than replacing itself with it.
  let writeStart = valueStart
  let writeEnd = valueEnd
  if (site.prefix !== undefined || site.suffix !== undefined) {
    const linePrefix = site.linePrefix ?? ''
    const body = linePrefix
      ? escaped.split('\n').map((l, i) => (i === 0 ? l : linePrefix + l)).join('\n')
      : escaped
    escaped = (site.prefix ?? '') + body + (site.suffix ?? '')
    writeStart = start
    writeEnd = end
  }

  // Round-trip self-check. Decoding the bytes we are about to write must give
  // back the translation we meant. An escaper that is wrong for this particular
  // input fails loudly here instead of corrupting the file silently.
  //
  // The holes are checked as ordinals. Two of them can share one spelling
  // (`${n}` twice, `{}` twice) and one can hold braces of its own, so they
  // cannot be told apart in the bytes.
  const forCheck = site.holes.length > 0 ? ordinals : escaped
  const decoded = unescapeFor(
    syntax,
    site.prefix !== undefined
      ? forCheck.slice((site.prefix ?? '').length, forCheck.length - (site.suffix ?? '').length)
          .split('\n')
          .map((l, i) => (i === 0 || !site.linePrefix ? l : l.slice(site.linePrefix.length)))
          .join('\n')
      : forCheck,
    { quote: site.quote, ...(blockIndent !== undefined ? { blockIndent } : {}) },
  )
  const meant = HOST_SPELLED.has(syntax) ? unescapeFor(syntax, text, { quote: site.quote }) : text
  if (decoded !== meant && (!asciiOnly || syntax === 'strings' || syntax === 'properties')) {
    throw new Error(
      `escaping ${site.file}:${site.line} as ${syntax} did not round-trip: wrote ${JSON.stringify(escaped)}, read back ${JSON.stringify(decoded)}`,
    )
  }

  return {
    site,
    syntax,
    start: writeStart,
    end: writeEnd,
    replacement: Buffer.from(escaped, 'utf8'),
    intended: text,
    recovered,
    id: site.id,
    writes: 1,
  }
}

/**
 * Write one or more new sibling entries after an existing one.
 *
 * Deliberately narrow. Only JSON and YAML, only a sibling of a key that is
 * already there, only the indentation that key already uses. Everything about
 * this is checkable from the anchor alone, which is what makes it safe to do at
 * all — the alternative was refusing to complete a Russian family forever.
 */
function buildInsertion(repo: string, site: Site, insertions: Insertion[]): Patch {
  const syntax = syntaxFor(site)
  if (syntax !== 'json-string' && syntax !== 'yaml-scalar') {
    throw new UnknownSyntaxError(
      `${site.file}: a new plural form here would be a ${syntax} edit, and insertion is only supported in JSON and YAML locale bundles`,
    )
  }

  const buf = readFileSync(join(repo, site.file))
  // No recovery path, unlike a replacement. A replacement that has drifted can
  // be relocated by its own text; an insertion has no text yet, and putting a
  // new key after "roughly where that key used to be" is not a thing to guess.
  if (buf.subarray(site.span.start, site.span.end).toString('utf8') !== site.raw) {
    throw new Error(
      `drift at ${site.file}:${site.line} — the anchor for a new key no longer matches, so its position is unknown`,
    )
  }

  const parent = site.siteKey.slice(0, site.siteKey.lastIndexOf('/') + 1)
  const present = new Set(dataSites(site, buf).map((s) => anchor(site.file, s.path)))
  const twice = insertions.find((i) => present.has(parent + pointerSegment(i.key)))
  if (twice) throw new Error(`${site.file} already has a ${twice.key} key here; scan again`)

  const indent = indentOfLine(buf, site.span.start)
  const ordered = [...insertions].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.key < b.key ? -1 : 1))
  const entries = ordered.map((ins) => {
    const escaped = escapeFor(syntax, ins.text, { quote: '"', asciiOnly: usesUnicodeEscapes(buf) })
    return syntax === 'json-string'
      ? `,\n${indent}${JSON.stringify(ins.key)}: "${escaped}"`
      : `\n${indent}${ins.key}: "${escaped}"`
  })

  return {
    site,
    syntax,
    // Zero-width, immediately after the anchor's closing delimiter. In JSON the
    // comma leads, so this is correct whether the anchor was the last entry in
    // its object or not.
    start: site.span.end,
    end: site.span.end,
    replacement: Buffer.from(entries.join(''), 'utf8'),
    intended: ordered.map((i) => `${i.key}: ${i.text}`).join('\n'),
    recovered: false,
    id: patch_id(site.id, ordered),
    writes: ordered.length,
    inserted: true,
  }
}

/**
 * Is the text found at `at` still a text by itself?
 *
 * In JSON and YAML the same bytes can be a key, or the start of a longer value.
 */
function isTextAt(site: Site, buf: Buffer, at: number): boolean {
  if (!/\.(?:json[c5]?|webmanifest|arb|xcstrings|ya?ml)$/i.test(site.file)) return true
  if (site.extractor !== 'json' && site.extractor !== 'yaml') return true
  return dataSites(site, buf).some((s) => s.kind === site.kind && s.span.start === at && s.raw === site.raw)
}

/** What a JSON or YAML file holds now, read again. */
function dataSites(site: Site, buf: Buffer): RawSite[] {
  const text = buf.toString('utf8')
  const read = site.extractor === 'json' ? extractJson : extractYaml
  return read(site.file, text, new OffsetMap(text)).sites
}

function patch_id(siteId: string, insertions: Insertion[]): string {
  return `${siteId}+${insertions.map((i) => i.key).sort().join('+')}`
}

/** Is everything before this offset on its line whitespace? */
function startsItsLine(buf: Buffer, at: number): boolean {
  let i = at
  while (i > 0 && buf[i - 1] !== 0x0a) {
    const byte = buf[i - 1]!
    if (byte !== 0x20 && byte !== 0x09) return false
    i--
  }
  return true
}

/** The leading whitespace of the line a byte offset sits on. */
function indentOfLine(buf: Buffer, at: number): string {
  let start = at
  while (start > 0 && buf[start - 1] !== 0x0a) start--
  let end = start
  while (end < buf.length && (buf[end] === 0x20 || buf[end] === 0x09)) end++
  return buf.subarray(start, end).toString('utf8')
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    const list = out.get(k)
    if (list) list.push(item)
    else out.set(k, [item])
  }
  return out
}

/**
 * Apply patches to one buffer.
 *
 * Descending byte order, so no offset needs adjusting as we go: every patch
 * still refers to the original coordinates when its turn comes. Ascending order
 * with running deltas is the same result and one arithmetic slip away from
 * corruption.
 */
function applyPatches(buf: Buffer, patches: Patch[]): Buffer {
  const ordered = [...patches].sort((a, b) => b.start - a.start)
  let out = buf
  for (const p of ordered) {
    if (p.start < 0 || p.end > out.length || p.start > p.end) {
      throw new Error(`patch span ${p.start}-${p.end} is outside the file`)
    }
    out = Buffer.concat([out.subarray(0, p.start), p.replacement, out.subarray(p.end)])
  }
  return out
}

function allIndexesOf(haystack: Buffer, needle: Buffer): number[] {
  const out: number[] = []
  let from = 0
  for (;;) {
    const at = haystack.indexOf(needle, from)
    if (at === -1) break
    out.push(at)
    from = at + 1
    if (out.length > 8) break
  }
  return out
}

/**
 * Does this file escape its non-ASCII characters as \uXXXX?
 *
 * The question is about the file's POLICY, not its current contents. A file
 * with no accented characters usually just has English text in it; concluding
 * from that it wants everything escaped would turn every em dash in a
 * translation into \u2014 and make the diff unreadable. Evidence of a policy is
 * an escape that is actually there.
 */
function usesUnicodeEscapes(buf: Buffer): boolean {
  let hasNonAscii = false
  for (const byte of buf) {
    if (byte > 127) {
      hasNonAscii = true
      break
    }
  }
  if (hasNonAscii) return false
  return /\\u[0-9a-fA-F]{4}/.test(buf.toString('utf8'))
}

function digest(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex').slice(0, 16)
}

/** Changes shown before the rest is left to --json: enough to judge, not a flood. */
const SHOWN_CHANGES = 50

/** What a dry run would change, file by file, each text before and after. */
function formatChanges(r: ApplyReport): string[] {
  const changes = r.outcomes.filter((o) => o.status === 'applied').sort((a, b) =>
    a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1,
  )
  const lines: string[] = []
  for (const c of changes.slice(0, SHOWN_CHANGES)) {
    lines.push('', `  ${c.file}:${c.line}`)
    for (const l of c.before?.split('\n') ?? []) lines.push(`    - ${l}`)
    for (const l of c.after.split('\n')) lines.push(`    + ${l}`)
  }
  if (changes.length > SHOWN_CHANGES) lines.push('', `  … ${changes.length - SHOWN_CHANGES} more, all in --json`)
  return lines
}

export function formatApply(r: ApplyReport): string {
  const head = r.write
    ? `ultrai18n apply: ${r.ok ? '✓' : '✗'} ${r.sites.applied}/${r.sites.total} applied, ${r.drift.hard} drift, ${r.files.written} files`
    : `ultrai18n apply: dry-run — would apply ${r.sites.applied}/${r.sites.total}, ${r.drift.hard} drift (pass --write)`
  const lines = [head]
  if (r.sites.inserted) {
    lines.push(`  ${r.sites.inserted} new plural form(s) written as keys their locale requires and the file did not have`)
  }
  if (r.sites.recovered) lines.push(`  ${r.sites.recovered} site(s) recovered after their file shifted`)
  if (r.groups.incomplete) lines.push(`  ${r.groups.incomplete} group(s) held back so no partial group is written`)
  for (const o of r.outcomes) {
    if (o.status === 'applied') continue
    lines.push(`  ${o.status === 'refused' ? '✗' : '·'} ${o.file}  ${o.id}  ${o.why}`)
  }
  if (!r.write) lines.push(...formatChanges(r))
  if (r.backups.length) lines.push(`  ${r.backups.length} original(s) kept before writing`)
  if (r.vcs?.bypassedBy) {
    // On the report as well as here: a bypassed safety check that lives only in
    // a terminal nobody kept is not a record of anything.
    lines.push(`  ! working tree was ${r.vcs.state} and the guard was bypassed by --${r.vcs.bypassedBy}`)
  }
  const left = r.leftInSource ?? []
  if (left.length) {
    lines.push('', `STILL IN THE SOURCE LANGUAGE (${left.length} planned group(s) have no accepted translation)`)
    for (const g of left.slice(0, 10)) lines.push(`  ${g.at}  ${JSON.stringify(g.text.slice(0, 60))}`)
    if (left.length > 10) lines.push(`  … ${left.length - 10} more, all in --json`)
  }
  lines.push(
    '',
    `VERDICT  ${r.ok ? 'ok' : 'fail'} — ${r.sites.applied}/${r.sites.total} applied, ` +
      `${r.sites.refused} refused, ${r.files.written} file(s) ${r.write ? 'written' : 'would change'}` +
      (left.length ? `, ${left.length} group(s) left untranslated` : ''),
  )
  return lines.join('\n')
}

export { UnknownSyntaxError }
