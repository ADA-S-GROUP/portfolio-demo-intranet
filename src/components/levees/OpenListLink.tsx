"use client";

/**
 * Lien d'une carte « À traiter » vers une liste repliée (`<details id=…>`) de la page : l'ouvre, puis la fait défiler
 * à l'écran. Sans JavaScript, l'ancre mène quand même à la liste.
 */
export function OpenListLink({ target, children, className = "lv-todo-link" }: { target: string; children: React.ReactNode; className?: string }) {
  return (
    <a
      href={`#${target}`}
      className={className}
      onClick={(e) => {
        const el = document.getElementById(target);
        if (!(el instanceof HTMLDetailsElement)) return;
        e.preventDefault();
        el.open = true;
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        history.replaceState(null, "", `#${target}`);
      }}
    >
      {children}
    </a>
  );
}
