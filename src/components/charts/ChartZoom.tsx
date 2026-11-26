"use client";

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";

export type ZoomItem = { key: string; title: string; aside: string; zoomTitle: string; small: ReactNode; large: ReactNode };
type Tip = { text: string; x: number; y: number; flip: boolean };

/**
 * Info-bulle des graphiques : on survole un élément portant `data-tip` (texte sur plusieurs lignes, séparées par
 * « \n »), la bulle suit la souris. Les graphiques restent rendus côté serveur ; seul le survol est géré ici.
 */
export function useTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const onMouseMove = (e: MouseEvent) => {
    const el = (e.target as Element).closest?.("[data-tip]");
    const text = el?.getAttribute("data-tip");
    // Près du bord droit, la bulle passe à gauche de la souris pour rester visible.
    setTip(text ? { text, x: e.clientX, y: e.clientY, flip: e.clientX > window.innerWidth - 300 } : null);
  };
  const bubble = tip && (
    <div className={tip.flip ? "ct-tip ct-tip-flip" : "ct-tip"} style={{ left: tip.x, top: tip.y }} role="status">
      {tip.text.split("\n").map((l, i) => (i === 0 ? <strong key={i}>{l}</strong> : <span key={i}>{l}</span>))}
    </div>
  );
  return { onMouseMove, onMouseLeave: () => setTip(null), bubble };
}

/**
 * Grille de vignettes de graphiques. Un clic (ou Entrée) ouvre une vignette en grand ; dans la fenêtre, les flèches
 * (boutons ou ← →) passent au graphique précédent / suivant de la grille.
 */
export function ChartZoomGroup({ items }: { items: ZoomItem[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const gridTip = useTip();
  const zoomTip = useTip();
  const n = items.length;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open != null && !d.open) d.showModal();
    if (open == null && d.open) d.close();
  }, [open]);

  const go = (step: number) => setOpen((i) => (i == null ? i : (i + step + n) % n));
  const item = open == null ? null : items[open];

  return (
    <>
      <div className="ct-grid" onMouseMove={gridTip.onMouseMove} onMouseLeave={gridTip.onMouseLeave}>
        {items.map((it, i) => (
          <div
            key={it.key}
            className="chart ct-panel"
            role="button"
            tabIndex={0}
            aria-label={`Agrandir : ${it.title}`}
            onClick={() => setOpen(i)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setOpen(i);
              }
            }}
          >
            <div className="ct-title">
              <span>
                {it.title}
                <span className="ct-zoom-hint" aria-hidden="true">⤢</span>
              </span>
              <span className="ct-avg">{it.aside}</span>
            </div>
            {it.small}
          </div>
        ))}
        {gridTip.bubble}
      </div>
      <dialog
        ref={ref}
        className="dlg dlg-wide"
        onClose={() => setOpen(null)}
        onMouseDown={(e) => {
          // Clic sur le fond (hors du contenu) = fermer.
          if (e.target === ref.current) setOpen(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") go(-1);
          if (e.key === "ArrowRight") go(1);
        }}
        aria-label={item?.zoomTitle}
      >
        {item && (
          <div className="dlg-body">
            <div className="dlg-head">
              <div>
                <span className="eyebrow">Évolution des cohortes · {item.aside}</span>
                <h2 className="dlg-title">{item.zoomTitle}</h2>
              </div>
              <div className="ct-nav">
                <button type="button" className="te-icon" onClick={() => go(-1)} aria-label="Graphique précédent" title="Précédent (←)">←</button>
                <span className="ct-nav-pos">{(open ?? 0) + 1} / {n}</span>
                <button type="button" className="te-icon" onClick={() => go(1)} aria-label="Graphique suivant" title="Suivant (→)">→</button>
                <button type="button" className="te-icon" onClick={() => setOpen(null)} aria-label="Fermer" title="Fermer">✕</button>
              </div>
            </div>
            <div onMouseMove={zoomTip.onMouseMove} onMouseLeave={zoomTip.onMouseLeave}>
              {item.large}
            </div>
            {zoomTip.bubble}
            <p className="footnote">
              Pointillé : moyenne de la plage. Barre claire : cohorte en cours, encore partielle. Survolez une barre pour
              le détail ; ← → pour passer d&apos;un graphique à l&apos;autre.
            </p>
          </div>
        )}
      </dialog>
    </>
  );
}
