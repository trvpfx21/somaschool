"use client";

import NextLink from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";

type ButtonProps = ComponentProps<typeof Button>;

/** Link styled as a button. Base UI uses `render` instead of Radix's `asChild`. */
export function LinkButton({
  href,
  children,
  ...props
}: Omit<ButtonProps, "children"> & { href: string; children?: ReactNode }) {
  return (
    <Button {...props} render={<NextLink href={href} />}>
      {children}
    </Button>
  );
}
