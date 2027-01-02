"use client";

import { useEffect, useState } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { apiRequest, formatDate } from "../lib/api";
import { type CommissionStatus, type PartnerCompany, type PartnerOverview, PLAN_LABELS, usd } from "../lib/referrals";
import "../suivi-partenaire.css";

const STATUS: Record<PartnerCompany["status"], string> = {
  pending: "En vérification",
  validated: "Validée, pas encore payée",
  paid: "A payé",
  excluded: "Non attribuée",
};
const COMMISSION: Record<CommissionStatus, string> = {
  aucune: "Sans commission",
  calculee: "À valider sur le relevé",
  a_regler: "À verser",
  reglee: "Versée",
  annulee: "Annulée",
  a_deduire: "À déduire",
};

// La clé est après le « # » : le navigateur ne l'envoie ni au site ni aux pages suivantes, seulement à l'API ci-dessous.
async function fetchOverview(): Promise<PartnerOverview> {
  const key = window.location.hash.slice(1);
  if (!key) throw new Error("Ouvrez cette page avec le lien complet envoyé par Carrières RDC.");
  return apiRequest<PartnerOverview>("/partner/overview", { method: "POST", body: JSON.stringify({ key }), retry: true });
}

/** Suivi en lecture seule d'un partenaire : entreprises venues par son lien, paiements et commissions. */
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
          <p>Entreprises inscrites par votre lien, paiements reçus par Carrières RDC et commissions.</p>
        </div>
        <button type="button" className="pub-btn pub-btn-outline" disabled={loading} onClick={reload}>
          <RefreshCw size={16} /> {loading ? "Chargement…" : "Actualiser"}
        </button>
      </header>

      {error && <p className="pub-alert-feedback is-error" role="alert"><TriangleAlert size={16} /> {error}</p>}
      {data && (
        <>
          <dl className="psu-totals">
            <div><dt>Entreprises inscrites</dt><dd>{data.companies.length}</dd></div>
            <div><dt>Arrivées par le lien</dt><dd>{data.clicks}</dd></div>
            <div><dt>Commission totale</dt><dd>{usd(data.commission)}</dd></div>
            <div><dt>Déjà versée</dt><dd>{usd(data.settled)}</dd></div>
            <div className="is-due"><dt>Reste à verser</dt><dd>{usd(data.due)}</dd></div>
          </dl>
          <h2>Entreprises</h2>
          {!data.companies.length && <p className="psu-muted">Aucune entreprise inscrite pour le moment.</p>}
          <ul className="psu-list">
            {data.companies.map((company, index) => <Company key={`${company.registered_at}-${index}`} company={company} />)}
          </ul>
          <p className="psu-muted">
            La commission est calculée sur le montant encaissé, hors taxes et frais de paiement. Une entreprise « Non
            attribuée » ne donne pas de commission : demande refusée ou employeur déjà connu de Carrières RDC.
          </p>
        </>
      )}
    </main>
  );
}

function Company({ company }: { company: PartnerCompany }) {
  return (
    <li>
      <div className="psu-company">
        <div>
          <h3>{company.name}</h3>
          <p>{PLAN_LABELS[company.plan]} · inscrite le {formatDate(company.registered_at)}</p>
        </div>
        <div className="psu-side">
          <span className={`psu-pill is-${company.status}`}>{STATUS[company.status]}</span>
          {company.payments.length > 0 && <strong>{usd(company.commission)}</strong>}
        </div>
      </div>
      {company.payments.length > 0 && (
        <table>
          <thead>
            <tr><th scope="col">Paiement</th><th scope="col">Base</th><th scope="col">Taux</th><th scope="col">Commission</th></tr>
          </thead>
          <tbody>
            {company.payments.map((payment, index) => (
              <tr key={index}>
                <td>{payment.kind === "abonnement" ? `Abonnement, mois ${payment.month_index}` : "Publication"}<small>{formatDate(payment.paid_on)}</small></td>
                <td>{usd(payment.base)}</td>
                <td>{`${payment.rate}\u00a0%`}</td>
                <td><strong>{usd(payment.commission)}</strong><small>{COMMISSION[payment.status]}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </li>
  );
}
