"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/app/components/Link";
import { Bell, MapPin, Search, SlidersHorizontal, X } from "lucide-react";
import { Announcement, apiRequest, decodeEntities, isExpired, isTraining } from "../lib/api";
import OfferRow from "./OfferRow";
import AnnouncementTile from "./AnnouncementTile";
import { cityHref } from "../lib/cities";
import { contractHref, contractsWithJobs } from "../lib/contracts";

const CATEGORIES: Record<string, { value: string; title: string; intro: string; noun: string; plural: string }> = {
  jobs: {
    value: "Offre d’emploi",
    title: "Offres d’emploi",
    intro: "Les postes ouverts dans les entreprises, ONG et institutions de la République démocratique du Congo.",
    noun: "offre",
    plural: "offres",
  },
  notices: {
    value: "Annonce",
    title: "Annonces",
    intro: "Missions, projets, formations et opportunités professionnelles partout en RDC.",
    noun: "annonce",
    plural: "annonces",
  },
  // Page /formations : les annonces de type « Formation » et « Séminaire / Conférence ».
  trainings: {
    value: "Annonce",
    title: "Formations",
    intro: "Formations, séminaires et renforcement des capacités proposés par les centres, écoles et formateurs en RDC.",
    noun: "formation",
    plural: "formations",
  },
  tenders: {
    value: "Appel d’offre",
    title: "Appels d’offres",
    intro: "Consultations et marchés publiés par les organisations et institutions.",
    noun: "appel d’offres",
    plural: "appels d’offres",
  },
};

const PERIODS = [
  { value: "all", label: "Toutes les dates", days: Infinity },
  { value: "1", label: "Dernières 24 h", days: 1 },
  { value: "7", label: "7 derniers jours", days: 7 },
  { value: "30", label: "30 derniers jours", days: 30 },
] as const;

const PAGE_SIZE = 12;


// Prix d'une formation, d'après le champ « Prix / frais » (vide = non précisé).
const PRICES = [
  { value: "free", label: "Gratuite" },
  { value: "paid", label: "Payante" },
] as const;
function priceOf(item: Announcement): "" | "free" | "paid" {
  const text = decodeEntities(item.salary || "").trim().toLowerCase();
  if (!text) return "";
  return /gratuit|free|offert|sans frais/.test(text) ? "free" : "paid";
}

// Ville = première partie de la localisation (« Kinshasa · Gombe » → « Kinshasa »).
function cityOf(item: Announcement): string {
  const city = decodeEntities(item.location).split(/[·,(/-]/)[0].trim();
  return city ? city.charAt(0).toUpperCase() + city.slice(1) : "";
}

function countBy(items: Announcement[], key: (item: Announcement) => string): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const value = key(item);
    if (value) counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"));
}

// Page d'une ville (/emplois/kinshasa) : la liste est déjà limitée à cette ville, le filtre « ville » disparaît.
export type CityPlace = { name: string; slug: string; others: Array<{ name: string; slug: string; count: number }> };

// Page d'un type de contrat (/offres/stages) : la liste est déjà limitée à ce contrat, le filtre « contrat » disparaît.
export type ContractTopic = {
  label: string;
  heading: string;
  intro: string;
  others: Array<{ label: string; slug: string; count: number }>;
};

export default function CategoryList({
  category,
  initialItems,
  place,
  topic,
}: {
  category: string;
  initialItems?: Announcement[];
  place?: CityPlace;
  topic?: ContractTopic;
}) {
  const config = CATEGORIES[category];
  // Les annonces s'affichent en grille de cartes avec image ; offres et appels d'offres en liste.
  const trainings = category === "trainings";
  const isGrid = category === "notices" || trainings;
  // Liste fournie par le serveur (affichage immédiat, tenue à jour à chaque publication). L'API n'est appelée
  // depuis le navigateur que si cette liste manque : chaque visite ne réveille donc plus la base de données.
  const [items, setItems] = useState<Announcement[] | null>(initialItems ?? null);
  // Filtres lancés depuis la page d'accueil : /offres?q=comptable&ville=Kinshasa&contrat=CDI
  // Lus après le chargement (et non avec useSearchParams) : le serveur peut ainsi préparer la page complète
  // (titre, liste des offres) dans le HTML, que Google lit directement.
  const [search, setSearch] = useState("");
  const [contracts, setContracts] = useState<string[]>([]);
  const [city, setCity] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect -- filtres de l'adresse, appliqués une fois au chargement */
    if (params.get("q")) setSearch(params.get("q")!);
    if (params.get("contrat")) setContracts([params.get("contrat")!]);
    if (params.get("ville")) setCity(params.get("ville")!);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  const [period, setPeriod] = useState<(typeof PERIODS)[number]["value"]>("all");
  const [price, setPrice] = useState<"" | "free" | "paid">("");
  // Les formations : date limite d'inscription la plus proche d'abord.
  const [sort, setSort] = useState<"recent" | "deadline">(trainings ? "deadline" : "recent");
  const [shown, setShown] = useState(PAGE_SIZE);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Heure de référence pour le filtre « date de publication » (fixée au chargement des offres).
  const [loadedAt, setLoadedAt] = useState(() => Date.now());

  const hasInitial = Boolean(initialItems?.length);
  useEffect(() => {
    if (hasInitial) return;
    apiRequest<Announcement[]>(`/announcements?category=${encodeURIComponent(config.value)}`)
      .then((list) => {
        setLoadedAt(Date.now());
        setItems(list);
      })
      // En cas d'échec, on garde la liste du serveur si elle existe.
      .catch(() => setItems((current) => current ?? []));
  }, [config.value, hasInitial]);

  const all = useMemo(() => (items || []).filter((item) => !trainings || isTraining(item)), [items, trainings]);
  const priceCounts = useMemo(() => countBy(all, priceOf), [all]);
  const contractCounts = useMemo(() => countBy(all, (item) => item.contract_type || ""), [all]);
  const cityCounts = useMemo(() => countBy(all, cityOf), [all]);
  // Liens vers les pages /offres/cdi, /offres/stages… (offres ouvertes seulement), en bas de la liste des offres.
  const contractLinks = useMemo(() => contractsWithJobs(all), [all]);

  const needle = search.trim().toLowerCase();
  const maxDays = PERIODS.find((entry) => entry.value === period)!.days;
  const filtered = all
    .filter((item) => contracts.length === 0 || contracts.includes(item.contract_type || ""))
    .filter((item) => !city || cityOf(item) === city)
    .filter((item) => !price || priceOf(item) === price)
    .filter((item) => maxDays === Infinity || (item.created_at && loadedAt - new Date(item.created_at).getTime() <= maxDays * 86_400_000))
    .filter((item) => decodeEntities(`${item.title} ${item.company} ${item.location} ${item.description}`).toLowerCase().includes(needle))
    .sort((a, b) => {
      // Offres encore ouvertes d'abord ; les offres expirées (encore visibles 24 h) à la fin.
      const expiredGap = Number(isExpired(a)) - Number(isExpired(b));
      if (expiredGap) return expiredGap;
      // Tri par défaut : les offres « à la une » en tête.
      if (sort === "recent" && Boolean(a.featured) !== Boolean(b.featured)) return a.featured ? -1 : 1;
      if (sort === "deadline") {
        if (!a.deadline) return 1;
        if (!b.deadline) return -1;
        return a.deadline.localeCompare(b.deadline);
      }
      return String(b.created_at).localeCompare(String(a.created_at));
    });
  const openCount = filtered.filter((item) => !isExpired(item)).length;
  const activeFilters = contracts.length + (city ? 1 : 0) + (period !== "all" ? 1 : 0) + (price ? 1 : 0);

  const resetPaging = () => setShown(PAGE_SIZE);
  const toggleContract = (value: string) => {
    setContracts((list) => (list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value]));
    resetPaging();
  };
  const clearFilters = () => {
    setContracts([]);
    setCity("");
    setPeriod("all");
    setPrice("");
    resetPaging();
  };

  return (
    <main>
      <section className="pub-list-hero">
        <div className="pub-container">
          <nav className="pub-breadcrumb pub-breadcrumb-light" aria-label="Fil d’Ariane">
            <Link href="/">Accueil</Link> <span aria-hidden="true">/</span>{" "}
            {place || topic ? (
              <>
                <Link href="/offres">{config.title}</Link> <span aria-hidden="true">/</span> <span>{place ? place.name : topic!.label}</span>
              </>
            ) : (
              <span>{config.title}</span>
            )}
          </nav>
          <h1>{place ? `${config.title} à ${place.name}` : topic ? topic.heading : config.title}</h1>
          <p>
            {place
              ? `Les postes ouverts à ${place.name} dans les entreprises, ONG et institutions, mis à jour chaque jour.`
              : topic
                ? topic.intro
                : config.intro}
          </p>
          <form className="pub-list-search" role="search" onSubmit={(event) => event.preventDefault()}>
            <label>
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                placeholder={trainings ? "Informatique, gestion, anglais, centre…" : "Poste, entreprise, mot-clé…"}
                aria-label={`Rechercher parmi les ${config.title.toLowerCase()}`}
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  resetPaging();
                }}
              />
            </label>
            {!place && (
            <label>
              <MapPin size={18} aria-hidden="true" />
              <select
                aria-label="Ville"
                value={city}
                onChange={(event) => {
                  setCity(event.target.value);
                  resetPaging();
                }}
              >
                <option value="">Toutes les villes</option>
                {cityCounts.map(([value]) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            )}
          </form>
          {place && (
            <Link className="pub-city-alert" href={`/alertes?ville=${encodeURIComponent(place.name)}`}>
              <Bell size={16} aria-hidden="true" /> Recevoir les nouvelles offres de {place.name} par e-mail
            </Link>
          )}
        </div>
      </section>

      <div className="pub-container pub-results-layout">
        <aside className={`pub-filters${filtersOpen ? " is-open" : ""}`} aria-label="Filtres">
          <div className="pub-filters-head">
            <h2>Filtres</h2>
            {activeFilters > 0 && (
              <button type="button" className="pub-link-btn" onClick={clearFilters}>
                Tout effacer
              </button>
            )}
          </div>

          {!topic && (!isGrid || (trainings && contractCounts.length > 1)) && contractCounts.length > 0 && (
            <fieldset>
              <legend>{trainings ? "Type" : "Type de contrat"}</legend>
              {contractCounts.map(([value, count]) => (
                <label key={value} className="pub-check">
                  <input type="checkbox" checked={contracts.includes(value)} onChange={() => toggleContract(value)} />
                  <span>{value}</span>
                  <em>{count}</em>
                </label>
              ))}
            </fieldset>
          )}

          {trainings && priceCounts.length > 0 && (
            <fieldset>
              <legend>Prix</legend>
              {PRICES.filter((entry) => priceCounts.some(([value]) => value === entry.value)).map((entry) => (
                <label key={entry.value} className="pub-check">
                  <input
                    type="checkbox"
                    checked={price === entry.value}
                    onChange={() => {
                      setPrice((current) => (current === entry.value ? "" : entry.value));
                      resetPaging();
                    }}
                  />
                  <span>{entry.label}</span>
                  <em>{priceCounts.find(([value]) => value === entry.value)?.[1]}</em>
                </label>
              ))}
            </fieldset>
          )}

          <fieldset>
            <legend>Date de publication</legend>
            {PERIODS.map((entry) => (
              <label key={entry.value} className="pub-check">
                <input
                  type="radio"
                  name="period"
                  checked={period === entry.value}
                  onChange={() => {
                    setPeriod(entry.value);
                    resetPaging();
                  }}
                />
                <span>{entry.label}</span>
              </label>
            ))}
          </fieldset>

          {!place && cityCounts.length > 0 && (
            <fieldset>
              <legend>Ville</legend>
              {cityCounts.slice(0, 8).map(([value, count]) => (
                <label key={value} className="pub-check">
                  <input
                    type="radio"
                    name="city"
                    checked={city === value}
                    onChange={() => {
                      setCity(value);
                      resetPaging();
                    }}
                  />
                  <span>{value}</span>
                  <em>{count}</em>
                </label>
              ))}
            </fieldset>
          )}

          <button type="button" className="pub-btn pub-btn-navy pub-btn-block pub-filters-close" onClick={() => setFiltersOpen(false)}>
            Voir les {filtered.length} résultat{filtered.length > 1 ? "s" : ""}
          </button>
        </aside>

        <section className="pub-results" aria-label={`Liste des ${config.title.toLowerCase()}`}>
          <div className="pub-results-bar">
            <p>
              {items === null ? (
                "Chargement…"
              ) : (
                <>
                  <strong>{openCount}</strong> {openCount > 1 ? config.plural : config.noun} en cours
                  {filtered.length > openCount && ` · ${filtered.length - openCount} expirée${filtered.length - openCount > 1 ? "s" : ""}`}
                </>
              )}
            </p>
            <div className="pub-results-actions">
              <button type="button" className="pub-btn pub-btn-outline pub-filters-toggle" onClick={() => setFiltersOpen(true)}>
                <SlidersHorizontal size={16} /> Filtres{activeFilters > 0 ? ` (${activeFilters})` : ""}
              </button>
              <label className="pub-sort">
                <span>Trier :</span>
                <select value={sort} onChange={(event) => setSort(event.target.value as "recent" | "deadline")}>
                  <option value="recent">Plus récentes</option>
                  <option value="deadline">Date limite proche</option>
                </select>
              </label>
            </div>
          </div>

          {activeFilters > 0 && (
            <div className="pub-active-filters">
              {contracts.map((value) => (
                <button key={value} type="button" onClick={() => toggleContract(value)}>
                  {value} <X size={13} />
                </button>
              ))}
              {city && (
                <button type="button" onClick={() => setCity("")}>
                  {city} <X size={13} />
                </button>
              )}
              {price && (
                <button type="button" onClick={() => setPrice("")}>
                  {PRICES.find((entry) => entry.value === price)!.label} <X size={13} />
                </button>
              )}
              {period !== "all" && (
                <button type="button" onClick={() => setPeriod("all")}>
                  {PERIODS.find((entry) => entry.value === period)!.label} <X size={13} />
                </button>
              )}
            </div>
          )}

          {items === null ? (
            <ul className={isGrid ? "pub-tiles" : "pub-jobs"} aria-hidden="true">
              {(isGrid ? [0, 1, 2, 3, 4, 5] : [0, 1, 2]).map((index) => (
                <li key={index} className={`pub-skeleton${isGrid ? " is-tile" : ""}`} />
              ))}
            </ul>
          ) : filtered.length === 0 ? (
            <div className="pub-empty">
              <p>{trainings && all.length === 0 ? "Aucune formation en cours pour le moment. Revenez bientôt !" : "Aucun résultat ne correspond à votre recherche."}</p>
              {(activeFilters > 0 || search) && (
                <button
                  type="button"
                  className="pub-btn pub-btn-outline"
                  onClick={() => {
                    clearFilters();
                    setSearch("");
                  }}
                >
                  Effacer la recherche et les filtres
                </button>
              )}
            </div>
          ) : (
            <>
              <ul className={isGrid ? "pub-tiles" : "pub-jobs"}>
                {filtered.slice(0, shown).map((item) =>
                  isGrid ? <AnnouncementTile key={String(item.id)} item={item} /> : <OfferRow key={String(item.id)} item={item} />
                )}
              </ul>
              {filtered.length > shown && (
                <div className="pub-more">
                  <button type="button" className="pub-btn pub-btn-outline" onClick={() => setShown((value) => value + PAGE_SIZE)}>
                    Afficher plus ({filtered.length - shown} restante{filtered.length - shown > 1 ? "s" : ""})
                  </button>
                </div>
              )}
            </>
          )}
          {category === "jobs" && !place && !topic && contractLinks.length > 0 && (
            <nav className="pub-city-others" aria-label="Offres par type de contrat">
              <h2>Offres par type de contrat</h2>
              <ul>
                {contractLinks.map((link) => (
                  <li key={link.slug}>
                    <Link href={contractHref(link.slug)}>
                      {link.label} <em>{link.count}</em>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          {topic && topic.others.length > 0 && (
            <nav className="pub-city-others" aria-label="Autres types de contrat">
              <h2>Autres types de contrat</h2>
              <ul>
                {topic.others.map((other) => (
                  <li key={other.slug}>
                    <Link href={contractHref(other.slug)}>
                      {other.label} <em>{other.count}</em>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          {place && place.others.length > 0 && (
            <nav className="pub-city-others" aria-label="Offres d’emploi dans d’autres villes">
              <h2>Offres d’emploi dans d’autres villes</h2>
              <ul>
                {place.others.map((other) => (
                  <li key={other.slug}>
                    <Link href={cityHref(other.slug)}>
                      {other.name} <em>{other.count}</em>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </section>
      </div>
      {filtersOpen && <div className="pub-filters-backdrop" onClick={() => setFiltersOpen(false)} />}
    </main>
  );
}
