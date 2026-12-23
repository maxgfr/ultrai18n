// What `--help` prints. One entry per command, so `<command> --help` answers for
// that command alone and the skill never has to repeat a flag.
import { EXCEPTION_REASONS } from './check'
import { VERSION } from './version'

interface CommandHelp {
  usage: string
  about: string
  flags?: [string, string][]
}

const wrap = (text: string): string => text.replace(/(.{1,88})(?: |$)/g, '$1\n').trimEnd()

const OUT: [string, string] = ['--out <dir>', 'run directory (default: <repo>/.ultrai18n)']

export const COMMAND_HELP: Record<string, CommandHelp> = {
  scan: {
    usage: 'scan [--from <lang>|auto] [--to <lang>] [--summary] [--no-ast]',
    about: 'Find every text site and write <out>/inventory.json. Run it first: the other commands read it.',
    flags: [
      ['--from <lang>', 'source language (default: auto, detected)'],
      ['--to <lang>', 'target language (default: en)'],
      ['--summary', 'counts and limits instead of the full report'],
      ['--no-ast', 'skip the grammar-based readers; weakens the result'],
      OUT,
    ],
  },
  census: {
    usage: 'census',
    about: 'Put every path of `git ls-files` in one bucket, with a reason. Exit 1 when one is unaccounted for (gate G1).',
  },
  sites: {
    usage: 'sites [--verdict <v>] [--surface <glob>] [--file <glob>] [--rule <id>] [--ecosystem <id>] [--value <text>] [--dup] [--limit <n>] | --drift <inventory.json> | --audit',
    about: 'Filter the inventory. Exit 0 with no match, 2 on a value outside a closed vocabulary.',
    flags: [
      ['--verdict <v>', 'translate | do-not-translate | locale-marker | needs-judgment | unclassified'],
      ['--surface <glob>', 'kind of text, such as ui.*'],
      ['--file <glob>', 'path of the file'],
      ['--rule <id>', 'the catalog rule that decided'],
      ['--ecosystem <id>', 'the family of that rule'],
      ['--value <text>', 'sites whose text contains this'],
      ['--dup', 'texts that appear more than once'],
      ['--limit <n>', 'at most n sites'],
      ['--drift <file>', 'compare with an older inventory: which anchors moved or went'],
      ['--audit', 'look for text lines covered by no site in files said to be fully read; exit 1 when there is one'],
      OUT,
    ],
  },
  catalog: {
    usage: 'catalog --explain <file> [--ecosystem <id>] [--rule <id>]',
    about: 'Print the rules that decide what counts as text in a file, with their documentation.',
    flags: [
      ['--explain <file>', 'the rules that apply to this path'],
      ['--ecosystem <id>', 'only this family of rules'],
      ['--rule <id>', 'one rule'],
    ],
  },
  lang: {
    usage: 'lang [--value "<text>"] [--test]',
    about: 'The language detector: why the scan chose its source language, or what it says of one text.',
    flags: [
      ['--value <text>', 'detect this text'],
      ['--test', 'one sample per supported language; exit 1 on a wrong answer'],
      OUT,
    ],
  },
  plan: {
    usage: 'plan [--mode audit|swap|i18n|sync]',
    about: 'Group the sites, list hazards and write <out>/PLAN.json and <out>/batches/. Exit 1 while a hazard is open.',
    flags: [['--mode <m>', 'what the run is for (default: swap)'], OUT],
  },
  adjudicate: {
    usage: 'adjudicate [--apply <rulings.json>]',
    about: 'List the hazards, texts that are both copy and an identifier, and write their contract. Exit 1 when a ruling is refused.',
    flags: [
      ['--apply <file>', 'fold rulings: one per site, for every site of the group'],
      ['--verdict <name>', 'who ruled, recorded with each ruling'],
      OUT,
    ],
  },
  glossary: {
    usage: 'glossary [--seed] [--list]',
    about: 'Terms and their fixed translation, in <out>/glossary.md. Only the generated part is rewritten.',
    flags: [['--seed', 'propose terms in the generated part of the file'], ['--list', 'print the terms in use'], OUT],
  },
  translate: {
    usage: "translate [--backend subagent|cli|api|manual] [--translator '<cmd>'] | --apply '<glob>'",
    about:
      'Hand the batches out, or fold the results back.\n' +
      'Results are checked one by one: a changed placeholder, tag, ICU key or plural set is rejected\n' +
      'and listed, and so is a glossary term that loses a placeholder.\n' +
      '--backend api and a remote --translator send repository text off the machine.',
    flags: [
      ['--apply <glob>', 'fold every result of <out>/results/ into <out>/TRANSLATIONS.json'],
      ['--backend <b>', 'subagent (default) and manual write batches and a contract; cli and api run them'],
      ['--translator <cmd>', 'cli: batch JSON on stdin, result JSON on stdout'],
      ['--translator-timeout <s>', 'cli and api: how many seconds one batch may take (default 120)'],
      ['--provider <id>', 'api: anthropic (default) | openai | openai-compatible'],
      ['--model <name>', 'api: default is the small model of the provider'],
      ['--endpoint <url>', 'api: any compatible URL, a local server included'],
      ['--key-env <VAR>', 'api: the environment variable that holds the key; none for localhost'],
      ['--max-tokens <n>', 'api: response cap (default 4096)'],
      ['--config <file>', 'api: settings file (default: .ultrai18n/config.json)'],
      OUT,
    ],
  },
  apply: {
    usage: 'apply [--write] [--backup] [--allow-dirty] [--no-git] [--no-recover]',
    about:
      'Show each text the accepted translations would change, before and after. With --write, change the\n' +
      'files and record it in <out>/APPLY.json; without, nothing is written. Refused when a scan or a plan\n' +
      'made since `translate --apply` changed the text those translations answer.\n' +
      'It lists the planned groups that have no accepted translation and keep the source text.',
    flags: [
      ['--write', 'write the files; refused on a dirty or untracked tree'],
      ['--backup', 'keep the originals under <out>/backup/; an earlier copy is kept as <name>.~1~'],
      ['--allow-dirty', 'write although the tree has uncommitted changes'],
      ['--no-git', 'write although this is not a git repository'],
      ['--no-recover', 'refuse a site that moved instead of finding it again'],
      OUT,
    ],
  },
  verify: {
    usage: 'verify [--max-verify <n>] [--sample-rate <r>] | --apply <verdicts.json>',
    about: 'After apply --write: list the shipped translations to judge, then fold the verdicts. Exit 1 on a refuted one.',
    flags: [
      ['--apply <file>', 'verdicts: supported | partial | refuted | unsupported'],
      ['--max-verify <n>', 'at most n pairs; the rest is reported as not reviewed'],
      ['--sample-rate <r>', 'share of the ordinary strings to review'],
      OUT,
    ],
  },
  check: {
    usage: 'check [--semantic] [--strict]',
    about:
      'The gates, on the files as they are now. Exit 1 when one fails.\n' +
      'G1 every file accounted for, G2 no unclassified text, G3 no open judgment, G4 no source\n' +
      'language left, G5 exceptions valid, G6 coherence, G7 plural shapes understood, G8 semantic.\n' +
      'Findings in <out>/baseline.json are accepted, and counted in the verdict.\n' +
      'A text somebody ruled on goes in <out>/exceptions.json:\n' +
      '{"entries":[{"siteKey","contentHash","pin":true,"reason","justification"}]}. `sites --json` gives the\n' +
      'first two; pinned, the entry lapses when the text changes. The reasons:\n' +
      wrap([...EXCEPTION_REASONS].join(', ')) + '.',
    flags: [
      ['--semantic', 'also require the verdicts of `verify` (G8)'],
      ['--strict', 'also fail on a file read without its full reader, a low-confidence decision, an unbound exception'],
      OUT,
    ],
  },
  plurals: {
    usage: 'plurals [--apply <returns.json>]',
    about: 'Every plural family, the forms its locale selects and the forms it has. Exit 1 when one is short.',
    flags: [['--apply <file>', 'check that the code edits reported there were made'], OUT],
  },
  dialects: {
    usage: 'dialects [--explain <file>] [--propose] [--check]',
    about: 'How this repository spells its plurals: the shipped list and .ultrai18n/dialects.json.',
    flags: [
      ['--explain <file>', 'what claims this file'],
      ['--propose', 'write the shapes nothing claims, for an agent to declare'],
      ['--check', 'validate the declared rows; exit 1 on a problem'],
      OUT,
    ],
  },
  sync: {
    usage: 'sync [--source-locale <lang>] [--catalog <glob>]',
    about:
      'Compare every locale catalog with the source locale.\n' +
      'File by file: missing or empty, stale, still in the source language, orphan, plural forms,\n' +
      'placeholders. Exit 1 when an entry is broken or the source has\n' +
      'no catalog; otherwise 0, and the verdict says INCOMPLETE when anything is behind.\n' +
      '<out>/catalog-state.json records which source each translation was made from: keep it, and the\n' +
      'next run can tell what is stale.',
    flags: [
      ['--source-locale <l>', 'the reference locale (default: the source language of the scan)'],
      ['--catalog <glob>', 'only these files; the record is not updated'],
      OUT,
    ],
  },
  orchestrate: {
    usage: 'orchestrate [--phase <name>] [--eco] [--list]',
    about:
      'Write the contracts for agents, and a runbook for one agent, under <out>/orchestration/.\n' +
      'Phases: dialect, adjudicate, translate, review, plural, structural. Exit 2 when it is not ready.',
    flags: [
      ['--phase <name>', 'one phase (default: the first that is ready)'],
      ['--eco', 'no workflow script'],
      ['--list', 'the phases and their state, as JSON; writes nothing'],
      OUT,
    ],
  },
  init: {
    usage: 'init [--ci] [--hook] [--baseline]',
    about: 'Guard a repository from now on. An existing hook or workflow is left as it is.',
    flags: [
      ['--ci', 'write .github/workflows/ultrai18n.yml'],
      ['--hook', 'write .git/hooks/pre-commit'],
      ['--baseline', 'accept what `check` reports today: only new findings fail'],
      OUT,
    ],
  },
  version: { usage: 'version', about: 'Print the version.' },
}

const GLOBAL: [string, string][] = [
  ['--repo <dir>', 'repository root (default: the current directory)'],
  ['--json', 'machine-readable output on stdout'],
  ['--quiet', 'only the VERDICT line'],
]

/** Accepted and without effect; kept so that existing scripts still run. */
const INERT = ['kind', 'batch', 'new-only', 'help']
/** `check` reads the languages of the scan. Older scripts name them, so they are checked, not used. */
const TOLERATED: Record<string, string[]> = { check: ['from', 'to'] }

/** The flags a command does something with. Any other one is a mistake to report, not to ignore. */
export function flagsOf(command: string): Set<string> {
  return new Set([
    ...[...(COMMAND_HELP[command]?.flags ?? []), ...GLOBAL].map(([flag]) => /^--([a-z-]+)/.exec(flag)![1]!),
    ...INERT,
    ...(TOLERATED[command] ?? []),
  ])
}

const table = (rows: [string, string][]): string =>
  rows.map(([flag, text]) => `  ${flag.padEnd(26)} ${text}`).join('\n')

export const HELP = `ultrai18n v${VERSION}: find the human-readable text of a repository, translate it, prove nothing was missed

Usage: ultrai18n <command> [flags]        ultrai18n <command> --help for its flags

${Object.entries(COMMAND_HELP).map(([name, c]) => `  ${name.padEnd(12)} ${c.about.split('\n')[0]}`).join('\n')}

Everywhere:
${table(GLOBAL)}

Exit codes: 0 ok; 1 a gate failed, or the command could not run; 2 usage error, or a phase is not ready.
Settings: --flag, then ULTRAI18N_* variables, then .ultrai18n/config.json, then the default.
`

export function helpFor(command: string): string {
  const c = COMMAND_HELP[command]
  if (!c) return HELP
  return `Usage: ultrai18n ${c.usage}\n\n${c.about}\n\n${table([...(c.flags ?? []), ...GLOBAL])}\n`
}
