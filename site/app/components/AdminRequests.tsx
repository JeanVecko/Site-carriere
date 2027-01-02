"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDownLeft, CircleCheck, Copy, FileText, Link2, Mail, Send, Trash2, TriangleAlert } from "lucide-react";
import { adminHeaders, apiRequest, formatDate } from "../lib/api";
import { todayKinshasa } from "../lib/partners";
import {
  COMMISSION_LABELS,
  MIN_SETTLEMENT,
  PLAN_LABELS,
  type PartnerAccess,
  type RecruiterPayment,
  type RecruiterPlan,
  type RecruiterRequest,
  type ReferralStatement,
  requestLabel,
  usd,
} from "../lib/referrals";
import { confirmDialog, copyDialog, promptDialog } from "./Dialogs";
import "../demandes-admin.css";

type Toast = (toast: { type: "success" | "error"; text: string }) => void;
const errorText = (error: unknown) => (error instanceof Error ? error.message : "Opération impossible.");
const call = <T,>(path: string, method = "GET", body?: unknown) =>
  apiRequest<T>(path, { method, headers: adminHeaders(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

// Demandes envoyées depuis la page Recruteurs, paiements reçus et commissions dues au partenaire.
export default function AdminRequests({ setToast, onCount }: { setToast: Toast; onCount: (pending: number) => void }) {
  const [tab, setTab] = useState<"requests" | "statement">("requests");
  const [requests, setRequests] = useState<RecruiterRequest[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    call<RecruiterRequest[]>("/admin/recruiter-requests")
      .then((rows) => active && setRequests(rows))
      .catch((loadError) => active && setError(errorText(loadError)));
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (requests) onCount(requests.filter((item) => item.status === "pending").length);
  }, [requests, onCount]);

  const replace = (updated: RecruiterRequest) => setRequests((rows) => rows && rows.map((row) => (row.id === updated.id ? updated : row)));
  const remove = (id: RecruiterRequest["id"]) => setRequests((rows) => rows && rows.filter((row) => row.id !== id));

  return (
    <div className="adm-partners">
      <div className="areq-tabs" role="tablist" aria-label="Demandes et commissions">
        <button type="button" role="tab" aria-selected={tab === "requests"} onClick={() => setTab("requests")}>Demandes</button>
        <button type="button" role="tab" aria-selected={tab === "statement"} onClick={() => setTab("statement")}>Commissions du partenaire</button>
      </div>
      {tab === "statement" ? (
        <>
          <Statement setToast={setToast} />
          <PartnerPage setToast={setToast} />
        </>
      ) : (
        <>
          {error && <p className="adm-alert adm-alert-error" role="alert"><TriangleAlert size={16} /> {error}</p>}
          {!requests && !error && <p className="adm-muted">Chargement…</p>}
          {requests?.length === 0 && <section className="adm-card"><p className="adm-empty">Aucune demande pour le moment. Elles arrivent du formulaire de la page Recruteurs.</p></section>}
          {requests?.map((item) => <RequestCard key={item.id} item={item} setToast={setToast} onChange={replace} onRemove={remove} />)}
        </>
      )}
    </div>
  );
}

function RequestCard({ item, setToast, onChange, onRemove }: { item: RecruiterRequest; setToast: Toast; onChange: (item: RecruiterRequest) => void; onRemove: (id: RecruiterRequest["id"]) => void }) {
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState(false);
  const paid = item.payments.some((payment) => payment.refunded < payment.amount);

  async function run(action: () => Promise<RecruiterRequest>, success: string) {
    setBusy(true);
    try {
      onChange(await action());
      setToast({ type: "success", text: success });
      return true;
    } catch (actionError) {
      setToast({ type: "error", text: errorText(actionError) });
      return false;
    } finally {
      setBusy(false);
    }
  }
  const decide = (body: object, success: string) => run(() => call(`/admin/recruiter-requests/${item.id}`, "PATCH", body), success);

  async function validate(attributed: boolean) {
    let note = "";
    if (item.source && !attributed) {
      const reason = await promptDialog({
        title: `Valider sans commission pour ${item.partner_name}`,
        message: "Par exemple : employeur déjà client avant ce lien.",
        label: "Motif",
        required: true,
        minLength: 3,
        confirmLabel: "Valider",
      });
      if (reason === null) return;
      note = reason;
    } else if (attributed && item.known.length) {
      const ok = await confirmDialog({
        tone: "warning",
        title: "Cet employeur semble déjà connu",
        message: `${item.known.join(" · ")}. La commission est réservée aux nouveaux employeurs. L’attribuer quand même à ${item.partner_name} ?`,
        confirmLabel: "Attribuer",
      });
      if (!ok) return;
    }
    await decide({ status: "validated", attributed, note }, "Employeur validé.");
  }
  async function refuse() {
    const note = await promptDialog({ title: "Refuser cette demande", message: "Aucun e-mail n’est envoyé à l’employeur.", label: "Motif", required: true, minLength: 3, confirmLabel: "Refuser" });
    if (note !== null) await decide({ status: "refused", note }, "Demande refusée.");
  }
  async function erase() {
    const ok = await confirmDialog({ tone: "danger", title: "Supprimer cette demande ?", message: `La demande de « ${item.company} » et ses coordonnées seront supprimées définitivement.`, confirmLabel: "Supprimer" });
    if (!ok) return;
    try {
      await call(`/admin/recruiter-requests/${item.id}`, "DELETE");
      onRemove(item.id);
      setToast({ type: "success", text: "Demande supprimée." });
    } catch (eraseError) {
      setToast({ type: "error", text: errorText(eraseError) });
    }
  }
  async function refund(payment: RecruiterPayment) {
    const value = await promptDialog({
      tone: "warning",
      title: "Enregistrer un remboursement",
      message: `Paiement de ${usd(payment.amount)}. Saisissez le total remboursé à ce jour. La commission est recalculée, aucun argent n’est envoyé par le site.`,
      label: "Total remboursé, en dollars",
      defaultValue: String(payment.amount / 100),
      required: true,
      minLength: 1,
      confirmLabel: "Enregistrer",
    });
    if (value !== null) await run(() => call(`/admin/recruiter-payments/${payment.id}/refund`, "PATCH", { refunded: value }), "Remboursement enregistré.");
  }

  return (
    <section className="adm-card areq-card">
      <header>
        <div>
          <h2>{item.company}</h2>
          <p>{item.job_title} · {PLAN_LABELS[item.plan]}</p>
        </div>
        <span className={`areq-pill is-${paid ? "paid" : item.status}`}>{requestLabel(item)}</span>
      </header>
      <dl className="areq-facts">
        <div><dt>Contact</dt><dd>{item.contact_name}</dd></div>
        <div><dt>E-mail</dt><dd>{item.email}</dd></div>
        <div><dt>Téléphone</dt><dd>{item.phone}</dd></div>
        <div><dt>Reçue le</dt><dd>{formatDate(item.created_at)}</dd></div>
        <div>
          <dt>Provenance</dt>
          <dd>{item.partner_name ? `${item.partner_name}${item.first_click_at ? `, premier clic le ${formatDate(item.first_click_at)}` : ""}` : "Site Carrières RDC"}</dd>
        </div>
        {item.source && item.status !== "pending" && item.status !== "refused" && <div><dt>Commission</dt><dd>{item.attributed ? `Attribuée à ${item.partner_name}` : "Non attribuée"}</dd></div>}
      </dl>
      {item.details && <p className="areq-details">{item.details}</p>}
      {item.decision_note && <p className="adm-muted">Motif : {item.decision_note}</p>}
      {item.status === "pending" && item.known.length > 0 && <p className="areq-known"><TriangleAlert size={16} /> À vérifier : {item.known.join(" · ")}</p>}

      {item.payments.length > 0 && (
        <ul className="areq-payments">
          {item.payments.map((payment) => (
            <li key={payment.id}>
              <div>
                <strong>{payment.kind === "abonnement" ? `Abonnement, mois ${payment.month_index}` : "Publication"} : {usd(payment.amount)}</strong>
                <small>
                  Reçu le {formatDate(payment.paid_on)} · réf. {payment.reference}
                  {payment.taxes + payment.fees > 0 && ` · taxes et frais ${usd(payment.taxes + payment.fees)}`}
                  {payment.refunded > 0 && ` · remboursé ${usd(payment.refunded)}`}
                </small>
              </div>
              <div className="areq-commission">
                {payment.rate > 0 && <strong>{payment.rate} % = {usd(payment.commission)}</strong>}
                <small className={`is-${payment.status}`}>{COMMISSION_LABELS[payment.status]}</small>
              </div>
              {payment.refunded < payment.amount && <button type="button" className="adm-btn adm-btn-ghost" disabled={busy} onClick={() => void refund(payment)}>Remboursement</button>}
            </li>
          ))}
        </ul>
      )}

      {paying ? (
        <PaymentForm
          item={item}
          busy={busy}
          onCancel={() => setPaying(false)}
          onSubmit={async (body) => {
            if (await run(() => call(`/admin/recruiter-requests/${item.id}/payments`, "POST", body), "Paiement enregistré.")) setPaying(false);
          }}
        />
      ) : (
        <div className="areq-actions">
          {item.status === "pending" && (
            <>
              <button type="button" className="adm-btn adm-btn-primary" disabled={busy} onClick={() => void validate(Boolean(item.source))}>
                <CircleCheck size={16} /> {item.source ? `Valider pour ${item.partner_name}` : "Valider"}
              </button>
              {item.source && <button type="button" className="adm-btn adm-btn-ghost" disabled={busy} onClick={() => void validate(false)}>Valider sans commission</button>}
            </>
          )}
          {item.status === "validated" && !item.payments.length && (
            <button type="button" className="adm-btn adm-btn-ghost" disabled={busy} onClick={() => void decide({ status: "invoiced" }, "En attente de paiement.")}>
              <FileText size={16} /> J’ai envoyé la facture
            </button>
          )}
          {(item.status === "validated" || item.status === "invoiced") && (
            <button type="button" className="adm-btn adm-btn-primary" disabled={busy} onClick={() => setPaying(true)}>
              <ArrowDownLeft size={16} /> Enregistrer un paiement reçu
            </button>
          )}
          <a className="adm-btn adm-btn-ghost" href={`mailto:${item.email}`}><Mail size={16} /> Écrire</a>
          <a className="adm-btn adm-btn-ghost" href={`https://wa.me/${item.phone.replace(/\D/g, "").replace(/^0(?=\d{9}$)/, "243")}`} target="_blank" rel="noreferrer"><Send size={16} /> WhatsApp</a>
          {item.status !== "refused" && !item.payments.length && <button type="button" className="adm-btn adm-btn-ghost" disabled={busy} onClick={() => void refuse()}>Refuser</button>}
          {!item.payments.length && <button type="button" className="adm-btn adm-btn-danger-ghost" disabled={busy} onClick={() => void erase()}><Trash2 size={16} /> Supprimer</button>}
        </div>
      )}
    </section>
  );
}

function PaymentForm({ item, busy, onCancel, onSubmit }: { item: RecruiterRequest; busy: boolean; onCancel: () => void; onSubmit: (body: object) => Promise<void> }) {
  const [kind, setKind] = useState<RecruiterPlan>(item.plan);
  return (
    <form
      className="areq-pay"
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit(Object.fromEntries(new FormData(event.currentTarget)));
      }}
    >
      <h3>Paiement reçu</h3>
      <div className="adm-row">
        <label className="adm-field">
          <span>Pour</span>
          <select name="kind" value={kind} onChange={(event) => setKind(event.target.value as RecruiterPlan)}>
            <option value="publication">Une publication</option>
            <option value="abonnement">Un abonnement mensuel</option>
          </select>
        </label>
        {kind === "abonnement" && (
          <label className="adm-field">
            <span>Nombre de mois payés</span>
            <input name="months" type="number" min={1} max={12} defaultValue={1} required />
            <small>Le montant est réparti à parts égales entre les mois.</small>
          </label>
        )}
        <label className="adm-field">
          <span>Montant total reçu (USD) *</span>
          <input name="amount" inputMode="decimal" required placeholder="Ex. : 30" />
        </label>
        <label className="adm-field">
          <span>Date de réception *</span>
          <input name="paid_on" type="date" required max={todayKinshasa()} defaultValue={todayKinshasa()} />
        </label>
        <label className="adm-field">
          <span>Taxes comprises (USD)</span>
          <input name="taxes" inputMode="decimal" placeholder="0" />
        </label>
        <label className="adm-field">
          <span>Frais de paiement (USD)</span>
          <input name="fees" inputMode="decimal" placeholder="0" />
        </label>
        <label className="adm-field">
          <span>Référence du paiement *</span>
          <input name="reference" required maxLength={120} placeholder="N° de transaction ou de virement" />
        </label>
      </div>
      <div className="adm-form-actions">
        <button type="button" className="adm-btn adm-btn-ghost" onClick={onCancel}>Annuler</button>
        <button type="submit" className="adm-btn adm-btn-primary" disabled={busy}>Enregistrer comme payé</button>
      </div>
    </form>
  );
}

// Lien secret de la page de suivi du partenaire (lecture seule). Il n'est affiché qu'à sa création.
function PartnerPage({ setToast }: { setToast: Toast }) {
  const [access, setAccess] = useState<PartnerAccess | null>(null);
  const [busy, setBusy] = useState(false);
  const path = "/admin/referrals/access/nationshub";

  useEffect(() => {
    let active = true;
    call<PartnerAccess>(path)
      .then((result) => active && setAccess(result))
      .catch((loadError) => active && setToast({ type: "error", text: errorText(loadError) }));
    return () => {
      active = false;
    };
  }, [setToast]);

  async function create() {
    if (access?.active) {
      const ok = await confirmDialog({ tone: "warning", title: "Créer un nouveau lien ?", message: "L’ancien lien de Nations Hub ne marchera plus. Vous devrez lui envoyer le nouveau.", confirmLabel: "Créer" });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const created = await call<PartnerAccess>(path, "POST");
      setAccess(created);
      await copyDialog({ title: "Lien privé de Nations Hub", message: "Copiez-le maintenant : il ne sera plus affiché. Envoyez-le seulement à Nations Hub, car toute personne qui l’a peut voir cette page.", text: created.url || "" });
    } catch (createError) {
      setToast({ type: "error", text: errorText(createError) });
    } finally {
      setBusy(false);
    }
  }
  async function disable() {
    const ok = await confirmDialog({ tone: "danger", title: "Désactiver le lien ?", message: "Nations Hub ne pourra plus ouvrir sa page de suivi.", confirmLabel: "Désactiver" });
    if (!ok) return;
    setBusy(true);
    try {
      setAccess(await call<PartnerAccess>(path, "DELETE"));
      setToast({ type: "success", text: "Lien désactivé." });
    } catch (disableError) {
      setToast({ type: "error", text: errorText(disableError) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="adm-card">
      <header className="adm-card-header">
        <div>
          <h2>Page de suivi de Nations Hub</h2>
          <p className="adm-muted">
            Nations Hub y voit le nom des entreprises venues par son lien, leur formule, les paiements commissionnés et sa
            commission. Il ne voit aucune coordonnée et ne peut rien modifier.
          </p>
        </div>
      </header>
      {access && <p className="adm-muted">{access.active ? `Lien actif, créé le ${formatDate(access.created_at || "")}.` : "Aucun lien actif."}</p>}
      <div className="areq-actions">
        <button type="button" className="adm-btn adm-btn-primary" disabled={busy || !access} onClick={() => void create()}>
          <Link2 size={16} /> {access?.active ? "Créer un nouveau lien" : "Créer le lien privé"}
        </button>
        {access?.active && <button type="button" className="adm-btn adm-btn-danger-ghost" disabled={busy} onClick={() => void disable()}>Désactiver</button>}
      </div>
    </section>
  );
}

function statementText(data: ReferralStatement): string {
  return [
    `Relevé ${data.partner} – Carrières RDC`,
    `Période : du ${formatDate(data.from)} au ${formatDate(data.to)}`,
    "",
    `Arrivées par le lien : ${data.clicks}`,
    `Demandes reçues : ${data.received}`,
    `Nouveaux employeurs validés : ${data.attributed}`,
    `Premières publications payées : ${data.publications}`,
    `Mois d’abonnement payés : ${data.months}`,
    `Commission de la période : ${usd(data.commission)}`,
    `Solde à régler à la fin de la période : ${usd(data.due)}`,
    ...(data.due > 0 && data.due < MIN_SETTLEMENT ? ["Solde inférieur à 20 $ : reporté au relevé suivant."] : []),
  ].join("\n");
}

function Statement({ setToast }: { setToast: Toast }) {
  const today = todayKinshasa();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState<ReferralStatement | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => call<ReferralStatement>(`/admin/referrals/statement?${new URLSearchParams({ source: "nationshub", from, to })}`), [from, to]);
  useEffect(() => {
    let active = true;
    load()
      .then((result) => {
        if (!active) return;
        setData(result);
        setError("");
      })
      .catch((loadError) => active && setError(errorText(loadError)));
    return () => {
      active = false;
    };
  }, [load]);

  async function act(action: "approve" | "settle") {
    if (!data) return;
    const ok = await confirmDialog(
      action === "approve"
        ? { title: "Relevé validé par le partenaire ?", message: `${data.partner} a confirmé le solde de ${usd(data.due)} au ${formatDate(data.to)}.`, confirmLabel: "Oui, validé" }
        : { tone: "warning", title: "Commission déjà envoyée ?", message: `Confirmez seulement si vous avez envoyé ${usd(data.due)} à ${data.partner}. Le site n’envoie pas d’argent.`, confirmLabel: "Oui, réglée" }
    );
    if (!ok) return;
    setBusy(true);
    try {
      setData(await call(`/admin/referrals/${action}`, "POST", { source: data.source, from: data.from, to: data.to, expected: data.due }));
      setToast({ type: "success", text: action === "approve" ? "Relevé validé." : "Commission réglée." });
    } catch (actError) {
      setToast({ type: "error", text: errorText(actError) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="adm-card">
      <header className="adm-card-header">
        <div>
          <h2>Relevé {data?.partner || "du partenaire"}</h2>
          <p className="adm-muted">Totaux seulement : aucun nom d’employeur. Vous l’envoyez vous-même.</p>
        </div>
      </header>
      <div className="adm-row">
        <label className="adm-field"><span>Du</span><input type="date" value={from} max={to} onChange={(event) => event.target.value && setFrom(event.target.value)} /></label>
        <label className="adm-field"><span>Au</span><input type="date" value={to} min={from} max={today} onChange={(event) => event.target.value && setTo(event.target.value)} /></label>
      </div>
      {error && <p className="adm-alert adm-alert-error" role="alert"><TriangleAlert size={16} /> {error}</p>}
      {data && (
        <>
          <dl className="areq-statement">
            <div><dt>Arrivées par le lien</dt><dd>{data.clicks}</dd></div>
            <div><dt>Demandes reçues</dt><dd>{data.received}</dd></div>
            <div><dt>Nouveaux employeurs validés</dt><dd>{data.attributed}</dd></div>
            <div><dt>Premières publications payées</dt><dd>{data.publications}</dd></div>
            <div><dt>Mois d’abonnement payés</dt><dd>{data.months}</dd></div>
            <div><dt>Commission de la période</dt><dd>{usd(data.commission)}</dd></div>
            <div className="is-total"><dt>Solde à régler au {formatDate(data.to)}</dt><dd>{usd(data.due)}</dd></div>
            <div><dt>Déjà réglé en tout</dt><dd>{usd(data.settled)}</dd></div>
          </dl>
          {data.due > 0 && data.due < MIN_SETTLEMENT && <p className="adm-muted">Solde inférieur à 20 $ : selon le projet d’accord, il est reporté au relevé suivant.</p>}
          {data.due < 0 && <p className="adm-muted">Solde en votre faveur après un remboursement : il sera déduit du prochain relevé.</p>}
          <div className="areq-actions">
            <button type="button" className="adm-btn adm-btn-ghost" onClick={() => void copyDialog({ title: "Relevé à envoyer", message: "Copiez ce texte dans votre e-mail au partenaire.", text: statementText(data) })}>
              <Copy size={16} /> Copier le relevé
            </button>
            {data.to_approve > 0 && <button type="button" className="adm-btn adm-btn-primary" disabled={busy} onClick={() => void act("approve")}>Validé par le partenaire</button>}
            {data.open > 0 && data.to_approve === 0 && data.due >= 0 && <button type="button" className="adm-btn adm-btn-primary" disabled={busy} onClick={() => void act("settle")}>Marquer comme réglée</button>}
          </div>
        </>
      )}
    </section>
  );
}
