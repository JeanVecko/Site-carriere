"use client";

import { useEffect, useState } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { apiRequest } from "../lib/api";
import { type PartnerOverview, type PartnerVolume, usd } from "../lib/referrals";
import "../suivi-partenaire.css";

const MONTHS = ["", "1er mois", "2e mois", "3e mois", "4e au 12e mois"];
const volumeLabel = ({ kind, step }: PartnerVolume) => (kind === "abonnement" ? `Abonnement, ${MONTHS[step ?? 1]}` : "Première publication");

// La clé est après le « # » : le navigateur ne l'envoie ni au site ni aux pages suivantes, seulement à l'API ci-dessous.
async function fetchOverview(): Promise<PartnerOverview> {
  const key = window.location.hash.slice(1);
  if (!key) throw new Error("Ouvrez cette page avec le lien complet envoyé par Carrières RDC.");
  return apiRequest<PartnerOverview>("/partner/overview", { method: "POST", body: JSON.stringify({ key }), retry: true });
}

/** Suivi en lecture seule d'un partenaire : totaux des entreprises, des paiements et des commissions. */
export default function PartnerDashboard() {
  const [data, setData] = useState<PartnerOverview | null>(null);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchOverview()
      .then((result) => {
        if (!active) return;
        setData(result);
        setError("");
      })
      .catch((loadError) => {
        if (!active) return;
        setData(null);
        setError(loadError instanceof Error ? loadError.message : "Le suivi ne s’affiche pas. Réessayez.");
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [round]);

  const reload = () => {
    setLoading(true);
    setRound((value) => value + 1);
  };
  useEffect(() => {
    const onHash = () => setRound((value) => value + 1);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  return (
    <main className="pub-container psu">
      <header className="psu-head">
        <div>
          <h1>{data ? `Suivi ${data.partner}` : "Suivi partenaire"}</h1>
          <p>Totaux depuis le début du partenariat. Aucun employeur n’est identifié.</p>
        </div>
        <button type="button" className="pub-btn pub-btn-outline" disabled={loading} onClick={reload}>
          <RefreshCw size={16} /> {loading ? "Chargement…" : "Actualiser"}
        </button>
      </header>

      {error && <p className="pub-alert-feedback is-error" role="alert"><TriangleAlert size={16} /> {error}</p>}
      {data && (
        <>
          <dl className="psu-totals">
            <div><dt>Visites par le lien</dt><dd>{data.clicks}</dd></div>
            <div><dt>Entreprises inscrites</dt><dd>{data.received}</dd></div>
            <div><dt>En vérification</dt><dd>{data.pending}</dd></div>
            <div><dt>Entreprises attribuées</dt><dd>{data.attributed}</dd></div>
            <div><dt>Commission totale</dt><dd>{usd(data.commission)}</dd></div>
            <div><dt>Déjà versée</dt><dd>{usd(data.settled)}</dd></div>
            <div className="is-due"><dt>Reste à verser</dt><dd>{usd(data.due)}</dd></div>
          </dl>
          <h2>Paiements par formule</h2>
          <div className="psu-card">
            {data.volumes.length ? (
              <table>
                <thead>
                  <tr><th scope="col">Formule</th><th scope="col">Paiements</th><th scope="col">Base</th><th scope="col">Taux</th><th scope="col">Commission</th></tr>
                </thead>
                <tbody>
                  {data.volumes.map((row) => (
                    <tr key={`${row.kind}-${row.step}-${row.rate}`}>
                      <td>{volumeLabel(row)}</td>
                      <td>{row.payments}</td>
                      <td>{usd(row.base)}</td>
                      <td>{`${row.rate}\u00a0%`}</td>
                      <td><strong>{usd(row.commission)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="psu-muted">Aucun paiement commissionné pour le moment.</p>
            )}
          </div>
          <p className="psu-muted">
            Base : montant encaissé, hors taxes et frais de paiement. Une entreprise est attribuée après vérification par
            Carrières RDC.
          </p>
        </>
      )}
    </main>
  );
}
