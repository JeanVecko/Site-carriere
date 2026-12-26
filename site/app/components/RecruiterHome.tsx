"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, CircleCheckBig, FilePlus2, Heart, Inbox } from "lucide-react";
import Link from "@/app/components/Link";
import { ActivityChart, Donut } from "./AdminActivity";
import { TopViewsChart } from "./AdminCharts";
import { apiRequest, daysLeft, decodeEntities, detailHref, formatDate, recruiterHeaders, type Announcement, type JobApplication } from "../lib/api";
import type { Offer, RecruiterSection } from "./RecruiterSpace";

type Task = { key: string; title: string; kind: string; detail: string; section: RecruiterSection; alert?: boolean };

const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("fr-FR")} ${count > 1 ? many : one}`;

// Ce qui attend le recruteur : nouvelles candidatures d'abord, puis offres qui arrivent à leur date limite.
function recruiterTasks(offers: Offer[]): Task[] {
  const fresh = offers
    .filter((offer) => Number(offer.applications_new || 0) > 0)
    .map((offer) => ({ key: `c${offer.id}`, title: decodeEntities(offer.title), kind: "Candidatures", detail: plural(Number(offer.applications_new), "nouvelle"), section: "applications" as const }));
  const ending = offers.flatMap((offer): Task[] => {
    const left = daysLeft(offer.deadline);
    if (offer.hidden || offer.filled_at || left === null || left < 0 || left > 3) return [];
    return [{ key: `d${offer.id}`, title: decodeEntities(offer.title), kind: "Date limite", detail: left === 0 ? "Aujourd’hui" : left === 1 ? "Demain" : `Dans ${left} jours`, section: "offers", alert: true }];
  });
  return [...fresh, ...ending];
}

/** Accueil de l'espace recruteur : mêmes cartes et graphiques que le tableau de bord de l'administration. */
export default function RecruiterHome({ offers, applicationsEnabled, version, goTo }: { offers: Offer[]; applicationsEnabled: boolean; version: number; goTo: (section: RecruiterSection) => void }) {
  const [applications, setApplications] = useState<JobApplication[] | null>(null);
  const sum = (key: "views" | "apply_clicks" | "saves" | "applications" | "applications_new") => offers.reduce((total, offer) => total + Number(offer[key] || 0), 0);
  const online = offers.filter((offer) => !offer.hidden);
  const received = sum("applications");
  const views = sum("views");
  const applies = sum("apply_clicks");
  const tasks = recruiterTasks(offers);
  const soon = online
    .filter((offer) => offer.deadline)
    .sort((a, b) => String(a.deadline).localeCompare(String(b.deadline)))
    .slice(0, 5);

  useEffect(() => {
    if (!received) return;
    let current = true;
    apiRequest<JobApplication[]>("/recruiter/applications", { headers: recruiterHeaders() })
      .then((list) => current && setApplications(list))
      .catch(() => undefined); // l'anneau montre alors les offres
    return () => {
      current = false;
    };
  }, [received, version]);

  const byStatus = (...statuses: string[]) => (applications || []).filter((item) => statuses.includes(item.status)).length;
  const seeAll = (section: RecruiterSection, label: string) => (
    <button type="button" className="adm-link" aria-label={`Tout voir : ${label}`} onClick={() => goTo(section)}>
      Tout voir <ArrowUpRight size={14} />
    </button>
  );

  return (
    <div className="tdb">
      {offers.length === 0 && (
        <section className="adm-card rcs-start">
          <div>
            <h2>Publiez votre première offre</h2>
            <p>Remplissez le formulaire : nous relisons l’offre, puis nous la mettons en ligne. Vos chiffres apparaîtront ici.</p>
          </div>
          <button type="button" className="adm-btn adm-btn-primary" onClick={() => goTo("publish")}>
            <FilePlus2 size={16} /> Préparer une offre
          </button>
        </section>
      )}

      <section className="tdb-heroes" aria-label="Indicateurs principaux">
        <article className="adm-card tdb-hero">
          <header>
            <h2>Offres en ligne</h2>
            {seeAll("offers", "vos offres")}
          </header>
          <strong>{online.length.toLocaleString("fr-FR")}</strong>
          <p>{offers.length > online.length ? `Sur ${plural(offers.length, "offre publiée", "offres publiées")}` : "Visibles sur le site"}</p>
        </article>
        <article className="adm-card tdb-hero">
          <header>
            <h2>Consultations</h2>
          </header>
          <strong>{views.toLocaleString("fr-FR")}</strong>
          <p>Toutes vos offres</p>
        </article>
        <article className="adm-card tdb-hero">
          <header>
            <h2>Clics « Postuler »</h2>
          </header>
          <strong>{applies.toLocaleString("fr-FR")}</strong>
          <p>{views > 0 ? `${((applies / views) * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} % des consultations` : "Toutes vos offres"}</p>
        </article>
      </section>

      <nav className="tdb-minis" aria-label="Autres indicateurs">
        <button type="button" onClick={() => goTo("applications")}>
          <Inbox size={18} aria-hidden="true" />
          <span>
            Candidatures reçues
            {sum("applications_new") > 0 ? <small>dont {plural(sum("applications_new"), "nouvelle")}</small> : !applicationsEnabled && <small>Réception à activer</small>}
          </span>
          <strong>{received.toLocaleString("fr-FR")}</strong>
        </button>
        <button type="button" onClick={() => goTo("offers")}>
          <Heart size={18} aria-hidden="true" />
          <span>Sauvegardes par des candidats</span>
          <strong>{sum("saves").toLocaleString("fr-FR")}</strong>
        </button>
        <button type="button" onClick={() => goTo("offers")}>
          <CircleCheckBig size={18} aria-hidden="true" />
          <span>Offres terminées</span>
          <strong>{(offers.length - online.length).toLocaleString("fr-FR")}</strong>
        </button>
      </nav>

      {offers.length > 0 && (
        <>
          <div className="tdb-row">
            <ActivityChart key={version} ready path="/recruiter/stats/activity" headers={recruiterHeaders} />
            <section className="adm-card">
              <header className="adm-card-header">
                <h2>{applications?.length ? "Suivi des candidatures" : "Vos offres"}</h2>
                {applications?.length ? seeAll("applications", "candidatures") : null}
              </header>
              {applications?.length ? (
                <Donut
                  center="candidatures"
                  parts={[
                    { label: "À étudier", count: byStatus("nouvelle") },
                    { label: "Présélection, entretien", count: byStatus("preselectionnee", "entretien") },
                    { label: "Retenues", count: byStatus("retenue") },
                    { label: "Non retenues", count: byStatus("non_retenue") },
                  ]}
                />
              ) : (
                <Donut
                  center="offres"
                  parts={[
                    { label: "En ligne", count: online.length },
                    { label: "Date limite passée", count: offers.filter((offer) => offer.hidden && !offer.filled_at).length },
                    { label: "Poste pourvu", count: offers.filter((offer) => offer.filled_at).length },
                  ]}
                />
              )}
            </section>
          </div>

          <div className="tdb-row">
            <section className="adm-card">
              <header className="adm-card-header">
                <h2>À traiter {tasks.length > 0 && <em className="tdb-count">{tasks.length}</em>}</h2>
              </header>
              {tasks.length === 0 ? (
                <p className="adm-empty">Tout est à jour, rien n’attend votre réponse.</p>
              ) : (
                <table className="tdb-tasks rcs-tasks">
                  <thead>
                    <tr>
                      <th scope="col">Offre</th>
                      <th scope="col">Type</th>
                      <th scope="col">Détail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.slice(0, 6).map((task) => (
                      <tr key={task.key}>
                        <td><button type="button" onClick={() => goTo(task.section)}>{task.title}</button></td>
                        <td><span className={`tdb-kind${task.alert ? " is-alert" : ""}`}>{task.kind}</span></td>
                        <td>{task.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            <section className="adm-card">
              <header className="adm-card-header">
                <h2>Dates limites</h2>
                {seeAll("offers", "vos offres")}
              </header>
              {soon.length === 0 ? (
                <p className="adm-empty">Aucune date limite à venir.</p>
              ) : (
                <ul className="tdb-dates">
                  {soon.map((offer) => {
                    const day = new Date(`${String(offer.deadline).slice(0, 10)}T00:00:00Z`);
                    return (
                      <li key={String(offer.id)}>
                        <time dateTime={String(offer.deadline).slice(0, 10)}>
                          <strong>{day.getUTCDate()}</strong>
                          <span>{day.toLocaleDateString("fr-FR", { month: "short", timeZone: "UTC" })}</span>
                        </time>
                        <div>
                          <Link href={detailHref(offer)} target="_blank">{decodeEntities(offer.title)}</Link>
                          <span>Publiée le {formatDate(offer.created_at)}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <section className="adm-card">
            <header className="adm-card-header">
              <h2>Offres les plus consultées</h2>
              {seeAll("offers", "vos offres")}
            </header>
            <TopViewsChart announcements={offers as unknown as Announcement[]} />
          </section>
        </>
      )}
    </div>
  );
}
