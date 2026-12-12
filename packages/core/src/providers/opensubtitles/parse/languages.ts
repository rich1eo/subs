/** Languages from GET /infos/languages. */

import { arr, obj, str } from "./fields";

export interface Language {
  code: string;
  name: string;
}

export function parseLanguages(raw: unknown): Language[] {
  const out: Language[] = [];
  for (const item of arr(obj(raw).data)) {
    const o = obj(item);
    const code = str(o.language_code);
    if (code) out.push({ code, name: str(o.language_name) ?? code });
  }
  return out;
}
