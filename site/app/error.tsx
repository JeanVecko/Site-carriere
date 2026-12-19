"use client";

import { useEffect, useState } from "react";
import Link from "@/app/components/Link";

// Page affichée quand l'API n'a pas répondu à temps (serveur en train de se réveiller, réseau coupé) :
// l'offre existe sans doute, on propose donc de réessayer plutôt que d'annoncer « Page introuvable ».
// Un nouvel essai automatique est fait une fois après quelques secondes.
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  const [retried, setRetried] = useState(false);

  useEffect(() => {
    if (retried) return;
    const timer = window.setTimeout(() => {
      setRetried(true);
      retry();
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [retried, retry]);

  return (
    <main className="pub-container">
      <article className="pub-prose-page" style={{ textAlign: "center" }}>
        <h1>Chargement plus long que prévu</h1>
        <p>Le serveur met un peu de temps à répondre. Cette page n’a pas disparu : réessayez dans quelques secondes.</p>
        <p style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center", marginTop: 20 }}>
          <button className="pub-btn pub-btn-navy" type="button" onClick={() => retry()}>
            Réessayer
          </button>
          <Link className="pub-btn pub-btn-outline" href="/offres">
            Voir les offres d’emploi
          </Link>
        </p>
      </article>
    </main>
  );
}
