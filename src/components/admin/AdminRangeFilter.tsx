"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { RANGE_OPTIONS, type RangeKey } from "@/lib/admin/range";

export function AdminRangeFilter({
  activeKey,
  from,
  to,
}: {
  activeKey: RangeKey;
  from: string;
  to: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  const push = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    next.delete("page");
    startTransition(() => {
      router.push(`${pathname}?${next.toString()}`);
    });
  };

  return (
    <div className="filters" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(130px, max-content))" }}>
      <label>
        Period
        <select
          value={activeKey}
          disabled={pending}
          onChange={(event) => {
            const value = event.target.value as RangeKey;
            if (value === "custom") {
              push({ range: "custom", from, to });
              return;
            }
            push({ range: value, from: null, to: null });
          }}
        >
          {RANGE_OPTIONS.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {activeKey === "custom" ? (
        <>
          <label>
            From
            <input
              type="date"
              value={from}
              max={to}
              disabled={pending}
              onChange={(event) => push({ range: "custom", from: event.target.value })}
            />
          </label>
          <label>
            To
            <input
              type="date"
              value={to}
              min={from}
              disabled={pending}
              onChange={(event) => push({ range: "custom", to: event.target.value })}
            />
          </label>
        </>
      ) : null}
    </div>
  );
}
