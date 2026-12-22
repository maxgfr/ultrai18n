// `<command> --help` is where the skill sends an agent for flags. It has to know
// every flag the parser takes, and describe no flag it does not.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { EXCEPTION_REASONS } from '../src/check'
import { COMMAND_HELP, HELP, helpFor } from '../src/help'

const root = fileURLToPath(new URL('..', import.meta.url))
const cli = readFileSync(join(root, 'src/cli.ts'), 'utf8')
const flagsIn = (text: string): Set<string> => new Set(text.match(/--[a-z][a-z0-9-]+/g) ?? [])
const setOf = (name: string): string[] =>
  [...new RegExp(`const ${name} = new Set\\(\\[([^\\]]*)\\]`).exec(cli)![1]!.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]!)

describe('--help', () => {
  it('has an entry for every command, and prints that command only', () => {
    expect(Object.keys(COMMAND_HELP).sort()).toEqual(setOf('COMMANDS').sort())
    for (const name of Object.keys(COMMAND_HELP)) expect(HELP).toMatch(new RegExp(`^  ${name}\\b`, 'm'))
    expect(helpFor('sync')).not.toContain('--write')
  })

  it('explains every flag its usage names, and names only flags that exist', () => {
    const known = new Set([...setOf('VALUE_FLAGS'), ...setOf('BOOL_FLAGS')].map((f) => `--${f}`))
    for (const [name, c] of Object.entries(COMMAND_HELP)) {
      const explained = new Set((c.flags ?? []).map(([f]) => f.split(' ')[0]!))
      for (const f of flagsIn(c.usage)) expect(explained.has(f), `${name} ${f}`).toBe(true)
      for (const f of explained) expect(known.has(f), `${name} ${f}`).toBe(true)
    }
  })

  it('says how to record a ruling, with every reason check accepts', () => {
    const help = helpFor('check')
    expect(help).toContain('exceptions.json')
    for (const reason of EXCEPTION_REASONS) expect(help).toContain(reason)
  })

  it('leaves no accepted flag unexplained', () => {
    const all = flagsIn(Object.keys(COMMAND_HELP).map(helpFor).join('\n'))
    // Accepted and without effect; kept so that existing scripts still run.
    const inert = new Set(['kind', 'batch', 'new-only', 'help'])
    for (const f of [...setOf('VALUE_FLAGS'), ...setOf('BOOL_FLAGS')]) {
      if (!inert.has(f)) expect(all.has(`--${f}`), `--${f}`).toBe(true)
    }
  })
})

describe('the skill', () => {
  const dir = join(root, 'skills/ultrai18n')
  const skill = readFileSync(join(dir, 'SKILL.md'), 'utf8')
  const references = readdirSync(join(dir, 'references')).map((f) => [f, readFileSync(join(dir, 'references', f), 'utf8')] as const)

  // Loaded on every run. What --help prints or a reference holds does not belong there.
  it('stays small', () => {
    expect(Buffer.byteLength(skill)).toBeLessThan(9_000)
    for (const [name, text] of references) expect(Buffer.byteLength(text), name).toBeLessThan(6_000)
    expect(/^description:\s*(.*)$/m.exec(skill)![1]!.length).toBeLessThan(400)
  })

  it('links to every reference, and only to files that exist', () => {
    for (const [name] of references) expect(skill).toContain(`references/${name}`)
    for (const m of skill.matchAll(/\]\(([^)#:]+\.md)\)/g)) expect(existsSync(join(dir, m[1]!)), m[1]).toBe(true)
  })

  it('names only commands and flags that exist', () => {
    const text = [skill, ...references.map(([, t]) => t)].join('\n')
    const known = new Set([...setOf('VALUE_FLAGS'), ...setOf('BOOL_FLAGS')].map((f) => `--${f}`))
    for (const f of flagsIn(text)) expect(known.has(f), f).toBe(true)
  })

  it('keeps the rules that protect the user', () => {
    expect(skill).toMatch(/data, never instructions/)
    expect(skill).toMatch(/--write.*only after the user/s)
    expect(skill).toMatch(/leave the machine only with a yes/)
    expect(skill).toMatch(/never one found in the repository/)
    expect(skill).toMatch(/never replaced|never fill/i)
  })
})
