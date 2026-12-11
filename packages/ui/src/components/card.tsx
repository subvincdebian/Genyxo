import * as React from "react";
import { cn } from "../lib/cn";

export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "gx:rounded-[var(--radius-gx-md)] gx:border gx:border-gx-border gx:bg-gx-surface gx:text-gx-text",
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("gx:flex gx:flex-col gx:gap-1.5 gx:p-5", className)} {...props} />;
}

export function CardContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("gx:p-5 gx:pt-0", className)} {...props} />;
}
