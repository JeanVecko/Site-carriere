"use client";

import { useEffect, useState } from "react";
import Link from "@/app/components/Link";
import { ArrowLeft, BriefcaseBusiness, Eye, MousePointerClick, Percent, Printer } from "lucide-react";
import { CONTACT_EMAIL, CONTACT_PHONE, adminHeaders, apiRequest, decodeEntities, formatDate as formatDay } from "../lib/api";
import { CONVENTION_START, PartnerDocKind, PartnerReport, billingPer, formatMoney, todayKinshasa, addDays } from "../lib/partners";

const DOCS: Array<{ id: PartnerDocKind; label: string }> = [
  { id: "bilan", label: "Bilan" },
  { id: "proposition", label: "Proposition de convention" },
  { id: "facture", label: "Facture" },
];
// « 1er janvier » plutôt que « 1 janvier ».
const formatDate = (value?: string | null) => formatDay(value).replace(/^1 /, "1er ");
const number = (value: number) => Number(value || 0).toLocaleString("fr-FR");
const rate = (views: number, applies: number) => (views ? `${Math.round((applies / views) * 100)} %` : "—");

const BENEFITS = [
  ["Votre page entreprise", "Logo, présentation et toutes vos offres réunies sur une page à votre nom."],
  ["Le badge « Organisation vérifiée »", "Les candidats voient que vos offres sont authentiques, ce qui renforce la confiance."],
  ["Des offres mises en avant", "Vos offres « à la une » sur le site, et relayées sur Facebook, WhatsApp et TikTok."],
  ["Un bilan de chaque recrutement", "Consultations, clics « Postuler » et provenance des candidats, offre par offre, et un interlocuteur dédié."],
];

/** Documents imprimables d'un partenaire : bilan sur une période, proposition de convention, facture. */
export default function AdminPartnerDoc({ id, initialDoc }: { id: string; initialDoc: PartnerDocKind }) {
  const today = todayKinshasa();
  const [doc, setDoc] = useState<PartnerDocKind>(initialDoc);
  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<PartnerReport | null>(null);
  const [overall, setOverall] = useState<PartnerReport | null>(null);
  const [error, setError] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [chosenInvoiceDate, setInvoiceDate] = useState("");
  const [chosenDueDate, setDueDate] = useState("");
  const [payment, setPayment] = useState("Paiement par Mobile Money ou virement bancaire. Coordonnées de paiement communiquées sur demande.");

  // Bilan de la période choisie.
  useEffect(() => {
    if (!id) return;
    let active = true;
    apiRequest<PartnerReport>(`/admin/partners/${id}/report?from=${from}&to=${to}`, { headers: adminHeaders() })
      .then((data) => active && setReport(data))
      .catch((reason) => active && setError(reason instanceof Error ? reason.message : "Document indisponible."));
    return () => {
      active = false;
    };
  }, [id, from, to]);
  // Chiffres depuis le début, cités dans la proposition de convention.
  useEffect(() => {
    if (!id) return;
    apiRequest<PartnerReport>(`/admin/partners/${id}/report?from=2026-01-01&to=${today}`, { headers: adminHeaders() })
      .then(setOverall)
      .catch(() => {});
  }, [id, today]);

  const partner = report?.partner || overall?.partner;
  // Facture datée du début de la convention quand celle-ci commence plus tard (1er janvier 2027), sinon d'aujourd'hui.
  const invoiceDate = chosenInvoiceDate || (partner?.starts_on && partner.starts_on > today ? partner.starts_on : today);
  const dueDate = chosenDueDate || addDays(invoiceDate, 15);
  // Numéro de facture proposé : CR-AAAA-MM-<n° du partenaire>, modifiable avant impression.
  const suggestedNumber = partner ? `CR-${invoiceDate.slice(0, 4)}-${invoiceDate.slice(5, 7)}-${String(partner.id).padStart(3, "0")}` : "";

  useEffect(() => {
    if (!partner) return;
    const label = DOCS.find((item) => item.id === doc)?.label || "Document";
    document.title = `${label} — ${partner.name} — Carrières RDC`;
  }, [doc, partner]);

  if (!id || error) {
    return (
      <main className="adm-report">
        <p className="adm-report-error">{error || "Partenaire non précisé."} Connectez-vous à l’administration puis ouvrez le document depuis la fiche du partenaire.</p>
        <Link className="adm-btn adm-btn-ghost" href="/admin#partenaires">
          <ArrowLeft size={16} /> Administration
        </Link>
      </main>
    );
  }
  if (!partner) return <main className="adm-report"><p className="adm-report-muted">Chargement du document…</p></main>;

  const contactLine = [partner.contact_name, partner.contact_role].filter(Boolean).join(", ");
  const period = partner.starts_on && partner.ends_on ? `du ${formatDate(partner.starts_on)} au ${formatDate(partner.ends_on)}` : partner.starts_on ? `à partir du ${formatDate(partner.starts_on)}` : "";
  const amount = formatMoney(partner.amount, partner.currency);

  return (
    <main className="adm-report">
      <div className="adm-report-actions adm-doc-actions">
        <Link className="adm-btn adm-btn-ghost" href="/admin#partenaires">
          <ArrowLeft size={16} /> Retour
        </Link>
        <span className="adm-segmented" role="tablist" aria-label="Document">
          {DOCS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={doc === item.id} className={doc === item.id ? "is-active" : undefined} onClick={() => setDoc(item.id)}>
              {item.label}
            </button>
          ))}
        </span>
        <button type="button" className="adm-btn adm-btn-primary" onClick={() => window.print()}>
          <Printer size={16} /> Imprimer / enregistrer en PDF
        </button>
      </div>

      {doc === "bilan" && (
        <div className="adm-doc-options">
          <label>Du <input type="date" value={from} max={to} onChange={(event) => event.target.value && setFrom(event.target.value)} /></label>
          <label>au <input type="date" value={to} min={from} max={today} onChange={(event) => event.target.value && setTo(event.target.value)} /></label>
          <span>
            {[
              ["30 derniers jours", 29],
              ["3 derniers mois", 89],
            ].map(([label, days]) => (
              <button key={label} type="button" onClick={() => { setTo(today); setFrom(addDays(today, -Number(days))); }}>
                {label}
              </button>
            ))}
            <button type="button" onClick={() => { setTo(today); setFrom("2026-01-01"); }}>Depuis le début</button>
          </span>
        </div>
      )}
      {doc === "facture" && (
        <div className="adm-doc-options">
          <label>N° <input value={invoiceNumber || suggestedNumber} maxLength={40} onChange={(event) => setInvoiceNumber(event.target.value)} /></label>
          <label>Date <input type="date" value={invoiceDate} onChange={(event) => event.target.value && setInvoiceDate(event.target.value)} /></label>
          <label>Échéance <input type="date" value={dueDate} min={invoiceDate} onChange={(event) => event.target.value && setDueDate(event.target.value)} /></label>
          <label className="is-wide">Paiement <input value={payment} maxLength={240} onChange={(event) => setPayment(event.target.value)} /></label>
        </div>
      )}
      {doc === "facture" && partner.amount === null && (
        <p className="adm-report-error">Indiquez d’abord le montant de la convention dans la fiche du partenaire.</p>
      )}

      <article className="adm-report-sheet">
        <header className="adm-report-head">
          {/* eslint-disable-next-line @next/next/no-img-element -- logo statique */}
          <img src="/LOGO/Logo.png" alt="" />
          <div>
            <span>
              {doc === "bilan" ? "Bilan partenaire · Carrières RDC" : doc === "proposition" ? "Proposition de convention de partenariat" : `Facture n° ${invoiceNumber || suggestedNumber}`}
            </span>
            <h1>{partner.name}</h1>
            <p>{doc === "bilan" ? `Période du ${formatDate(report?.from || from)} au ${formatDate(report?.to || to)}` : contactLine || "Carrières RDC — la plateforme de l’emploi en RDC"}</p>
          </div>
        </header>

        {doc === "bilan" && report && (
          <>
            <section className="adm-report-kpis adm-doc-kpis" aria-label="Résultats">
              <div><BriefcaseBusiness size={20} /><strong>{number(report.totals.published)}</strong><span>offres publiées sur la période</span></div>
              <div><Eye size={20} /><strong>{number(report.totals.views)}</strong><span>consultations des offres</span></div>
              <div><MousePointerClick size={20} /><strong>{number(report.totals.applies)}</strong><span>clics sur « Postuler »</span></div>
              <div><Percent size={20} /><strong>{rate(report.totals.views, report.totals.applies)}</strong><span>des visiteurs ont cliqué</span></div>
            </section>
            <section className="adm-report-block">
              <h2>Détail par offre</h2>
              {report.offers.length === 0 ? (
                <p className="adm-report-muted">Aucune offre publiée ou consultée sur cette période.</p>
              ) : (
                <table className="adm-doc-table">
                  <thead><tr><th>Offre</th><th>Publiée le</th><th>Vues</th><th>Clics</th></tr></thead>
                  <tbody>
                    {report.offers.map((offer) => (
                      <tr key={offer.id}>
                        <td>{decodeEntities(offer.title)}{offer.location ? <small> · {decodeEntities(offer.location)}</small> : null}</td>
                        <td>{formatDate(offer.created_at)}</td>
                        <td>{number(offer.views)}</td>
                        <td>{number(offer.applies)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="adm-report-legend">Vues et clics comptés sur la période, d’après le journal anonyme des visites (ni adresse IP, ni cookie).</p>
            </section>
          </>
        )}

        {doc === "proposition" && (
          <>
            <section className="adm-report-block adm-doc-text">
              <p className="adm-doc-date">Kinshasa, le {formatDate(today)}</p>
              <p>{partner.contact_name ? `À l’attention de ${contactLine}` : "Madame, Monsieur,"}</p>
              <p>
                Carrières RDC (www.carrieresrdc.com) publie chaque jour des offres d’emploi, des avis de recrutement et des appels d’offres vérifiés, partout en
                République démocratique du Congo, et les relaie sur Facebook, WhatsApp et TikTok. Nous avons le plaisir de proposer à <strong>{partner.name}</strong>{" "}
                une convention de partenariat pour vos recrutements.
              </p>
              {/* Chiffres cités seulement s'ils sont parlants (au moins 50 consultations). */}
              {overall && overall.totals.views >= 50 && (
                <p className="adm-doc-highlight">
                  {overall.totals.offers > 1
                    ? `Vos ${number(overall.totals.offers)} offres publiées sur Carrières RDC ont déjà été consultées `
                    : "Votre offre publiée sur Carrières RDC a déjà été consultée "}
                  <strong>{number(overall.totals.views)} fois</strong>
                  {overall.totals.applies > 0 ? (
                    <>
                      {" "}et ont suscité <strong>{number(overall.totals.applies)} clic{overall.totals.applies > 1 ? "s" : ""} sur « Postuler »</strong>
                    </>
                  ) : null}
                  .
                </p>
              )}
            </section>
            <section className="adm-report-block">
              <h2>Ce que vous apporte le partenariat</h2>
              <ul className="adm-doc-benefits">
                {BENEFITS.map(([title, text]) => (
                  <li key={title}><strong>{title}</strong><span>{text}</span></li>
                ))}
              </ul>
            </section>
            <section className="adm-report-block">
              <h2>Conditions proposées</h2>
              <dl className="adm-doc-terms">
                <div><dt>Formule</dt><dd>{partner.formula || "Partenariat Carrières RDC"}</dd></div>
                <div><dt>Montant</dt><dd>{amount ? `${amount} ${billingPer(partner.billing)}`.trim() : "À convenir ensemble"}</dd></div>
                <div><dt>Durée</dt><dd>{period || "Un an, renouvelable"}</dd></div>
                <div><dt>Entrée en vigueur</dt><dd>{formatDate(partner.starts_on && partner.starts_on > CONVENTION_START ? partner.starts_on : CONVENTION_START)}</dd></div>
              </dl>
              <p className="adm-doc-highlight">
                Jusqu’au 31 décembre 2026, la publication de vos offres sur Carrières RDC reste offerte. La convention n’entre en vigueur qu’au 1er janvier 2027 :
                aucun paiement n’est dû avant cette date. Vous êtes libre de la signer ou non.
              </p>
            </section>
            <section className="adm-report-block adm-doc-sign">
              <div><span>Pour Carrières RDC</span><i /><small>Nom, date et signature</small></div>
              <div><span>Pour {partner.name}</span><i /><small>Nom, date, signature et cachet</small></div>
            </section>
          </>
        )}

        {doc === "facture" && (
          <>
            <section className="adm-report-block adm-doc-parties">
              <div>
                <span>Émetteur</span>
                <strong>Carrières RDC</strong>
                <p>www.carrieresrdc.com<br />{CONTACT_EMAIL}<br />{CONTACT_PHONE}</p>
              </div>
              <div>
                <span>Client</span>
                <strong>{partner.name}</strong>
                <p>{[contactLine, partner.email, partner.phone].filter(Boolean).map((line) => <span key={line}>{line}<br /></span>)}</p>
              </div>
              <div>
                <span>Facture</span>
                <strong>N° {invoiceNumber || suggestedNumber}</strong>
                <p>Date : {formatDate(invoiceDate)}<br />Échéance : {formatDate(dueDate)}</p>
              </div>
            </section>
            <section className="adm-report-block">
              <table className="adm-doc-table adm-doc-invoice">
                <thead><tr><th>Désignation</th><th>Qté</th><th>Montant</th></tr></thead>
                <tbody>
                  <tr>
                    <td>
                      Convention de partenariat Carrières RDC{partner.formula ? ` — ${partner.formula}` : ""}
                      {period ? <small><br />Période {period}</small> : null}
                    </td>
                    <td>1</td>
                    <td>{amount || "—"}</td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr><td colSpan={2}>Total à payer</td><td>{amount || "—"}</td></tr>
                </tfoot>
              </table>
              <p className="adm-doc-payment"><strong>Modalités de paiement :</strong> {payment}</p>
            </section>
          </>
        )}

        <footer className="adm-report-foot">
          <p>Carrières RDC — la plateforme de l’emploi et des appels d’offres en République démocratique du Congo.</p>
          <p>www.carrieresrdc.com · {CONTACT_EMAIL} · {CONTACT_PHONE}</p>
        </footer>
      </article>
    </main>
  );
}
