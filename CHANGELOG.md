## [1.1.3](https://github.com/ladamczyk-it/react-compiler-profiler/compare/v1.1.2...v1.1.3) (2026-12-13)


### Bug Fixes

* allow @rolldown/plugin-babel ^0.2.0 || ^0.3.0 peer range ([0f1bb01](https://github.com/ladamczyk-it/react-compiler-profiler/commit/0f1bb0133b578005e59d7bcc4514ba3b280f0f13))

## [1.1.2](https://github.com/ladamczyk-it/react-compiler-profiler/compare/v1.1.1...v1.1.2) (2026-12-13)


### Bug Fixes

* sync with cli-template, narrow Vite 8 scope, drop peer-deps checks and add usage stats ([d433e2d](https://github.com/ladamczyk-it/react-compiler-profiler/commit/d433e2da4f900824ad3d69400e9523f1e36c0b91))

## [1.1.1](https://github.com/ladamczyk-it/react-compiler-profiler/compare/v1.1.0...v1.1.1) (2026-08-12)


### Bug Fixes

* packages bump + rolldown migration ([59d08de](https://github.com/ladamczyk-it/react-compiler-profiler/commit/59d08ded4579cf1c250e04b55d08e6aabfe46dd0))

# [1.1.0](https://github.com/ladamczyk-it/react-compiler-profiler/compare/v1.0.0...v1.1.0) (2026-07-28)


### Bug Fixes

* mark every peer optional and drop the @babel/core requirement ([4c2623b](https://github.com/ladamczyk-it/react-compiler-profiler/commit/4c2623b502033c11929a1f9694e2876998d7214e))
* stop declaring @rolldown/plugin-babel as a peer ([d1849c1](https://github.com/ladamczyk-it/react-compiler-profiler/commit/d1849c1bb7c5a1f14a33bfb02a240d2dc09d1032))


### Features

* support Vite 7 via @vitejs/plugin-react v5 ([2f9ea43](https://github.com/ladamczyk-it/react-compiler-profiler/commit/2f9ea43642447206085993308333ab51c6d1ab08))

# 1.0.0 (2026-07-25)


### Bug Fixes

* stop bundling peer dependencies into the CLI binary ([6cf23e1](https://github.com/ladamczyk-it/react-compiler-profiler/commit/6cf23e1d348edd095d907daf52eef67f5291eb6c))


### Features

* add config loading, validation and preflight helpers ([2d93bec](https://github.com/ladamczyk-it/react-compiler-profiler/commit/2d93bec96eb175cecc15e70f531b190223876dab))
* add reactCompilerToggle Vite plugin and demo-app fixture ([925aa69](https://github.com/ladamczyk-it/react-compiler-profiler/commit/925aa69fe7fa9048335d6de16cb82de2cda560b2))
* build both variants programmatically and serve them ([4620736](https://github.com/ladamczyk-it/react-compiler-profiler/commit/4620736f5509528cca01d5c164448756b37eef14))
* playwright runner and page-level metric capture ([3c60297](https://github.com/ladamczyk-it/react-compiler-profiler/commit/3c60297bec263e065efc76d7a8c94b4addd69f31))
* scenario coverage and the self-contained HTML report ([1bcf04b](https://github.com/ladamczyk-it/react-compiler-profiler/commit/1bcf04b897d5ea46bfd2f28737440fecd609dd04))
* stats, diff, report.json and the end-to-end orchestrator ([bd58337](https://github.com/ladamczyk-it/react-compiler-profiler/commit/bd58337f5d6d4d8417e2ce7bf5f87dec1c15cf9f))
* variance warnings and peer dependency version checks ([bfa1334](https://github.com/ladamczyk-it/react-compiler-profiler/commit/bfa1334ecd268b3b72571b50d28637b9a6d2b8ce))
