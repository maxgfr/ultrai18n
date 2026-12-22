# Plurals

A plural is a family of forms, and each language selects its own: English `one` and
`other`, Russian `one`, `few`, `many`, `other`, Japanese `other`. Categories come from
`Intl.PluralRules`, so any language tag works. French, Spanish and Italian have a
`many` for millions.

`plurals` lists the families and exits 1 when one lacks a form its own locale selects.
What the reader then sees depends on the runtime: ICU falls back to `other`, i18next
shows the key.

## What the engine writes

- JSON and YAML catalogs: new forms are added next to the existing key.
- ICU and Fluent messages: rewritten in place. A plural inside a sentence is offered
  as whole sentences, so the words around the number are translated too. `=0` and
  `=1` branches are translated as well.
- gettext and Qt: the number of forms stays that of the file. `Plural-Forms` is not
  evaluated, so completeness is not checked.
- Android XML, `.stringsdict`, `.xcstrings` and plurals built in code: reported with
  their translated forms in `PLURALS.todo.json`. They need an edit in the code or the
  resource (`orchestrate --phase plural`, after `apply --write`), then a new `scan`
  and `plurals --apply <returns>`, which checks that the edits were made: every
  translated form must be there, and none may still read the source text.

## A plural built by code

`n > 1 ? 's' : ''` cannot be translated as a string. Declare the forms in a comment
above it, or in `.ultrai18n/plurals.json` keyed by `siteKey` where the format has no
comments:

```js
// ultrai18n:plural count=n one="One item in your cart" other="{0} items in your cart"
```

When the code is translated, translate the comment with it, or remove it if the new
code reads the forms from a catalog.

## A notation the engine does not know (gate G7)

`dialects --propose` writes the unclaimed shapes and a contract. The answer is a row in
`.ultrai18n/dialects.json` that cites the runtime's own documentation, or the statement
that it is not a plural. Then `dialects --check` and `scan` again. `--check` cannot open
the cited page: check the link yourself.
