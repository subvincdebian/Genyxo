import { Resolver } from "node:dns/promises";

const SHARED_MAIL = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "ymail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "gmx.com",
  "gmx.de",
  "gmx.net",
  "web.de",
  "t-online.de",
  "mail.com",
  "zoho.com",
  "yandex.com",
  "yandex.ru",
  "mail.ru",
  "bk.ru",
  "inbox.ru",
  "list.ru",
  "rambler.ru",
  "ukr.net",
  "i.ua",
  "meta.ua",
  "orange.fr",
  "free.fr",
  "laposte.net",
  "qq.com",
  "163.com",
  "126.com",
  "fastmail.com",
  "tutanota.com",
  "tuta.com",
  "hey.com",
]);

export const isSharedMailDomain = (domain: string) =>
  SHARED_MAIL.has(domain.toLowerCase());

export const emailDomain = (email: string) =>
  email.slice(email.lastIndexOf("@") + 1).toLowerCase();

export async function readDomainRecords(domain: string): Promise<string[]> {
  const resolver = new Resolver({ timeout: 4000, tries: 2 });
  try {
    return (await resolver.resolveTxt(domain)).map((parts) => parts.join(""));
  } catch {
    return [];
  }
}
