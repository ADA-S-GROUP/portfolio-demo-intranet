/** Affiché tout de suite pendant le calcul (la page attend la base avant de s'afficher). */
export default function Loading() {
  return (
    <section>
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Sales.</h1>
      <p className="subtitle">Ce qui fait votre commission, et vos 7 derniers jours.</p>
      <div className="card-empty">Calcul en cours…</div>
    </section>
  );
}
