# Changelog

## [0.2.2](https://github.com/rich1eo/subs/compare/v0.2.1...v0.2.2) (2026-12-19)

### Performance

* compile the binary ahead of time with bun compile --trim ([b7d96f3](https://github.com/rich1eo/subs/commit/b7d96f37f5ab3b47b5b766fb73f75a948e61dc24))

## [0.2.1](https://github.com/rich1eo/subs/compare/v0.2.0...v0.2.1) (2026-12-14)

### Bug fixes

* **cli/login:** read the API key without echo ([5a263be](https://github.com/rich1eo/subs/commit/5a263bed3d94bea8a5388facde44adeae25b94f0))
* keep all secrets in one Keychain entry, read only when needed ([ec21615](https://github.com/rich1eo/subs/commit/ec21615d4b8b47bc44250b38e60583aefbd90f55))

## [0.2.0](https://github.com/rich1eo/subs/compare/v0.1.0...v0.2.0) (2026-12-13)

### Features

* add subs sync to fix subtitle timing from the video's own track ([84795e6](https://github.com/rich1eo/subs/commit/84795e64f0bbd295ee3df97fde365cb8a9d71fef))

### Bug fixes

* **core:** make sync try every track, guard the backup and ignore noise ([85f45d1](https://github.com/rich1eo/subs/commit/85f45d1f079a2c2355a9068a58ad3cb3f2ff6d30))

## 0.1.0 (2026-12-13)

### Features

* **cli:** add subs skill to show and install the agent skill ([9b47ea7](https://github.com/rich1eo/subs/commit/9b47ea7e6bd274053a8f4a2159c090c0711c1025))
* **cli:** show uploader and subtitle page link in result tables ([fd24dc0](https://github.com/rich1eo/subs/commit/fd24dc0c0e3afbfae2222b7c99608cc8e439c76d))
