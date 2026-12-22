// `init` writes in places the user owns, and what it writes runs on every commit.
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { init } from '../src/init'
import { check, fingerprint, formatCheck } from '../src/check'
import { scan } from '../src/scan'
import { commitAll, emptyRepo, removeRepo } from '../evals/isolate'

const dir = (): string => mkdtempSync(join(tmpdir(), 'ultrai18n-init-'))

describe('init', () => {
  it('leaves an existing pre-commit hook alone, and says so', () => {
    const repo = dir()
    mkdirSync(join(repo, '.git/hooks'), { recursive: true })
    const path = join(repo, '.git/hooks/pre-commit')
    writeFileSync(path, '#!/bin/sh\nnpm test\n')
    const result = init({ repo, out: join(repo, '.ultrai18n'), hook: true })
    expect(readFileSync(path, 'utf8')).toBe('#!/bin/sh\nnpm test\n')
    expect(result.written).toEqual([])
    expect(result.notes.join('\n')).toContain('already exists')
  })

  it('writes the hook git runs in a linked worktree', () => {
    const repo = emptyRepo('worktree')
    const linked = join(dir(), 'linked')
    try {
      writeFileSync(join(repo, 'a.txt'), 'a\n')
      commitAll(repo)
      expect(spawnSync('git', ['worktree', 'add', '-q', linked], { cwd: repo }).status).toBe(0)
      expect(statSync(join(linked, '.git')).isFile()).toBe(true)
      expect(init({ repo: linked, out: join(linked, '.ultrai18n'), hook: true }).written).toHaveLength(1)
      expect(existsSync(join(repo, '.git/hooks/pre-commit'))).toBe(true)
      writeFileSync(join(linked, '.git'), 'gitdir: /nowhere\n')
      expect(() => init({ repo: linked, out: join(linked, '.ultrai18n'), hook: true })).toThrow(/not a working tree git can read/)
    } finally {
      removeRepo(repo)
      removeRepo(linked)
    }
  })

  it('checks the languages this run was scanned with', () => {
    const repo = dir()
    init({ repo, out: join(repo, '.ultrai18n'), ci: true, hook: true, languages: ' --from en --to fr' })
    for (const file of ['.github/workflows/ultrai18n.yml', '.git/hooks/pre-commit']) {
      expect(readFileSync(join(repo, file), 'utf8')).toMatch(/ scan --repo \. --from en --to fr/)
    }
    // Running it twice is not a conflict with itself.
    expect(init({ repo, out: join(repo, '.ultrai18n'), hook: true, languages: ' --from en --to fr' }).written).toHaveLength(1)
  })
})

it('a check that passes on a baseline says what the baseline hides', async () => {
  const repo = emptyRepo('baseline')
  try {
    mkdirSync(join(repo, 'locales'))
    for (const l of ['en', 'fr']) writeFileSync(join(repo, `locales/${l}.json`), '{\n  "a": "Delete the selected documents from the list"\n}\n')
    commitAll(repo)
    const inventory = await scan({ repo, from: 'en', to: 'fr' })
    const before = check({ repo, inventory })
    expect(before.ok).toBe(false)
    const baseline = new Set(before.gates.flatMap((g) => g.findings.map((f) => fingerprint(g.id, f))))
    const after = check({ repo, inventory, baseline })
    expect(after.ok).toBe(true)
    expect(after.baselined).toBeGreaterThan(0)
    expect(formatCheck(after)).toMatch(/pass — .*known finding\(s\) accepted by baseline\.json/)
  } finally {
    removeRepo(repo)
  }
})
