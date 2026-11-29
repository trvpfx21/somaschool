"use client";

import type { ReactNode } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "cn";

interface FormSelectProps<T extends string> {
  value: T | "";
  onValueChange: (value: T) => void;
  options: { value: T; label: string; disabled?: boolean }[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
}

/** Controlled select with an explicit placeholder; Base UI select renders the item label. */
export function FormSelect<T extends string>({
  value,
  onValueChange,
  options,
  placeholder = "Choose…",
  className,
  disabled,
  ...aria
}: FormSelectProps<T>) {
  return (
    <Select
      value={value || null}
      onValueChange={(next) => next && onValueChange(next as T)}
      disabled={disabled}
      // Base UI renders the raw value in the trigger unless it is told how to
      // turn it into a label — without this every select showed the record id
      // (cls_…, usr_…) instead of the label the user picked.
      itemToStringLabel={(itemValue) =>
        options.find((option) => option.value === itemValue)?.label ?? String(itemValue ?? "")
      }
    >
      <SelectTrigger className={cn("w-full", className)} aria-label={aria["aria-label"]}>
        {value ? <SelectValue /> : <span className="text-muted-foreground">{placeholder}</span>}
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function PageActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}
