// What the server is told when it starts. None of it is secret.
import { readOwner } from "../shared/sign.ts";

export interface Config {
  /** Where people find the page, without a slash at the end. */
  address: string;
  /** The public key of whoever may change the page and fetch reports. */
  owner: string;
  port: number;
  data: string;
  /** A folder with page.yaml, for those who keep it in Git. Without it, the page is published. */
  folder: string | null;
  /** How many proxies stand in front and add X-Forwarded-For. */
  proxies: number;
  limits: Limits;
}
export interface Limits {
  /** Reports from one address in an hour. From this many in a day, the calculation gets harder. */
  hour: number;
  day: number;
  /** How hard the calculation is, in bits. 18 takes a phone a second or two. */
  work: number;
  /** Days until a report that nobody fetched is deleted, and until a box without news is. */
  unread: number;
  quiet: number;
  /** All that may lie on the disk, in megabytes. */
  disk: number;
}

const FIRST: Limits = { hour: 5, day: 200, work: 18, unread: 30, quiet: 365, disk: 5000 };

export function readConfig(env: Record<string, string | undefined>): Config {
  const wrong: string[] = [];
  const number = (name: string, usual: number, least: number, most: number) => {
    const text = env[name]?.trim();
    const n = text ? Number(text) : usual;
    if (!Number.isInteger(n) || n < least || n > most) wrong.push(`${name} has to be a number from ${least} to ${most}.`);
    return n;
  };
  let address = env.ADDRESS?.trim() ?? "";
  if (address && !/^https?:\/\//.test(address)) address = `https://${address}`;
  let url: URL | null = null;
  try {
    url = new URL(address);
  } catch {
    wrong.push("ADDRESS has to say where people find the page, such as security.example.com.");
  }
  if (url && url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) wrong.push("ADDRESS has to begin with https://. Browsers only seal a report on a page that arrived safely.");
  if (url && (url.pathname !== "/" || url.search)) wrong.push("ADDRESS has to be a name of its own, without anything after it.");
  const owner = env.OWNER?.trim() ?? "";
  try {
    readOwner(owner);
  } catch {
    wrong.push("OWNER has to be your public key, which begins with flawtrail1. Flawtrail shows it, and so does `pnpm desk setup`.");
  }
  const config: Config = {
    address: url?.origin ?? "",
    owner,
    port: number("PORT", 8080, 0, 65535),
    data: env.DATA?.trim() || "data",
    folder: env.PAGE?.trim() || null,
    proxies: number("PROXIES", 0, 0, 5),
    limits: { hour: number("LIMIT_HOUR", FIRST.hour, 1, 10_000), day: number("LIMIT_DAY", FIRST.day, 1, 100_000), work: number("LIMIT_WORK", FIRST.work, 0, 24), unread: number("LIMIT_UNREAD_DAYS", FIRST.unread, 1, 365), quiet: number("LIMIT_QUIET_DAYS", FIRST.quiet, 30, 3650), disk: number("LIMIT_DISK_MB", FIRST.disk, 50, 1_000_000) },
  };
  if (wrong.length) throw new Error(`The page can't start:\n${wrong.map((w) => `  ${w}`).join("\n")}`);
  return config;
}
