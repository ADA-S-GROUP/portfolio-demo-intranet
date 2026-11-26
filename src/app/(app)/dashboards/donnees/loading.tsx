/** Affiché tout de suite pendant le calcul des contrôles (la page attend la base avant de s'afficher). */
export default function Loading() {
  return (
    <section>
      <span className="eyebrow">Tableaux de bord</span>
      <h1>Santé des données.</h1>
      <p className="subtitle">Ce qui manque ou cloche dans Attio et Hub, et fausse les tableaux de bord. À corriger à la source.</p>
      <div className="card-empty">Calcul des contrôles en cours…</div>
    </section>
  );
}
