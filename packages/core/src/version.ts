/** The version, from packages/core/package.json: the one place a release changes it. The binary embeds it. */

import pkg from "../package.json" with { type: "json" };

export const VERSION: string = pkg.version;
export const USER_AGENT = `subs v${VERSION}`;
