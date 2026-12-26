"use client";

import { useEffect, useRef, useState } from "react";
import { adminHeaders, apiRequest, formatDate, type Announcement } from "../lib/api";

/* Graphiques principaux des tableaux de bord admin et recruteur (SVG, aucune dépendance) :
   courbe des consultations et des clics « Postuler », anneau des publications par catégorie. */

type Period = "24h" | "7d" | "30d" | "12m";
type Point = { at: string; views: number | null; applies: number | null };
type Activity = { period: Period; since: string | null; points: Point[] };
type SerieKey = "views" | "applies";

const PERIODS: Array<{ id: Period; label: string }> = [
  { id: "24h", label: "24 heures" },
  { id: "7d", label: "7 jours" },
  { id: "30d", label: "30 jours" },
  { id: "12m", label: "12 mois" },
];
const SERIES: Array<{ key: SerieKey; label: string }> = [
  { key: "views", label: "Consultations" },
  { key: "applies", label: "Clics « Postuler »" },
];
const HEIGHT = 280;
const PAD = { top: 16, right: 14, bottom: 30, left: 46 };
const number = (value: number) => value.toLocaleString("fr-FR");

// Date d'une tranche (« 2026-12-26T14 », « 2026-12-26 » ou « 2026-12 »), lue telle quelle : c'est déjà l'heure de Kinshasa.
function bucketLabel(at: string, long: boolean): string {
  const date = new Date(`${at.length === 7 ? `${at}-01T00` : at.length === 10 ? `${at}T00` : at}:00:00Z`);
  const format = (options: Intl.DateTimeFormatOptions) => date.toLocaleDateString("fr-FR", { timeZone: "UTC", ...options });
  if (at.length === 7) return long ? format({ month: "long", year: "numeric" }) : format({ month: "short" }).replace(".", "");
  if (at.length === 10) return long ? format({ weekday: "long", day: "numeric", month: "long" }) : format({ day: "numeric", month: "short" }).replace(".", "");
  const hour = `${Number(at.slice(11, 13))} h`;
  return long ? `${format({ weekday: "long", day: "numeric", month: "long" })}, ${hour}` : hour;
}

// Graduations rondes : 0, 50, 100… (4 intervalles au plus).
function niceScale(max: number): number[] {
  const raw = Math.max(max, 4) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((value) => value >= raw && Number.isInteger(value)) || Math.ceil(raw));
  return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, index) => index * step);
}

// Courbe douce qui passe par chaque valeur sans jamais la dépasser (interpolation monotone).
function smoothPath(points: Array<[number, number]>): string {
  if (points.length === 0) return "";
  const slopes = points.slice(1).map(([x, y], index) => (y - points[index][1]) / (x - points[index][0]));
  const tangents = points.map((_, index) => {
    const before = slopes[index - 1];
    const after = slopes[index];
    if (before === undefined || after === undefined) return before ?? after ?? 0;
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return points.reduce((path, [x, y], index) => {
    if (index === 0) return `M${x},${y}`;
    const [px, py] = points[index - 1];
    const third = (x - px) / 3;
    return `${path} C${px + third},${py + tangents[index - 1] * third} ${x - third},${y - tangents[index] * third} ${x},${y}`;
  }, "");
}

/** Consultations et clics dans le temps. `ready` : les données du tableau de bord sont chargées (recharge aussi la courbe). */
export function ActivityChart({ ready, path = "/admin/stats/activity", headers = adminHeaders }: { ready: boolean; path?: string; headers?: () => Record<string, string> }) {
  const [period, setPeriod] = useState<Period>("30d");
  const [data, setData] = useState<Activity | null>(null);
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState<SerieKey | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [width, setWidth] = useState(720);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ready) return;
    let current = true;
    apiRequest<Activity>(`${path}?period=${period}`, { headers: headers() })
      .then((result) => {
        if (!current) return;
        setData(result);
        setFailed(false);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [period, ready, path, headers]);

  // Largeur réelle : les textes gardent leur taille sur téléphone.
  useEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry.contentRect.width))));
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  const points = data?.points || [];
  const shown = SERIES.filter((serie) => serie.key !== hidden);
  const ticks = niceScale(Math.max(0, ...points.flatMap((point) => shown.map((serie) => point[serie.key] || 0))));
  const top = ticks[ticks.length - 1];
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (index: number) => PAD.left + (points.length > 1 ? (index / (points.length - 1)) * plotW : plotW / 2);
  const y = (value: number) => PAD.top + plotH - (value / top) * plotH;
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(plotW / 58))));
  const total = (key: SerieKey) => points.reduce((sum, point) => sum + (point[key] || 0), 0);
  const measured = points.filter((point) => point.views !== null);
  const point = active === null ? null : points[active];

  function follow(event: React.PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.round(((event.clientX - box.left - PAD.left) / plotW) * (points.length - 1));
    setActive(Math.min(points.length - 1, Math.max(0, index)));
  }
  function move(event: React.KeyboardEvent) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step || !points.length) return;
    event.preventDefault();
    setActive((index) => Math.min(points.length - 1, Math.max(0, (index ?? points.length - 1 - step) + step)));
  }

  return (
    <section className="adm-card tdb-activity" aria-labelledby="tdb-activity-title">
      <h2 id="tdb-activity-title" className="tdb-hidden">Consultations et clics « Postuler »</h2>
      <header className="tdb-activity-head">
        <div className="tdb-series" role="group" aria-label="Courbes affichées">
          {SERIES.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={hidden !== key}
              title={hidden === key ? `Afficher : ${label}` : `Masquer : ${label}`}
              onClick={() => setHidden((value) => (value === key ? null : key))}
            >
              <i className={`tdb-dot is-${key}`} aria-hidden="true" />
              {label}
              <strong>{data ? number(total(key)) : "—"}</strong>
            </button>
          ))}
        </div>
        <div className="tdb-periods" role="group" aria-label="Période">
          {PERIODS.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={period === id} onClick={() => { setPeriod(id); setActive(null); }}>
              {label}
            </button>
          ))}
        </div>
      </header>

      <div className="tdb-plot" ref={frame} aria-busy={!data && !failed}>
        {failed ? (
          <p className="adm-empty">La courbe est indisponible pour le moment. Les autres chiffres restent à jour.</p>
        ) : !data ? (
          <p className="adm-empty">Chargement de la courbe…</p>
        ) : measured.length === 0 ? (
          <p className="adm-empty">La courbe apparaîtra dès les premières visites.</p>
        ) : (
          <>
            <svg
              width={width}
              height={HEIGHT}
              viewBox={`0 0 ${width} ${HEIGHT}`}
              role="img"
              tabIndex={0}
              aria-label={`${SERIES.map((serie) => `${serie.label} : ${number(total(serie.key))}`).join(", ")}. Flèches gauche et droite pour parcourir les dates.`}
              onPointerMove={follow}
              onPointerDown={follow}
              onPointerLeave={() => setActive(null)}
              onBlur={() => setActive(null)}
              onKeyDown={move}
            >
              <defs>
                {SERIES.map(({ key }) => (
                  <linearGradient key={key} id={`tdb-fill-${key}`} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0" className={`tdb-stop is-${key}`} stopOpacity=".26" />
                    <stop offset="1" className={`tdb-stop is-${key}`} stopOpacity="0" />
                  </linearGradient>
                ))}
              </defs>
              {ticks.map((tick) => (
                <g key={tick}>
                  <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} className={tick === 0 ? "viz-baseline" : "viz-grid"} />
                  <text x={PAD.left - 9} y={y(tick) + 4} className="viz-axis" textAnchor="end">{number(tick)}</text>
                </g>
              ))}
              {points.map((entry, index) =>
                (points.length - 1 - index) % every === 0 ? (
                  <text key={entry.at} x={x(index)} y={HEIGHT - 8} className="viz-axis" textAnchor={index === points.length - 1 ? "end" : index === 0 ? "start" : "middle"}>
                    {bucketLabel(entry.at, false)}
                  </text>
                ) : null,
              )}
              {shown.map(({ key }) => {
                const line = points.flatMap((entry, index): Array<[number, number]> => (entry[key] === null ? [] : [[x(index), y(entry[key])]]));
                const path = smoothPath(line);
                return (
                  <g key={key}>
                    {line.length > 1 && <path d={`${path} L${line[line.length - 1][0]},${y(0)} L${line[0][0]},${y(0)} Z`} fill={`url(#tdb-fill-${key})`} />}
                    <path d={path} className={`tdb-line is-${key}`} />
                    {line.length === 1 && <circle cx={line[0][0]} cy={line[0][1]} r="5" className={`tdb-mark is-${key}`} />}
                  </g>
                );
              })}
              {active !== null && point && (
                <g>
                  <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={y(0)} className="tdb-cross" />
                  {shown.map(({ key }) => (point[key] === null ? null : <circle key={key} cx={x(active)} cy={y(point[key])} r="5" className={`tdb-mark is-${key}`} />))}
                </g>
              )}
            </svg>
            {active !== null && point && (
              <div className="tdb-tip" role="status" style={{ left: Math.min(width - 100, Math.max(100, x(active))) }}>
                <span>{bucketLabel(point.at, true)}</span>
                {point.views === null ? (
                  <em>Pas encore mesuré</em>
                ) : (
                  shown.map(({ key, label }) => (
                    <p key={key}>
                      <i className={`tdb-dot is-${key}`} aria-hidden="true" /> {label} <strong>{number(point[key] || 0)}</strong>
                    </p>
                  ))
                )}
              </div>
            )}
          </>
        )}
      </div>

      {data && !failed && measured.length > 0 && (
        <footer className="tdb-activity-foot">
          <details>
            <summary>Voir les chiffres</summary>
            <div className="tdb-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    {SERIES.map((serie) => <th key={serie.key} scope="col">{serie.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {[...measured].reverse().map((entry) => (
                    <tr key={entry.at}>
                      <th scope="row">{bucketLabel(entry.at, true)}</th>
                      <td>{number(entry.views || 0)}</td>
                      <td>{number(entry.applies || 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          {data.since && measured.length < points.length && <span>Mesure commencée le {formatDate(data.since)}</span>}
        </footer>
      )}
    </section>
  );
}

const CATEGORIES = [
  { category: "Offre d’emploi", label: "Offres d’emploi" },
  { category: "Appel d’offre", label: "Appels d’offres" },
  { category: "Annonce", label: "Annonces" },
];

/** Anneau : publications en ligne par catégorie. */
export function CategoryDonut({ items }: { items: Announcement[] }) {
  const parts = CATEGORIES.map((entry) => ({ label: entry.label, count: items.filter((item) => item.category === entry.category).length }));
  return <Donut parts={parts} center="en ligne" empty="Aucune publication en ligne." />;
}

/** Anneau de 4 parts au plus, avec sa légende chiffrée. */
export function Donut({ parts: list, center, empty = "Aucune donnée." }: { parts: Array<{ label: string; count: number }>; center: string; empty?: string }) {
  const [active, setActive] = useState<number | null>(null);
  const parts = list.map((entry, index) => ({ ...entry, slot: index + 1 }));
  const total = parts.reduce((sum, part) => sum + part.count, 0);
  if (total === 0) return <p className="adm-empty">{empty}</p>;

  const radius = 80;
  const length = 2 * Math.PI * radius;
  const visible = parts.filter((part) => part.count > 0);
  const gap = visible.length > 1 ? 3 : 0;
  const share = (count: number) => {
    const value = (count / total) * 100;
    return value > 0 && value < 1 ? "< 1 %" : `${Math.round(value)} %`;
  };
  const focus = parts.find((part) => part.slot === active);

  return (
    <div className="tdb-donut">
      <div className="tdb-donut-ring">
        <svg viewBox="0 0 200 200" role="img" aria-label={parts.map((part) => `${part.label} : ${part.count}`).join(", ")}>
          {visible.map((part, index) => {
            const before = visible.slice(0, index).reduce((sum, entry) => sum + entry.count, 0);
            return (
              <circle
                key={part.slot}
                cx="100"
                cy="100"
                r={radius}
                className={`tdb-arc is-${part.slot}${active !== null && active !== part.slot ? " is-dim" : ""}`}
                strokeDasharray={`${Math.max(2, (part.count / total) * length - gap)} ${length}`}
                strokeDashoffset={-(before / total) * length}
                transform="rotate(-90 100 100)"
                onPointerEnter={() => setActive(part.slot)}
                onPointerLeave={() => setActive(null)}
              />
            );
          })}
        </svg>
        <div className="tdb-donut-center">
          <strong>{number(focus ? focus.count : total)}</strong>
          <span>{focus ? focus.label : center}</span>
        </div>
      </div>
      <ul>
        {parts.map((part) => (
          <li key={part.slot} onPointerEnter={() => setActive(part.count ? part.slot : null)} onPointerLeave={() => setActive(null)}>
            <i className={`tdb-dot is-cat-${part.slot}`} aria-hidden="true" />
            <span>{part.label}</span>
            <strong>{number(part.count)}</strong>
            <em>{share(part.count)}</em>
          </li>
        ))}
      </ul>
    </div>
  );
}
