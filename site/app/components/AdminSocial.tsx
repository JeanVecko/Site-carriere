"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ExternalLink,
  ImagePlus,
  Megaphone,
  Plus,
  Share2,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Announcement, adminHeaders, apiRequest, decodeEntities, detailHref, formatDate, isExpired } from "../lib/api";
import { dayValue } from "../lib/greetings";
import {
  SOCIAL_CHANNELS,
  SOCIAL_KINDS,
  SocialChannel,
  SocialKind,
  SocialPost,
  SocialStats,
  SocialSuggestion,
  SocialWeek,
  daySuggestions,
  missingChannels,
  weekDays,
} from "../lib/social";
import { confirmDialog } from "./Dialogs";

type Toast = (toast: { type: "success" | "error"; text: string }) => void;
export type PosterPreset = { mode: "voeux" | "promo"; date: string; key: string };

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
const shortDay = (day: string) => {
  const [year, month, date] = day.split("-").map(Number);
  const label = new Date(year, month - 1, date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  return label.charAt(0).toUpperCase() + label.slice(1);
};
const number = (value: number) => Number(value || 0).toLocaleString("fr-FR");

/** Calendrier des publications : la semaine, les réseaux à cocher, les offres pas encore partagées et le bilan du mois. */
export default function AdminSocial({
  announcements,
  onShare,
  onCreatePoster,
  setToast,
}: {
  announcements: Announcement[];
  onShare: (item: Announcement) => void;
  onCreatePoster: (preset: PosterPreset) => void;
  setToast: Toast;
}) {
  const today = dayValue(new Date());
  const [reference, setReference] = useState(() => new Date());
  const days = useMemo(() => weekDays(reference), [reference]);
  const [week, setWeek] = useState<SocialWeek | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState<{ day: string; title: string; kind: SocialKind } | null>(null);
  const [showAllOffers, setShowAllOffers] = useState(false);
  // Incrémenté à chaque changement : le bilan du mois se recharge.
  const [changes, setChanges] = useState(0);

  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    apiRequest<SocialWeek>(`/admin/social?from=${days[0]}&to=${days[6]}`, { headers: adminHeaders() })
      .then((data) => {
        if (!active) return;
        setWeek(data);
        setError("");
      })
      .catch((loadError) => active && setError(errorText(loadError, "Chargement impossible.")));
    return () => {
      active = false;
    };
  }, [days, version]);

  const posts = week?.posts || [];
  const byDay = (day: string) => posts.filter((post) => post.day === day);
  const shared = new Set(week?.shared_offer_ids || []);
  const planned = new Set(posts.filter((post) => post.announcement_id).map((post) => String(post.announcement_id)));
  const toShare = announcements
    .filter((item) => !item.hidden && !item.filled_at && !isExpired(item) && !shared.has(String(item.id)))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

  function shiftWeek(weeks: number) {
    setReference((current) => new Date(current.getFullYear(), current.getMonth(), current.getDate() + weeks * 7));
  }

  async function create(body: { day: string; title: string; kind: SocialKind; theme?: string; announcement_id?: number | string }, message: string) {
    try {
      const post = await apiRequest<SocialPost>("/admin/social", { method: "POST", headers: adminHeaders(), body: JSON.stringify(body) });
      setWeek((current) => (current && post.day >= current.from && post.day <= current.to ? { ...current, posts: [...current.posts, post] } : current));
      setToast({ type: "success", text: message });
      setChanges((value) => value + 1);
      return true;
    } catch (createError) {
      setToast({ type: "error", text: errorText(createError, "Ajout impossible.") });
      return false;
    }
  }

  async function toggle(post: SocialPost, channel: SocialChannel) {
    const channels = { ...post.channels };
    if (channels[channel]) delete channels[channel];
    else channels[channel] = new Date().toISOString();
    // Affichage immédiat, puis enregistrement.
    setWeek((current) => current && { ...current, posts: current.posts.map((entry) => (entry.id === post.id ? { ...entry, channels } : entry)) });
    try {
      await apiRequest(`/admin/social/${post.id}`, { method: "PATCH", headers: adminHeaders(), body: JSON.stringify({ channels }) });
      setChanges((value) => value + 1);
      if (post.announcement_id) reload();
    } catch (toggleError) {
      setToast({ type: "error", text: errorText(toggleError, "Enregistrement impossible.") });
      reload();
    }
  }

  async function remove(post: SocialPost) {
    if (!(await confirmDialog({ tone: "danger", title: "Retirer cette publication du calendrier ?", message: `« ${post.title} » sera retirée du calendrier. Rien n’est supprimé sur vos réseaux.`, confirmLabel: "Retirer" }))) return;
    try {
      await apiRequest(`/admin/social/${post.id}`, { method: "DELETE", headers: adminHeaders() });
      setWeek((current) => current && { ...current, posts: current.posts.filter((entry) => entry.id !== post.id) });
      setChanges((value) => value + 1);
    } catch (removeError) {
      setToast({ type: "error", text: errorText(removeError, "Suppression impossible.") });
    }
  }

  function addSuggestion(day: string, suggestion: SocialSuggestion) {
    void create({ day, title: suggestion.title, kind: suggestion.kind, theme: suggestion.key }, "Ajoutée au calendrier.");
  }

  async function saveAdding() {
    if (!adding || !adding.title.trim()) return;
    if (await create({ day: adding.day, title: adding.title, kind: adding.kind }, "Publication ajoutée au calendrier.")) setAdding(null);
  }

  const weekLabel = `${formatDate(days[0])} au ${formatDate(days[6])}`;
  const isCurrentWeek = days.includes(today);
  const visibleOffers = showAllOffers ? toShare : toShare.slice(0, 6);

  return (
    <div className="adm-social">
      <section className="adm-card">
        <header className="adm-card-header adm-articles-head">
          <div>
            <h2>Calendrier des publications</h2>
            <p>Cochez chaque réseau une fois la publication faite. Rien n’est publié automatiquement.</p>
          </div>
          <button type="button" className="adm-btn adm-btn-primary" onClick={() => setAdding({ day: days.includes(today) ? today : days[0], title: "", kind: "autre" })}>
            <Plus size={16} /> Ajouter une publication
          </button>
        </header>

        <div className="adm-social-nav">
          <button type="button" className="adm-icon-btn" onClick={() => shiftWeek(-1)} aria-label="Semaine précédente" title="Semaine précédente">
            <ChevronLeft size={16} />
          </button>
          <strong>Semaine du {weekLabel}</strong>
          <button type="button" className="adm-icon-btn" onClick={() => shiftWeek(1)} aria-label="Semaine suivante" title="Semaine suivante">
            <ChevronRight size={16} />
          </button>
          {!isCurrentWeek && (
            <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setReference(new Date())}>
              Cette semaine
            </button>
          )}
        </div>

        {adding && (
          <div className="adm-social-add">
            <label className="adm-field">
              <span>Jour</span>
              <select value={adding.day} onChange={(event) => setAdding({ ...adding, day: event.target.value })}>
                {days.map((day) => (
                  <option key={day} value={day}>
                    {shortDay(day)}
                  </option>
                ))}
              </select>
            </label>
            <label className="adm-field">
              <span>Type</span>
              <select value={adding.kind} onChange={(event) => setAdding({ ...adding, kind: event.target.value as SocialKind })}>
                {(Object.keys(SOCIAL_KINDS) as SocialKind[]).map((kind) => (
                  <option key={kind} value={kind}>
                    {SOCIAL_KINDS[kind]}
                  </option>
                ))}
              </select>
            </label>
            <label className="adm-field adm-social-add-title">
              <span>Ce qui sera publié</span>
              <input
                value={adding.title}
                maxLength={160}
                autoFocus
                placeholder="Ex. : Vidéo TikTok « 3 erreurs dans un CV »"
                onChange={(event) => setAdding({ ...adding, title: event.target.value })}
                onKeyDown={(event) => event.key === "Enter" && void saveAdding()}
              />
            </label>
            <div className="adm-social-add-actions">
              <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setAdding(null)}>
                Annuler
              </button>
              <button type="button" className="adm-btn adm-btn-primary" disabled={!adding.title.trim()} onClick={() => void saveAdding()}>
                Ajouter
              </button>
            </div>
          </div>
        )}

        {error && (
          <p className="adm-alert adm-alert-error" role="alert">
            <TriangleAlert size={16} /> {error}
          </p>
        )}

        <div className="adm-social-week">
          {days.map((day) => {
            const dayPosts = byDay(day);
            const past = day < today;
            const suggestions = past
              ? []
              : daySuggestions(day).filter((suggestion) => !dayPosts.some((post) => post.kind === suggestion.kind && post.theme === suggestion.key));
            return (
              <section key={day} className={`adm-social-day${day === today ? " is-today" : ""}${past ? " is-past" : ""}`} aria-label={shortDay(day)}>
                <header>
                  <strong>{shortDay(day)}</strong>
                  {day === today && <em>Aujourd’hui</em>}
                </header>
                {dayPosts.map((post) => {
                  const missing = missingChannels(post);
                  return (
                    <article key={post.id} className={`adm-social-post is-${post.kind}${missing.length === 0 ? " is-done" : ""}`}>
                      <div className="adm-social-post-head">
                        <span>{SOCIAL_KINDS[post.kind]}</span>
                        <button type="button" className="adm-social-remove" onClick={() => void remove(post)} aria-label={`Retirer « ${post.title} »`} title="Retirer du calendrier">
                          <Trash2 size={13} />
                        </button>
                      </div>
                      <p>
                        {post.offer_slug ? (
                          <a href={detailHref({ id: post.announcement_id || "", slug: post.offer_slug, title: post.offer_title || post.title, category: post.offer_category })} target="_blank" rel="noreferrer">
                            {post.title} <ExternalLink size={11} />
                          </a>
                        ) : (
                          post.title
                        )}
                      </p>
                      <div className="adm-social-channels" role="group" aria-label="Réseaux où c’est publié">
                        {SOCIAL_CHANNELS.map((channel) => {
                          const done = Boolean(post.channels[channel.id]);
                          return (
                            <button
                              key={channel.id}
                              type="button"
                              className={`is-${channel.id}${done ? " is-on" : ""}`}
                              aria-pressed={done}
                              onClick={() => void toggle(post, channel.id)}
                              title={done ? `Publié sur ${channel.label} — cliquer pour décocher` : `Marquer comme publié sur ${channel.label}`}
                            >
                              {done ? <Check size={12} /> : null} {channel.label}
                            </button>
                          );
                        })}
                      </div>
                      {(post.kind === "promo" || post.kind === "voeux") && post.theme && missing.length > 0 && (
                        <button type="button" className="adm-social-poster" onClick={() => onCreatePoster({ mode: post.kind === "promo" ? "promo" : "voeux", date: post.day, key: post.theme })}>
                          <ImagePlus size={13} /> Créer l’affiche
                        </button>
                      )}
                    </article>
                  );
                })}
                {suggestions.map((suggestion) => (
                  <div key={`${suggestion.kind}-${suggestion.key}`} className="adm-social-suggest">
                    <span>
                      <Megaphone size={13} /> {suggestion.title}
                    </span>
                    <div>
                      <button type="button" onClick={() => addSuggestion(day, suggestion)} title="Ajouter au calendrier">
                        <Plus size={13} /> Prévoir
                      </button>
                      <button type="button" onClick={() => onCreatePoster({ mode: suggestion.kind, date: day, key: suggestion.key })} title="Préparer l’affiche dans Souhaits">
                        <ImagePlus size={13} /> Affiche
                      </button>
                    </div>
                  </div>
                ))}
                {dayPosts.length === 0 && suggestions.length === 0 && <p className="adm-social-empty">{past ? "Rien de noté" : "Rien de prévu"}</p>}
              </section>
            );
          })}
        </div>
      </section>

      <div className="adm-grid-2">
        <section className="adm-card">
          <header className="adm-card-header">
            <h2>
              <Share2 size={16} /> Offres à partager {toShare.length > 0 && <span className="adm-social-count">{toShare.length}</span>}
            </h2>
          </header>
          {toShare.length === 0 ? (
            <p className="adm-muted">
              <CircleCheck size={15} /> Toutes les offres en ligne ont déjà été partagées sur au moins un réseau.
            </p>
          ) : (
            <>
              <p className="adm-muted">Offres en ligne jamais cochées comme publiées sur un réseau, les plus récentes d’abord.</p>
              <ul className="adm-social-offers">
                {visibleOffers.map((item) => (
                  <li key={String(item.id)}>
                    <div>
                      <strong>{decodeEntities(item.title)}</strong>
                      <small>
                        {decodeEntities(item.company)} · publiée le {formatDate(item.created_at)}
                        {planned.has(String(item.id)) ? " · prévue cette semaine" : ""}
                      </small>
                    </div>
                    <div className="adm-social-offer-actions">
                      <button type="button" className="adm-btn adm-btn-ghost" onClick={() => onShare(item)}>
                        <Share2 size={14} /> Kit de partage
                      </button>
                      {!planned.has(String(item.id)) && (
                        <button
                          type="button"
                          className="adm-btn adm-btn-ghost"
                          onClick={() => void create({ day: today, title: decodeEntities(item.title), kind: "offre", announcement_id: item.id || "" }, "Offre ajoutée au calendrier d’aujourd’hui.")}
                        >
                          <CalendarDays size={14} /> Aujourd’hui
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {toShare.length > 6 && (
                <button type="button" className="adm-link" onClick={() => setShowAllOffers((value) => !value)}>
                  {showAllOffers ? "Afficher moins" : `Afficher les ${toShare.length} offres`}
                </button>
              )}
            </>
          )}
        </section>

        <SocialMonth changes={changes} />
      </div>
    </div>
  );
}

function SocialMonth({ changes }: { changes: number }) {
  const [month, setMonth] = useState(() => dayValue(new Date()).slice(0, 7));
  const [stats, setStats] = useState<SocialStats | null>(null);
  useEffect(() => {
    let active = true;
    apiRequest<SocialStats>(`/admin/social/stats?month=${month}`, { headers: adminHeaders() })
      .then((data) => active && setStats(data))
      .catch(() => active && setStats(null));
    return () => {
      active = false;
    };
  }, [month, changes]);
  const label = (channel: string) => SOCIAL_CHANNELS.find((item) => item.id === channel)?.label || channel;
  return (
    <section className="adm-card">
      <header className="adm-card-header">
        <h2>
          <BarChart3 size={16} /> Bilan du mois
        </h2>
        <input className="adm-social-month" type="month" value={month} max={dayValue(new Date()).slice(0, 7)} onChange={(event) => event.target.value && setMonth(event.target.value)} aria-label="Mois" />
      </header>
      {!stats ? (
        <p className="adm-muted">Chargement…</p>
      ) : (
        <>
          <table className="adm-social-stats">
            <thead>
              <tr>
                <th>Réseau</th>
                <th>Publications</th>
                <th>Visites venues</th>
                <th>Clics « Postuler »</th>
              </tr>
            </thead>
            <tbody>
              {stats.channels.map((row) => (
                <tr key={row.channel}>
                  <td>
                    <span className={`adm-social-dot is-${row.channel}`} /> {label(row.channel)}
                  </td>
                  <td>{number(row.posts)}</td>
                  <td>{number(row.views)}</td>
                  <td>{number(row.applies)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="adm-muted adm-social-note">
            Les visites sont celles arrivées par les liens partagés depuis le kit de partage (lien suivi de chaque réseau).
          </p>
        </>
      )}
    </section>
  );
}

/** Rappel du tableau de bord : les publications du jour et les réseaux qui restent à faire. */
export function SocialToday({ onOpen }: { onOpen: () => void }) {
  const today = dayValue(new Date());
  const [posts, setPosts] = useState<SocialPost[] | null>(null);
  useEffect(() => {
    let active = true;
    apiRequest<SocialWeek>(`/admin/social?from=${today}&to=${today}`, { headers: adminHeaders() })
      .then((data) => active && setPosts(data.posts))
      .catch(() => active && setPosts(null));
    return () => {
      active = false;
    };
  }, [today]);
  if (!posts) return null;
  const pending = posts.filter((post) => missingChannels(post).length > 0);
  const done = posts.length > 0 && pending.length === 0;
  return (
    <section className={`adm-card adm-social-today${done ? " is-done" : ""}`}>
      <div className="adm-social-today-text">
        {done ? <CircleCheck size={20} /> : <CalendarDays size={20} />}
        <div>
          <strong>
            {posts.length === 0
              ? "Aucune publication prévue aujourd’hui"
              : done
                ? "Tout est publié aujourd’hui"
                : `Publications du jour : ${pending.length} à terminer`}
          </strong>
          {pending.length > 0 ? (
            <ul>
              {pending.slice(0, 3).map((post) => (
                <li key={post.id}>
                  {post.title} — reste : {missingChannels(post).map((channel) => channel.label).join(", ")}
                </li>
              ))}
            </ul>
          ) : posts.length === 0 ? (
            <span>Préparez l’affiche du jour et notez-la dans le calendrier.</span>
          ) : (
            <span>Bravo, rien ne reste à publier.</span>
          )}
        </div>
      </div>
      <button type="button" className="adm-btn adm-btn-ghost" onClick={onOpen}>
        Ouvrir le calendrier
      </button>
    </section>
  );
}
