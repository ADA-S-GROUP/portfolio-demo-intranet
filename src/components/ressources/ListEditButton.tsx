"use client";

import { useState } from "react";
import { OptionListModal } from "@/components/admin/OptionListModal";
import type { OptionItem, OptionListKey } from "@/lib/optionLists";

/** Bouton « Modifier la liste » (admins) : la fenêtre d'édition d'une liste d'options, ouverte depuis la page qui l'affiche. */
export function ListEditButton({ list, items, label = "Modifier la liste →" }: { list: OptionListKey; items: OptionItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary btn-pill-link" onClick={() => setOpen(true)}>{label}</button>
      <OptionListModal list={list} items={items} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
