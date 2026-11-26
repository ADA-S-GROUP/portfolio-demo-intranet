"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Recherche dans les questions-réponses d'une fiche de pitch (`[data-faq-root]`, questions = `details.pitch-faq`,
 * rubriques = `h3.pitch-cat`) : tous les mots, sans accents ; les questions trouvées s'ouvrent.
 */
export function FaqSearch() {
  const [q, setQ] = useState("");
  // Rendue dans l'emplacement `.pitch-search-slot` du fragment (juste avant les questions), une fois la page chargée.
  const [slot, setSlot] = useState<Element | null>(null);
  useEffect(() => setSlot(document.querySelector(".pitch-search-slot")), []);
  const [count, setCount] = useState<{ shown: number; total: number } | null>(null);

  useEffect(() => {
    const root = document.querySelector("[data-faq-root]");
    if (!root) return;
    const words = norm(q).split(/\s+/).filter(Boolean);
    const items = Array.from(root.querySelectorAll<HTMLDetailsElement>("details.pitch-faq"));
    let shown = 0;
    for (const d of items) {
      const hit = words.every((w) => norm(d.textContent ?? "").includes(w));
      d.hidden = !hit;
      if (hit) shown++;
      if (words.length) d.open = hit;
    }
    // Une rubrique sans question visible disparaît.
    for (const h of Array.from(root.querySelectorAll<HTMLElement>("h3.pitch-cat"))) {
      let el = h.nextElementSibling;
      let any = false;
      while (el && !el.matches("h3.pitch-cat")) {
        if (el.matches("details.pitch-faq") && !(el as HTMLElement).hidden) any = true;
        el = el.nextElementSibling;
      }
      h.hidden = !any;
    }
    setCount({ shown, total: items.length });
  }, [q]);

  const toggleAll = (open: boolean) => {
    document.querySelectorAll<HTMLDetailsElement>("[data-faq-root] details.pitch-faq").forEach((d) => {
      if (!d.hidden) d.open = open;
    });
  };

  if (!slot) return null;
  return createPortal(
    <div className="pitch-search">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher une question : PEA, OVH, commission, sortie…" aria-label="Chercher dans les questions et réponses" />
      <span className="pitch-search-count">{count ? (q ? `${count.shown} question${count.shown > 1 ? "s" : ""} sur ${count.total}` : `${count.total} questions`) : ""}</span>
      <button type="button" className="btn-link" onClick={() => toggleAll(true)}>Tout déplier</button>
      <button type="button" className="btn-link" onClick={() => toggleAll(false)}>Tout replier</button>
    </div>,
    slot,
  );
}
