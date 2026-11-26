"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Barre des thèmes d'une fiche de pitch : reste visible sous la barre du haut, met en avant le thème en cours de
 * lecture. Chaque thème est une `section.pitch-theme` dont l'id est donné ici.
 */
export function ThemeNav({ themes }: { themes: { id: string; label: string }[] }) {
  const [active, setActive] = useState(themes[0]?.id ?? "");
  const [top, setTop] = useState(0);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    // Collée juste sous la barre du haut (elle-même collante), quelle que soit sa hauteur.
    const bar = document.querySelector(".topbar");
    const place = () => setTop(bar ? Math.round(bar.getBoundingClientRect().height) : 0);
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, []);

  useEffect(() => {
    const sections = themes.map((t) => document.getElementById(t.id)).filter((s): s is HTMLElement => !!s);
    const onScroll = () => {
      const line = top + (ref.current?.offsetHeight ?? 0) + 24;
      let current = sections[0]?.id ?? "";
      for (const s of sections) if (s.getBoundingClientRect().top <= line) current = s.id;
      setActive(current);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [themes, top]);

  useEffect(() => {
    // Sur mobile, la barre défile pour garder le thème en cours visible.
    const nav = ref.current;
    const link = nav?.querySelector<HTMLElement>("a.on");
    if (nav && link) nav.scrollTo({ left: link.offsetLeft - nav.clientWidth / 2 + link.offsetWidth / 2, behavior: "smooth" });
  }, [active]);

  return (
    <nav ref={ref} className="pitch-themes" style={{ top }} aria-label="Thèmes de la fiche">
      {themes.map((t) => (
        <a key={t.id} href={`#${t.id}`} className={t.id === active ? "on" : undefined} aria-current={t.id === active ? "true" : undefined}>
          {t.label}
        </a>
      ))}
    </nav>
  );
}
