"use client";

import { usePathname } from "next/navigation";

/** Liste des profils de démo, envoyée dès qu'on en choisit un. */
export function DemoProfileSelect({ current, options }: { current: string; options: { value: string; label: string }[] }) {
  const path = usePathname();
  return (
    <>
      <input type="hidden" name="back" value={path} />
      <select id="demo-profile" name="profile" defaultValue={current} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </>
  );
}
