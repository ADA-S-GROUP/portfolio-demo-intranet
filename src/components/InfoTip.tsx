/** Pastille « i » : affiche au survol ou au focus clavier comment un chiffre est calculé. */
export function InfoTip({ text }: { text: string }) {
  return (
    <span className="info-tip" tabIndex={0} aria-label={text}>
      i
      <span className="info-tip-bubble" role="tooltip">
        {text}
      </span>
    </span>
  );
}
