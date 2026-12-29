import { UnauthorizedException } from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";

export function assertCron(authorization: unknown) {
  const secret = process.env.CRON_SECRET || "";
  const given = Buffer.from(
    typeof authorization === "string" ? authorization : "",
  );
  const expected = Buffer.from(`Bearer ${secret}`);
  if (
    secret.length < 16 ||
    given.length !== expected.length ||
    !timingSafeEqual(given, expected)
  )
    throw new UnauthorizedException();
}
