# Apple `.strings` and Java `.properties`

Each value is found by its decoded key. Keys, comments and untouched bytes stay as they
are.

- `.strings`: `"key" = "value";` entries, `//` and `/* */` comments, escapes `\\ \" \n
  \r \t \f \b` and `\uXXXX`. Refused: unquoted keys, octal escapes, a value over
  several lines.
- `.properties`: `key=value`, `key:value` or a space, escaped keys, continued values,
  `#` and `!` comments. Trailing spaces count. Refused: continued keys, CR-only lines,
  a key without separator (write an empty value as `key=`).
- A duplicate key or a syntax error invalidates the whole file: repair it before
  planning.
- Only UTF-8 files can be written. UTF-16 and Latin-1 are inventoried and refused by
  `apply`: convert the file first, if the user agrees, and scan again. New accented
  characters are written as Unicode escapes.
- `.properties` outside a locale folder may be configuration: the ordinary rules decide
  what is text.

Format tokens (`%@`, `%1$@`, `%d`, `{0}`, `{0,number}`) must all survive. Numbered ones
may move; unnumbered ones stay in order, because they are filled in order. In a
`MessageFormat`, a lone apostrophe starts a quotation: `l''élément`. The engine does
not check that, nor nested `choice` patterns: run the application's own tests.
