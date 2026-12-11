"use client";

import * as React from "react";
import * as ScrollAreaPrimitive from "@radix-ui/react-scroll-area";
import { cn } from "../lib/cn";

export const ScrollArea = React.forwardRef<
  React.ComponentRef<typeof ScrollAreaPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root>
>(({ className, children, ...props }, ref) => (
  <ScrollAreaPrimitive.Root
    ref={ref}
    className={cn("gx:relative gx:overflow-hidden", className)}
    {...props}
  >
    <ScrollAreaPrimitive.Viewport className="gx:h-full gx:w-full gx:rounded-[inherit]">
      {children}
    </ScrollAreaPrimitive.Viewport>
    <ScrollAreaPrimitive.Scrollbar
      orientation="vertical"
      className="gx:flex gx:w-2 gx:touch-none gx:select-none gx:p-0.5 gx:transition-colors"
    >
      <ScrollAreaPrimitive.Thumb className="gx:relative gx:flex-1 gx:rounded-full gx:bg-gx-border-strong" />
    </ScrollAreaPrimitive.Scrollbar>
    <ScrollAreaPrimitive.Corner />
  </ScrollAreaPrimitive.Root>
));
ScrollArea.displayName = ScrollAreaPrimitive.Root.displayName;
