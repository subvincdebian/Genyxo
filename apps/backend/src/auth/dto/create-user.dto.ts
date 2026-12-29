import {
  IsEmail,
  IsNotEmpty,
  IsString,
  IsOptional,
  MaxLength,
} from "class-validator";
import { Transform } from "class-transformer";
import { NewPassword } from "./password";

export class CreateUserDto {
  @IsNotEmpty({ message: "Email cannot be empty." })
  @IsEmail({}, { message: "Invalid email format." })
  @MaxLength(254, { message: "Email address is too long." })
  @Transform(({ value }) =>
    typeof value === "string" ? value.toLowerCase().trim() : value,
  )
  email!: string;

  @IsNotEmpty({ message: "Password cannot be empty." })
  @NewPassword()
  password!: string;

  @IsString()
  @IsNotEmpty({ message: "Name is required." })
  @MaxLength(50, { message: "Name must be 50 characters or fewer." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name!: string;

  @IsOptional()
  @IsString()
  referralCode?: string;
}
