/** The account: POST /login and GET /infos/user. */

import { bool, num, obj, str } from "./fields";

export interface LoginResult {
  token: string;
  base_url: string | null;
  allowed_downloads: number | null;
  level: string | null;
  vip: boolean;
}

export function parseLogin(raw: unknown): LoginResult {
  const r = obj(raw);
  const token = str(r.token);
  if (!token) throw new Error("Unexpected response from the OpenSubtitles API: login returned no token.");
  const user = obj(r.user);
  return {
    token,
    base_url: str(r.base_url),
    allowed_downloads: num(user.allowed_downloads),
    level: str(user.level),
    vip: bool(user.vip),
  };
}

export interface UserInfo {
  allowed_downloads: number | null;
  downloads_count: number | null;
  remaining_downloads: number | null;
  level: string | null;
  vip: boolean;
}

export function parseUserInfo(raw: unknown): UserInfo {
  const d = obj(obj(raw).data);
  return {
    allowed_downloads: num(d.allowed_downloads),
    downloads_count: num(d.downloads_count),
    remaining_downloads: num(d.remaining_downloads),
    level: str(d.level),
    vip: bool(d.vip),
  };
}
