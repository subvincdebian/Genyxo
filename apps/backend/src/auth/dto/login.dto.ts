import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  Matches,
  MaxLength,
} from "class-validator";
import { CurrentPassword } from "./password";
import { Transform } from "class-transformer";

export class LoginDto {
  @IsNotEmpty({ message: "Email cannot be empty." })
  @IsEmail({}, { message: "Invalid email format." })
  @MaxLength(254, { message: "Email address is too long." })
  @Transform(({ value }) =>
    typeof value === "string" ? value.toLowerCase().trim() : value,
  )
  email!: string;

  @IsNotEmpty({ message: "Password cannot be empty." })
  @CurrentPassword()
  password!: string;

  @IsOptional()
  @Matches(/^\d{6}$/, { message: "Enter the 6-digit code from the email." })
  code?: string;
}
