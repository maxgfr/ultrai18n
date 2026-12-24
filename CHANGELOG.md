## [1.4.13](https://github.com/maxgfr/ultrai18n/compare/v1.4.12...v1.4.13) (2026-12-24)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([ca8817c](https://github.com/maxgfr/ultrai18n/commit/ca8817c330fbd0a6f702d3bf001d0f4699f6de3c))

## [1.4.12](https://github.com/maxgfr/ultrai18n/compare/v1.4.11...v1.4.12) (2026-12-24)


### Bug Fixes

* **apply:** accept a backslash followed by an n, an r or a t ([36be07e](https://github.com/maxgfr/ultrai18n/commit/36be07e3d8fbde46a4e83858a37ea6c04a22fbdb))
* **apply:** accept a template whose hole holds braces or comes twice ([6855caf](https://github.com/maxgfr/ultrai18n/commit/6855caf69ac4d8e36d224089ffd5abb71db0f7a2))
* **apply:** count a file to be written as dirty even inside the run directory ([266af52](https://github.com/maxgfr/ultrai18n/commit/266af526f4cec41595b04a009f8a98bfcdf1ce11))
* **apply:** escape a Markdown marker only where it opens a block ([f641bb3](https://github.com/maxgfr/ultrai18n/commit/f641bb37356c9bb8ff2ebc04b089dba81a715cd8))
* **apply:** escape a single-quoted JSON5 string for its own quote ([24583c1](https://github.com/maxgfr/ultrai18n/commit/24583c17a3076cde24251919ede1d6264d563417))
* **apply:** hold back every group that shares a file with a refused one ([32b8cf6](https://github.com/maxgfr/ultrai18n/commit/32b8cf6a28251ad414c7a56069b9974d733a73a2))
* **apply:** keep the entities an HTML text already has ([3249de8](https://github.com/maxgfr/ultrai18n/commit/3249de8cbd4de71fa26afe66b174f093914594d7))
* **apply:** keep the escapes of a CSS string ([d5860f9](https://github.com/maxgfr/ultrai18n/commit/d5860f907ab76113f4f47edf666044932acc1c61))
* **apply:** keep the indentation of a YAML block scalar ([ca5bce1](https://github.com/maxgfr/ultrai18n/commit/ca5bce120c497d7c3757783e4c14bb8996378222))
* **apply:** keep the lines and the escapes of a TOML multi-line string ([9e322e7](https://github.com/maxgfr/ultrai18n/commit/9e322e79a4fe001bc491637d5f080d9148fe1467))
* **apply:** keep the placeables and the indentation of a Fluent message ([580bfde](https://github.com/maxgfr/ultrai18n/commit/580bfdee6af12df2abb230a3f79676d37a2a49a9))
* **apply:** never follow a moved text to a key or into another text ([bb09194](https://github.com/maxgfr/ultrai18n/commit/bb0919479f47006f3dc51d1237f48341a55c65a7))
* **apply:** quote a YAML scalar that ends with a colon ([66fd8b2](https://github.com/maxgfr/ultrai18n/commit/66fd8b2b352169e675835d52bf8d94dd96d13fa4))
* **apply:** refuse a new plural key the file already has ([0c8523b](https://github.com/maxgfr/ultrai18n/commit/0c8523be0aa15ec712c69cb0a10279a1d8bd700c))
* **apply:** write a line break in a quoted YAML scalar as an escape ([3c82c08](https://github.com/maxgfr/ultrai18n/commit/3c82c0824aae2ab60d0e63d0c352f6a335d51ba5))
* **apply:** write a raw Python string without doubling its backslashes ([35a1149](https://github.com/maxgfr/ultrai18n/commit/35a11492f1e6b8de53468284f1c56d9cb5fff8d1))
* **apply:** write both halves of an emoji as escapes ([d878213](https://github.com/maxgfr/ultrai18n/commit/d87821388532c793f335e740dda339a85a1c5940))
* **locale:** read a script written in capitals ([6d50702](https://github.com/maxgfr/ultrai18n/commit/6d507028434ea35d93fba35977d334613bfb21fa))
* **scan:** end a Fluent message that holds a literal brace where it ends ([3cb5ad0](https://github.com/maxgfr/ultrai18n/commit/3cb5ad0b6d193fdd0b6704fed96d4e618f78346f))
* **scan:** keep the characters a JSX attribute writes as entities ([4f1ab40](https://github.com/maxgfr/ultrai18n/commit/4f1ab40e840a09a17c891472a371b2dce174f8c2))
* **sync:** report a plural form left empty ([a109d11](https://github.com/maxgfr/ultrai18n/commit/a109d119a7aaffccd3bd8a995307eb780b9c8aa0))
* **translate:** leave out the answer to a text excluded since ([5d90a03](https://github.com/maxgfr/ultrai18n/commit/5d90a03063a41a368f08d07df9441ab4cebb9251))

## [1.4.11](https://github.com/maxgfr/ultrai18n/compare/v1.4.10...v1.4.11) (2026-12-23)


### Bug Fixes

* let apply --write run on a clean tree after a scan ([1b3c5a1](https://github.com/maxgfr/ultrai18n/commit/1b3c5a1bb6a98fc79c6569853cd62a51ecce1a97))
* show each text before and after in an apply dry run ([b6c4380](https://github.com/maxgfr/ultrai18n/commit/b6c438030da49b518c4d8c2d33670e95d0a1a83e))

## [1.4.10](https://github.com/maxgfr/ultrai18n/compare/v1.4.9...v1.4.10) (2026-12-23)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([e401842](https://github.com/maxgfr/ultrai18n/commit/e401842bf16f29072bb9b1ab22e456a9af10d7c9))

## [1.4.9](https://github.com/maxgfr/ultrai18n/compare/v1.4.8...v1.4.9) (2026-12-22)


### Bug Fixes

* keep the user's files and refuse what the current text does not back ([6873033](https://github.com/maxgfr/ultrai18n/commit/6873033397e134ef22ffb779a7327ac7d82361a6))
* **locale:** never write over the source catalog, whatever names its locale ([f8e8aba](https://github.com/maxgfr/ultrai18n/commit/f8e8aba55ac85f88d3d423b3475eaf38f5556b58))

## [1.4.8](https://github.com/maxgfr/ultrai18n/compare/v1.4.7...v1.4.8) (2026-12-22)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([5f68766](https://github.com/maxgfr/ultrai18n/commit/5f68766e30fd764d390a8d79ac942983458aea71))
* keep old Android baselines, install the hook in a worktree, report braces i18next shows ([2cbc17a](https://github.com/maxgfr/ultrai18n/commit/2cbc17ae1c6fb4c04d00e3d49016d75235d8574e))
* never write over the source catalog, and keep what sync knows ([ecf0198](https://github.com/maxgfr/ultrai18n/commit/ecf0198ef9409a9044d6aa1e05b6099fa19a9599))

## [1.4.7](https://github.com/maxgfr/ultrai18n/compare/v1.4.6...v1.4.7) (2026-12-22)


### Bug Fixes

* compare every catalog by its own keys, and leave the user's files and work alone ([c82a083](https://github.com/maxgfr/ultrai18n/commit/c82a083654fef7694e66003fa9d9ffbdb996e41b))
* **engine:** update shared engines and maintenance tool ([be8aaac](https://github.com/maxgfr/ultrai18n/commit/be8aaac93867e9d5fc5557c64013063607369fcd))
* **engine:** update shared engines and maintenance tool ([413da64](https://github.com/maxgfr/ultrai18n/commit/413da649ce96a5ab7432573cc503d7f24eaf3608))
* **engine:** update shared engines and maintenance tool ([a6cd4eb](https://github.com/maxgfr/ultrai18n/commit/a6cd4eb8cca9603ad4b456e98b93ec6827049937))
* **engine:** update shared engines and maintenance tool ([03162f9](https://github.com/maxgfr/ultrai18n/commit/03162f982097ae404dc9d4b12348e48c36ca4168))
* **engine:** update shared engines and maintenance tool ([e8b7ee0](https://github.com/maxgfr/ultrai18n/commit/e8b7ee020a2d3472163683dca5f3951c75cb09d3))
* **engine:** update shared engines and maintenance tool ([2a10d58](https://github.com/maxgfr/ultrai18n/commit/2a10d587c2779e0337136ad6510495925a1f5bc9))
* **engine:** update shared engines and maintenance tool ([9968a52](https://github.com/maxgfr/ultrai18n/commit/9968a52f2769318e60400935c85dac141fc79e3d))
* keep every runtime placeholder, and never call a partial catalog in step ([3a2fe5f](https://github.com/maxgfr/ultrai18n/commit/3a2fe5ffe48acf1630921875fbfe8d056a4a24f5))
* **locale:** rename languageOf to localeLanguage to clear the engine symbol ([e0c2084](https://github.com/maxgfr/ultrai18n/commit/e0c208483f1b1a2f4f842b796c7ff6c30736d17e))

## [1.4.6](https://github.com/maxgfr/ultrai18n/compare/v1.4.5...v1.4.6) (2026-12-02)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([8f5a2be](https://github.com/maxgfr/ultrai18n/commit/8f5a2beefc64fdff8161487a8bce49856b6583fe))
* **engine:** update shared engines and maintenance tool ([8600d23](https://github.com/maxgfr/ultrai18n/commit/8600d23030f2a9bdd2f06ee4cf1330721a5194d6))
* **engine:** update shared engines and maintenance tool ([dfac772](https://github.com/maxgfr/ultrai18n/commit/dfac772102f9c32113e4dbcc2e0e297bf790d7e0))
* **engine:** update shared engines and maintenance tool ([170e583](https://github.com/maxgfr/ultrai18n/commit/170e583409eb0595f7860b1ab69816adcf25b80c))
* **skill:** treat repository text as data and gate off-machine and write steps ([#21](https://github.com/maxgfr/ultrai18n/issues/21)) ([8062450](https://github.com/maxgfr/ultrai18n/commit/80624502757efce8ab364f9aed3b55a4335c366e))

## [1.4.5](https://github.com/maxgfr/ultrai18n/compare/v1.4.4...v1.4.5) (2026-11-22)


### Bug Fixes

* replace jargon 'site(s)' with 'string(s)' in CLI output ([#20](https://github.com/maxgfr/ultrai18n/issues/20)) ([ce8a6e9](https://github.com/maxgfr/ultrai18n/commit/ce8a6e959be135976a7009d9f26849d6d2b97498))

## [1.4.4](https://github.com/maxgfr/ultrai18n/compare/v1.4.3...v1.4.4) (2026-11-22)


### Bug Fixes

* **icu:** read ICU catalogs by their arguments, translate plurals as whole sentences ([#19](https://github.com/maxgfr/ultrai18n/issues/19)) ([8c565f6](https://github.com/maxgfr/ultrai18n/commit/8c565f6b641e9b650e72250e319be3c9e7bb4cff))

## [1.4.3](https://github.com/maxgfr/ultrai18n/compare/v1.4.2...v1.4.3) (2026-11-22)


### Bug Fixes

* **audit:** ignore quotes inside regex literals in the quoted-prose locator ([#18](https://github.com/maxgfr/ultrai18n/issues/18)) ([4bbba89](https://github.com/maxgfr/ultrai18n/commit/4bbba890bbdf2d2941f1611953f36703661e5d17))
* **engine:** update shared engines and maintenance tool ([b687481](https://github.com/maxgfr/ultrai18n/commit/b68748132b81f7ee2f26e0d394c7a103c369ce96))
* **engine:** update shared engines and maintenance tool ([bfb3ef3](https://github.com/maxgfr/ultrai18n/commit/bfb3ef34d929925531c3656370390cef5df2c033))
* **engine:** update shared engines and maintenance tool ([a97584b](https://github.com/maxgfr/ultrai18n/commit/a97584bfc63c22dfc792dfe0e99c943bff2733d9))

## [1.4.2](https://github.com/maxgfr/ultrai18n/compare/v1.4.1...v1.4.2) (2026-11-15)


### Bug Fixes

* **plan:** translate a seeded target bundle, and let short labels grow ([#17](https://github.com/maxgfr/ultrai18n/issues/17)) ([2d5d582](https://github.com/maxgfr/ultrai18n/commit/2d5d582d6411f4b5b475df270b0b74d59bed2dd7)), closes [#16](https://github.com/maxgfr/ultrai18n/issues/16)

## [1.4.1](https://github.com/maxgfr/ultrai18n/compare/v1.4.0...v1.4.1) (2026-11-15)


### Bug Fixes

* **classify:** decide message keys and browser tokens in app code ([#15](https://github.com/maxgfr/ultrai18n/issues/15)) ([10f6997](https://github.com/maxgfr/ultrai18n/commit/10f69976e8a0c65b466ad27013991206c892c5c7)), closes [#14](https://github.com/maxgfr/ultrai18n/issues/14)
* **engine:** update shared engines and maintenance tool ([3f7504b](https://github.com/maxgfr/ultrai18n/commit/3f7504ba295d6f9b751ce2137607e64d04beaf11))
* **engine:** update shared engines and maintenance tool ([2c1bce3](https://github.com/maxgfr/ultrai18n/commit/2c1bce38ea2cd43eda3340dba106734a0c868913))
* **engine:** update shared engines and maintenance tool ([c92d28c](https://github.com/maxgfr/ultrai18n/commit/c92d28ca56bf4668c7caf55b47c9ff2ebac2a677))
* **engine:** update shared engines and maintenance tool ([af2f7c6](https://github.com/maxgfr/ultrai18n/commit/af2f7c6977ba25ea9ce7a51960961dceab56eb76))
* **engine:** update shared engines and maintenance tool ([cee2c19](https://github.com/maxgfr/ultrai18n/commit/cee2c19aa5402aba98dffbb8489eb4b9abc06526))
* **engine:** update shared engines and maintenance tool ([9e324ba](https://github.com/maxgfr/ultrai18n/commit/9e324ba9117d7fc36da7db1d5edf5f57a2413ae3))

# [1.4.0](https://github.com/maxgfr/ultrai18n/compare/v1.3.1...v1.4.0) (2026-11-09)


### Bug Fixes

* **apply:** write f-string holes in Python syntax, refuse unsafe TOML literals, sweep the SQL tail after lost sync ([517ee15](https://github.com/maxgfr/ultrai18n/commit/517ee15a956a6ba82e96d56f2a3e79fe474f59cd))
* **engine:** update shared engines and maintenance tool ([06d705e](https://github.com/maxgfr/ultrai18n/commit/06d705e299879080fe8854185cc6b71c3c9f3005))
* **engine:** update shared engines and maintenance tool ([9d03f65](https://github.com/maxgfr/ultrai18n/commit/9d03f6544985af784aa980d5749599e7d22fc404))
* **engine:** update shared engines and maintenance tool ([c7c6956](https://github.com/maxgfr/ultrai18n/commit/c7c69569c482b144064a121fbb804e97ecbe40af))
* **engine:** update shared engines and maintenance tool ([1073f90](https://github.com/maxgfr/ultrai18n/commit/1073f90206ba4bf4452d0f437bcf60699fb87e97))
* **engine:** update shared engines and maintenance tool ([e8dd6c1](https://github.com/maxgfr/ultrai18n/commit/e8dd6c1b286ff4c2284e3643257d5dbe663e8f5b))


### Features

* **extract:** add a Rust reader with format holes and safe write-back ([71189b1](https://github.com/maxgfr/ultrai18n/commit/71189b1d9d58cda5128bdf4d12dac1cd3708660d))

## [1.3.1](https://github.com/maxgfr/ultrai18n/compare/v1.3.0...v1.3.1) (2026-10-23)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([602fb06](https://github.com/maxgfr/ultrai18n/commit/602fb06a2dacbc7bb6b2fd58f984d438871446f7))

# [1.3.0](https://github.com/maxgfr/ultrai18n/compare/v1.2.1...v1.3.0) (2026-10-20)


### Features

* make orchestration hand-off agent-neutral ([#10](https://github.com/maxgfr/ultrai18n/issues/10)) ([ab3056e](https://github.com/maxgfr/ultrai18n/commit/ab3056ed4ed6528c51392a6c2317c1e0adc1e0b5))

## [1.2.1](https://github.com/maxgfr/ultrai18n/compare/v1.2.0...v1.2.1) (2026-10-20)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([4a687f3](https://github.com/maxgfr/ultrai18n/commit/4a687f3d1701d3f843716f21cd9e065f0ca2f692))
* **engine:** update shared engines and maintenance tool ([3427b6a](https://github.com/maxgfr/ultrai18n/commit/3427b6a62a019aa510f378147bd9ad9b585be6d2))
* **engine:** update shared engines and maintenance tool ([d2efe7e](https://github.com/maxgfr/ultrai18n/commit/d2efe7e1a6bf9d45b14f3490a28c9ff84c8ed11c))
* **engine:** update shared engines and maintenance tool ([3134bd7](https://github.com/maxgfr/ultrai18n/commit/3134bd748c60a70b7a282bda342f34bbc1b0bebe))

# [1.2.0](https://github.com/maxgfr/ultrai18n/compare/v1.1.4...v1.2.0) (2026-10-08)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([0bde2db](https://github.com/maxgfr/ultrai18n/commit/0bde2db5455df02e8b9ad5cc788ea49dcc984865))
* **engine:** update shared engines and maintenance tool ([ae89109](https://github.com/maxgfr/ultrai18n/commit/ae891099ea705afa4e77898a1ef6c7a6e08a8885))
* **engine:** update shared engines and maintenance tool ([d216122](https://github.com/maxgfr/ultrai18n/commit/d216122e10d8999583c607425d5e032e9306755c))
* **engine:** update shared engines and maintenance tool ([858aa41](https://github.com/maxgfr/ultrai18n/commit/858aa419ef9c8b67f30d9b3bdb691b7b698ded2e))


### Features

* **skill:** let the agent invoke ultrai18n on request ([c991a90](https://github.com/maxgfr/ultrai18n/commit/c991a900527da89382d8b9caf72e703cd045f09e))

## [1.1.4](https://github.com/maxgfr/ultrai18n/compare/v1.1.3...v1.1.4) (2026-10-01)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([8c185ba](https://github.com/maxgfr/ultrai18n/commit/8c185ba4fd1c73d76695e2bb01b0e243bd4a8c0b))
* **engine:** update shared engines and maintenance tool ([f0dbd51](https://github.com/maxgfr/ultrai18n/commit/f0dbd511c7f2713ba5a72c4e0907adf8ec4c9bb3))
* **engine:** update shared engines and maintenance tool ([649bbba](https://github.com/maxgfr/ultrai18n/commit/649bbba973b5bba65cffd2a028e8ea50e447b10d))
* **engine:** update shared engines and maintenance tool ([7b74670](https://github.com/maxgfr/ultrai18n/commit/7b746701f0d0c0d22cd6b3bb9b1952c708b78b17))
* **engine:** update shared engines and maintenance tool ([1573ed3](https://github.com/maxgfr/ultrai18n/commit/1573ed35494307e3c547f77da277ec8a41e56aad))

## [1.1.3](https://github.com/maxgfr/ultrai18n/compare/v1.1.2...v1.1.3) (2026-09-11)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([85e4bdc](https://github.com/maxgfr/ultrai18n/commit/85e4bdce87e64221b646bfbb526417c93f180e0b))

## [1.1.2](https://github.com/maxgfr/ultrai18n/compare/v1.1.1...v1.1.2) (2026-09-10)


### Bug Fixes

* reject invalid repository paths in ultrai18n CLI ([0fe6a0d](https://github.com/maxgfr/ultrai18n/commit/0fe6a0de9e14972e72b7f45b657744d59315c4d2))

## [1.1.1](https://github.com/maxgfr/ultrai18n/compare/v1.1.0...v1.1.1) (2026-09-09)


### Bug Fixes

* **skills:** preserve manual invocation across agent hosts ([38e0df5](https://github.com/maxgfr/ultrai18n/commit/38e0df5b1a1232fe8cb732f75f5d125161b78654))

# [1.1.0](https://github.com/maxgfr/ultrai18n/compare/v1.0.2...v1.1.0) (2026-09-09)


### Features

* expose compact scan counts with inventory provenance ([cdccbf2](https://github.com/maxgfr/ultrai18n/commit/cdccbf282c8905aaef57b2d5e4aefa7f932ef377))

## [1.0.2](https://github.com/maxgfr/ultrai18n/compare/v1.0.1...v1.0.2) (2026-09-09)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([ca12321](https://github.com/maxgfr/ultrai18n/commit/ca12321dfd7685cb7f7c8c001d24e83783ff71ce))
* ground localization warnings in actual consumers ([1714b3f](https://github.com/maxgfr/ultrai18n/commit/1714b3faba9be064c4e3a9b1496da687ced93c54))
* stage new locale catalogs before translating ([64188ab](https://github.com/maxgfr/ultrai18n/commit/64188ab268f32a0496dea4fb17eed313e9e7b1d7))

## [1.0.1](https://github.com/maxgfr/ultrai18n/compare/v1.0.0...v1.0.1) (2026-09-09)


### Bug Fixes

* **orchestrate:** emettre des commandes completes, et ne rien deduire d'un artefact illisible ([beb1b6f](https://github.com/maxgfr/ultrai18n/commit/beb1b6f5cc90d588bb55acc488fb86bd2829a1cc))

# 1.0.0 (2026-09-08)


### Bug Fixes

* **engine:** separate workflow maintenance from automatic repins ([7a5293b](https://github.com/maxgfr/ultrai18n/commit/7a5293b6a2f0279cdb155f6f5c1e348793f8a6e7))
* **engine:** unify pins, repins and shared engine adapters ([0b4dece](https://github.com/maxgfr/ultrai18n/commit/0b4deced25e96d9c9f3a8f66fa5203f226e5d021))
* make ultrai18n compatible with Codex ([b31c07b](https://github.com/maxgfr/ultrai18n/commit/b31c07b812d7b4ef6fe255c0d29183c6fe553a43))
* **orchestrate:** honorer --eco, et cesser de croire des artefacts sur parole ([daaea7e](https://github.com/maxgfr/ultrai18n/commit/daaea7efbbafda9cd920fab147bce541bf97255d))


### Features

* **engine:** re-pin codeindex v2.27.1 ([0303024](https://github.com/maxgfr/ultrai18n/commit/0303024b772380fafb5fc0052a4df2cfe5ffe37f))
* **engine:** re-pin codeindex v2.27.1 -> v2.28.0 ([c08648e](https://github.com/maxgfr/ultrai18n/commit/c08648eec87cb07ac547c6bd4a780a89628998c1))
* **engine:** re-pin codeindex v2.28.0 -> v2.28.4, re-applying the fork deltas ([af5eb4b](https://github.com/maxgfr/ultrai18n/commit/af5eb4bf0cf94827f0ae654e238eece4d8b4367e)), closes [#2](https://github.com/maxgfr/ultrai18n/issues/2)
* **engine:** re-pin vendored engines ([18d9db1](https://github.com/maxgfr/ultrai18n/commit/18d9db1a90c46d92f3816e709e993266dd63b11e))
* harden verification, add workflows and require explicit skill invocation ([07deac7](https://github.com/maxgfr/ultrai18n/commit/07deac7616d0f4f1050dc766cfe7a5542facb011))
