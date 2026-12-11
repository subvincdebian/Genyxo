import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/cn";

const badgeVariants = cva(
  "gx:inline-flex gx:items-center gx:gap-1 gx:rounded-full gx:border gx:px-2.5 gx:py-0.5 gx:text-xs gx:font-medium gx:transition-colors",
  {
    variants: {
      variant: {
        default: "gx:border-gx-border gx:bg-gx-elevated gx:text-gx-text",
        accent: "gx:border-gx-teal/40 gx:bg-gx-teal/15 gx:text-gx-mint",
        muted: "gx:border-gx-border gx:bg-transparent gx:text-gx-text-2",
        danger: "gx:border-gx-danger/40 gx:bg-gx-danger/15 gx:text-gx-danger",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
