"use client";
import { useMemo } from "react";
import { useLanguage } from "@/shared/i18n";
import { StaffError } from "./api";

export type Words = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export function useWords(): Words {
  const { t } = useLanguage();
  return useMemo(
    () => (key, values) =>
      Object.entries(values ?? {}).reduce(
        (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
        t(`staff.${key}`, key),
      ),
    [t],
  );
}

const KNOWN: readonly [RegExp, string][] = [
  [/code is wrong/i, "error_code"],
  [/too many/i, "error_attempts"],
  [/last active owner/i, "error_last_owner"],
  [/only an owner/i, "error_owner_only"],
  [/another owner/i, "error_other_owner"],
  [/no confirmed account/i, "error_no_account"],
  [/already on the team/i, "error_on_team"],
  [/credits at a time/i, "error_gift_each"],
  [/credits a day/i, "error_gift_day"],
  [/yourself/i, "error_gift_self"],
  [/on the team/i, "error_block_team"],
  [/limit for one account/i, "error_spend"],
  [/attach a picture|1\.4 MB|up to 3 files/i, "error_files"],
];

export function explain(error: unknown, words: Words) {
  if (error instanceof StaffError) {
    const known = KNOWN.find(([pattern]) => pattern.test(error.message));
    if (known) return words(known[1]);
    if (error.status === 429) return words("error_attempts");
    if (error.status === 403) return words("error_forbidden");
    if (error.status < 500 && error.message) return error.message;
  }
  return words("error_general");
}
