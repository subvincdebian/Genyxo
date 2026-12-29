import { applyDecorators } from "@nestjs/common";
import {
  IsString,
  MaxLength,
  MinLength,
  registerDecorator,
} from "class-validator";

export const PASSWORD_COST = 12;
const MAX_BYTES = 72;

const FitsBcrypt = () => (target: object, propertyName: string | symbol) =>
  registerDecorator({
    name: "fitsBcrypt",
    target: target.constructor,
    propertyName: String(propertyName),
    options: { message: "Password must be at most 72 characters long." },
    validator: {
      validate: (value: unknown) =>
        typeof value === "string" &&
        Buffer.byteLength(value, "utf8") <= MAX_BYTES,
    },
  });

export const NewPassword = () =>
  applyDecorators(
    IsString({ message: "Password must be text." }),
    MinLength(8, { message: "Password must be at least 8 characters long." }),
    FitsBcrypt(),
  );

export const CurrentPassword = () =>
  applyDecorators(
    IsString(),
    MaxLength(1_024, { message: "Password is too long." }),
  );
