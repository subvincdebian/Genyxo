"use client";

import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/cn";

export const buttonVariants = cva(
  "gx:inline-flex gx:items-center gx:justify-center gx:gap-2 gx:whitespace-nowrap gx:rounded-full gx:font-medium gx:transition-colors gx:duration-150 gx:focus-visible:outline-2 gx:focus-visible:outline-offset-2 gx:focus-visible:outline-gx-teal gx:disabled:pointer-events-none gx:disabled:opacity-50 gx:cursor-pointer gx:select-none",
  {
    variants: {
      variant: {
        primary:
          "gx:bg-gx-mint gx:text-gx-ink gx:hover:bg-gx-paper gx:active:opacity-90",
        secondary:
          "gx:bg-gx-elevated gx:text-gx-text gx:border gx:border-gx-border gx:hover:bg-gx-hover",
        outline:
          "gx:border gx:border-gx-border-strong gx:bg-transparent gx:text-gx-text gx:hover:bg-gx-hover",
        ghost: "gx:bg-transparent gx:text-gx-text gx:hover:bg-gx-hover",
        danger:
          "gx:border gx:border-gx-danger/40 gx:bg-gx-danger/10 gx:text-gx-danger gx:hover:bg-gx-danger/20",
      },
      size: {
        sm: "gx:h-8 gx:px-3 gx:text-xs",
        md: "gx:h-10 gx:px-4 gx:text-sm",
        lg: "gx:h-11 gx:px-6 gx:text-sm",
        icon: "gx:h-10 gx:w-10 gx:p-0",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  busy?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, busy = false, disabled, children, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        disabled={disabled || busy}
        aria-busy={busy || undefined}
        {...props}
      >
        {children}
      </Comp>
    );
  },
);
Button.displayName = "Button";
