"use client";

import { useEffect } from "react";

// Remplace la page d'erreur anglaise par défaut de Next.js (« This page couldn't load »).
// Cas le plus fréquent : l'application du téléphone a gardé une page d'une version précédente du site ;
// un rechargement complet suffit. Il est donc fait automatiquement, une seule fois par minute (pas de boucle).
const RELOAD_KEY = "carrieres-rechargement-erreur";

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    try {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
      if (Date.now() - last > 60_000) {
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        window.location.reload();
      }
    } catch {
      // stockage indisponible : on laisse le bouton
    }
  }, []);

  return (
    <html lang="fr">
      <body
        style={{
          alignItems: "center",
          background: "#eef2f9",
          color: "#13213a",
          display: "flex",
          fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
          justifyContent: "center",
          margin: 0,
          minHeight: "100vh",
          padding: 24,
        }}
      >
        <title>Carrières RDC</title>
        <main
          style={{
            background: "#fff",
            borderRadius: 22,
            boxShadow: "0 18px 44px rgba(9, 45, 99, .14)",
            maxWidth: 420,
            padding: "32px 26px",
            textAlign: "center",
            width: "100%",
          }}
        >
          <h1 style={{ color: "#0b2a5b", fontSize: 22, margin: "0 0 10px" }}>La page n’a pas pu s’afficher</h1>
          <p style={{ color: "#4a5873", fontSize: 15, lineHeight: 1.5, margin: "0 0 22px" }}>
            Le site vient peut-être d’être mis à jour. Rechargez la page pour afficher la dernière version.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{ background: "#0b2a5b", border: 0, borderRadius: 12, color: "#fff", cursor: "pointer", fontSize: 15, fontWeight: 700, padding: "12px 20px" }}
            >
              Recharger
            </button>
            <button
              type="button"
              onClick={() => retry()}
              style={{ background: "#fff", border: "1px solid #d5ddea", borderRadius: 12, color: "#0b2a5b", cursor: "pointer", fontSize: 15, fontWeight: 700, padding: "12px 20px" }}
            >
              Réessayer
            </button>
            {/* Lien classique voulu : après une erreur globale, un chargement complet de la page est plus sûr. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/offres"
              style={{ border: "1px solid #d5ddea", borderRadius: 12, color: "#0b2a5b", fontSize: 15, fontWeight: 700, padding: "12px 20px", textDecoration: "none" }}
            >
              Voir les offres
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
