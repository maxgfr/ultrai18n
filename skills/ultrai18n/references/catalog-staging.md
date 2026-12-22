# Add a locale, or fill in missing keys

`apply` replaces text in files that exist. So prepare the target catalog in a copy,
translate it there, and bring only that file back. The source catalog and the rest of
the repository are never touched.

1. Make a new git repository in a temporary folder, with the source catalog and the
   target catalog at the same paths as in the project (`locales/en.json`,
   `locales/fr.json`), and commit.
   - New locale: the target starts as a copy of the source.
   - Existing locale: the target starts as the project's file, with only the missing
     or empty keys added, holding the source text, in the source's order. Keep the
     existing translations as they are.
   For plural keys, the source's forms are enough: the others are added.
2. Keep the run directory outside that repository, then:

```sh
UI="node <skill folder>/scripts/ultrai18n.mjs"
$UI scan --repo "$STAGE" --out "$RUN" --from en --to fr
$UI plan --repo "$STAGE" --out "$RUN"
$UI translate --repo "$STAGE" --out "$RUN"
# translate each batch as its contract says, one result file per batch in $RUN/results
$UI translate --repo "$STAGE" --out "$RUN" --apply 'results'
$UI apply --repo "$STAGE" --out "$RUN" --write
$UI sync --repo "$STAGE" --out "$RUN" --source-locale en
$UI plurals --repo "$STAGE" --out "$RUN"
```

   Correct every rejected or missing item before going on: `apply` succeeds on a
   partial fold, and lists what is left. Use a region when the project has several
   (`--to pt-BR`): only that catalog is translated.
3. Read the result against the source (`verify`, then `check --semantic`), above all
   short labels, which have no context in a catalog.
4. Copy the target file back when `sync` says the locale is in step and the source file
   has not changed since step 1. For a new locale, do not overwrite a file that
   already exists. Registering the locale in the application (a list of languages, a
   build setting) is a code change to propose.

Some text is right although it equals the source: a product name, "Menu" in French.
`sync` counts it apart when it can tell; name the ones you kept on purpose.
