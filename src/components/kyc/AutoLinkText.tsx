/** Texte libre affiché tel quel (retours à la ligne gardés), adresses http(s) rendues cliquables. */
export function AutoLinkText({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"]+)/g);
  return (
    <span className={className}>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p.replace(/[).,;:!?]+$/, "")} target="_blank" rel="noopener noreferrer">{p}</a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </span>
  );
}
