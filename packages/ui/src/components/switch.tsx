"use client";

import * as React from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { cn } from "../lib/cn";

export const Switch = React.forwardRef<
  React.ComponentRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitive.Root
    ref={ref}
    className={cn(
      "gx:peer gx:inline-flex gx:h-6 gx:w-11 gx:shrink-0 gx:cursor-pointer gx:items-center gx:rounded-full gx:border gx:border-gx-border gx:bg-gx-elevated gx:transition-colors gx:focus-visible:outline-2 gx:focus-visible:outline-offset-2 gx:focus-visible:outline-gx-teal gx:disabled:cursor-not-allowed gx:disabled:opacity-50 gx:data-[state=checked]:bg-gx-teal",
      className,
    )}
    {...props}
  >
    <SwitchPrimitive.Thumb className="gx:pointer-events-none gx:block gx:h-5 gx:w-5 gx:rounded-full gx:bg-white gx:shadow-sm gx:transition-transform gx:data-[state=checked]:translate-x-5 gx:data-[state=unchecked]:translate-x-0.5" />
  </SwitchPrimitive.Root>
));
Switch.displayName = SwitchPrimitive.Root.displayName;
