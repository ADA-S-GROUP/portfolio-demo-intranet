import { DEMO } from "@/demo/config";

/** Démo : logo typographique neutre (aucune marque réelle). */
export function Logo({ light = false, className = "" }: { light?: boolean; className?: string }) {
  return (
    <span className={`brand-mark ${light ? "brand-mark-light" : ""} ${className}`}>
      <span className="brand-glyph" aria-hidden="true" />
      <span className="brand-name">{DEMO.brand}</span>
    </span>
  );
}
