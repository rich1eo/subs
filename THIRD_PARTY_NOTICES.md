# Third-party notices

subs itself is MIT-licensed (see [LICENSE](LICENSE)). The prebuilt binaries on the
[releases page](https://github.com/rich1eo/subs/releases) also contain the software below. All of subs' source is in
this repository, and `bun run build` rebuilds the binary, so any of these parts can be changed or replaced and the
binary built again.

## Bun runtime

`bun build --compile` puts the [Bun](https://bun.com) runtime into the binary. Bun is MIT-licensed and statically links
JavaScriptCore and parts of WebKit, which are LGPL-2 licensed, and other components under their own licences. Bun's
licence page lists them all, with the source of its WebKit fork and how to relink it:
<https://bun.com/docs/project/licensing>.

## JavaScript packages

| Package                                                   | Licence  | Used for                                     |
| --------------------------------------------------------- | -------- | -------------------------------------------- |
| [guessit-js](https://github.com/opensubtitles/guessit-js) | LGPL-3.0 | reading title, season and episode from names |
| [chardet](https://github.com/runk/node-chardet)           | MIT      | detecting a subtitle file's encoding         |
| [iconv-lite](https://github.com/pillarjs/iconv-lite)      | MIT      | converting between encodings                 |
| [safer-buffer](https://github.com/ChALkeR/safer-buffer)   | MIT      | a dependency of iconv-lite                   |

guessit-js is used unmodified, as published on npm. Its source and licence text are at the link above.

## Adapted code

The OpenSubtitles API client's request rules, error mapping and ranking are adapted from the
[OpenSubtitles MCP server](https://github.com/opensubtitles/mcp.opensubtitles.com) (MIT, © 2024 OpenSubtitles). The
OpenSubtitles hash follows [oshash](https://github.com/opensubtitles/oshash) (MIT).
