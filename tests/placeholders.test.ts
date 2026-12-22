// What a translation may do to the tokens a runtime substitutes. Before this,
// only `{0}` was compared: every line below was accepted and written.
import { describe, it, expect } from 'vitest'
import { rejects, validate, validatePlural } from '../src/validate'
import { formatTokens, placeholdersOf, tokensIn } from '../src/placeholders'
import { placeholdersIn, type Group } from '../src/plan'

const group = (text: string): Group => ({
  id: 'g_1', text, role: 'label', roleClass: 'ui-short', status: 'pending', max: null,
  holes: [], holeGloss: {}, sites: ['ul_1'], mirrors: [],
})
const refused = (source: string, translation: string): boolean => rejects(validate(group(source), translation))

describe('a translation keeps the runtime placeholders of its source', () => {
  it.each([
    ['i18next name', 'Hello {{name}}', 'Bonjour {{nom}}'],
    ['Rails name', 'Hello %{name}', 'Bonjour %{nom}'],
    ['gettext name', '%(count)s files', '%(nombre)s fichiers'],
    ['gettext conversion', '%(count)d files', '%(count)s fichiers'],
    ['printf dropped', 'Delete %s?', 'Supprimer ?'],
    ['printf conversion', '%d files', '%s fichiers'],
    ['printf order', '%s has %d messages', '%d messages pour %s'],
    ['Symfony name', 'Hello %name%', 'Bonjour %nom%'],
    ['numbered', '%1$s by %2$s', '%1$s de %1$s'],
    ['nesting', '$t(hello) again', '$t(bonjour) encore'],
    ['ICU argument', 'Hello {name}', 'Bonjour {nom}'],
    ['component', 'Read <1>the terms</1>', 'Lire les conditions'],
    ['markup', 'A <strong>bold</strong> move', 'Un geste audacieux'],
    ['line break tag', 'One<br/>two', 'Un deux'],
    ['ICU select argument', '{gender, select, female {She} other {They}}', '{genre, select, female {Elle} other {Ils}}'],
    ['ICU select key', '{gender, select, female {She} other {They}}', '{gender, select, féminin {Elle} other {Ils}}'],
    ['ICU other', '{gender, select, female {She} other {They}}', '{gender, select, female {Elle} autre {Ils}}'],
  ])('refuses a changed %s', (_what, source, translation) => {
    expect(refused(source, source.replace(/^/, ''))).toBe(false)
    expect(refused(source, translation)).toBe(true)
  })

  it.each([
    ['Hello {{name}}, {{count}} new', '{{count}} nouveautés, {{name}}'],
    ['Hello {{- name}}', 'Bonjour {{name}}'],
    ['%1$s by %2$s', '%2$s : %1$s'],
    ['%s has %d messages', '%s a %d messages'],
    ['%sender% sent %document%', '%document% envoyé par %sender%'],
    ['%dx%d pixels', '%d x %d pixels'],
    ['%d.%d%% used', '%d.%d %% utilisés'],
    ['100% done', 'fait à 100 %'],
    ['100% done', '100 % des tâches'],
    ['Save 20%', '20 % de remise'],
    ['%d%% used', '%d %% utilisés'],
    ['Usage: tool <file>', 'Usage : tool <fichier>'],
    ['if a < b and b > c', 'si a < b et b > c'],
    ['{gender, select, female {She} other {They}} said {what}', '{gender, select, female {Elle} other {Ils}} : {what}'],
    ["Open {name}", "Ouvrir l'{name}"],
    ['See {the manual}', 'Voir {le manuel}'],
  ])('accepts %s → %s', (source, translation) => {
    expect(validate(group(source), translation).filter((v) => v.severity === 'reject')).toEqual([])
  })
})

describe('plural forms', () => {
  const cats = ['one', 'other']
  it('refuses a placeholder misspelled in one form', () => {
    const forms = { one: '{{cuont}} élément', other: '{{count}} éléments' }
    expect(rejects(validatePlural(forms, cats, placeholdersIn(['{{count}} item', '{{count}} items'])))).toBe(true)
  })

  it('refuses a value that no form keeps', () => {
    const source = placeholdersIn(['One item in {place}', '# items in {place}'])
    expect(rejects(validatePlural({ one: 'Un élément', other: '# éléments' }, cats, source))).toBe(true)
    expect(rejects(validatePlural({ one: 'Un élément à {place}', other: '# éléments à {place}' }, cats, source))).toBe(false)
  })

  it('reads a nested select branch as text, not as a placeholder', () => {
    expect(tokensIn('{gender, select, male {his} other {their}} # files in {place}')).toEqual([
      '{place}', '{gender, select}', '#',
    ])
  })

  it('knows gettext and long printf tokens', () => {
    expect(placeholdersIn(['%(count)d file', '%ld files', '%2$@'])).toEqual(['%(count)d', '%2$@', '%ld'])
    expect(placeholdersIn(['One file for %domain%', '%count% files for %domain%'])).toEqual(['%count%', '%domain%'])
  })
})

describe('reading tokens', () => {
  it('does not read a percentage as a token', () => {
    expect(placeholdersOf('100% des 50 % de %complete')).toEqual({ named: new Set(), numbered: [], ordered: [] })
  })

  it('keeps the order of unnumbered catalog tokens, and not of numbered ones', () => {
    expect(formatTokens('%@ has %d')).not.toEqual(formatTokens('%d for %@'))
    expect(formatTokens('%1$@ has %2$d')).toEqual(formatTokens('%2$d for %1$@'))
    expect(formatTokens('{1} of {0}')).toEqual(formatTokens('{0} / {1}'))
  })
})
