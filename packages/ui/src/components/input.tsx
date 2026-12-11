"use client";

import * as React from "react";
import { cn } from "../lib/cn";

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = "text", ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      "gx:flex gx:h-11 gx:w-full gx:rounded-[var(--radius-gx-sm)] gx:border gx:border-gx-border gx:bg-gx-surface gx:px-3.5 gx:py-2 gx:text-sm gx:text-gx-text gx:placeholder:text-gx-text-2 gx:transition-colors gx:focus-visible:border-gx-teal gx:focus-visible:outline-2 gx:focus-visible:outline-offset-0 gx:focus-visible:outline-gx-teal/40 gx:disabled:cursor-not-allowed gx:disabled:opacity-50",
      className,
    )}
    {...props}
  />
));
Input.displayName = "Input";
