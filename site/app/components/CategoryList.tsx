"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "@/app/components/Link";
import { BadgeCheck, Bell, Briefcase, ChevronDown, ChevronLeft, ChevronRight, MapPin, Search, SlidersHorizontal, X } from "lucide-react";
import { Announcement, apiRequest, decodeEntities, isExpired, isTraining } from "../lib/api";
import OfferRow from "./OfferRow";
import AnnouncementTile from "./AnnouncementTile";
import { cityHref, cityLabel } from "../lib/cities";
import { contractHref, contractsWithJobs } from "../lib/contracts";
import { LIST_PAGE_SIZE, LIST_PATHS, listPageHref, pageCount, pageNumbers, TEXT_CATEGORIES } from "../lib/listing";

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

const PAGE_SIZE = LIST_PAGE_SIZE;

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

// Ville de l'offre, écrite de la même façon pour toutes (« KINSHASA », « Kinshasa, CD » → « Kinshasa »).
const cityOf = (item: Announcement): string => cityLabel(item.location);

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
  insert,
  page = 1,
}: {
  category: string;
  initialItems?: Announcement[];
  place?: CityPlace;
  topic?: ContractTopic;
  insert?: React.ReactNode; // encart affiché entre le bandeau et la liste (ex. sondage de la page Formations)
  page?: number; // numéro de la page (/offres/page/2)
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
  // Texte complet des offres, demandé une seule fois et seulement si le visiteur fait une recherche.
  const [texts, setTexts] = useState<Record<string, string>>({});
  const textsAsked = useRef(false);
  const loadTexts = () => {
    if (textsAsked.current) return;
    textsAsked.current = true;
    const key = Object.keys(TEXT_CATEGORIES).find((entry) => TEXT_CATEGORIES[entry] === config.value);
    fetch(`/textes/${key}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then(setTexts)
      // Sans ces textes, la recherche porte sur le titre, l’entreprise et la ville ; nouvel essai à la prochaine saisie.
      .catch(() => {
        textsAsked.current = false;
      });
  };
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect -- filtres de l'adresse, appliqués une fois au chargement */
    if (params.get("q")) {
      setSearch(params.get("q")!);
      loadTexts();
    }
    if (params.get("contrat")) setContracts([params.get("contrat")!]);
    if (params.get("ville")) setCity(params.get("ville")!);
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lu une seule fois, au chargement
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
    .filter((item) => decodeEntities(`${item.title} ${item.company} ${item.location} ${item.description}`).toLowerCase().concat(" ", texts[String(item.id)] || "").includes(needle))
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
  // Bandeau : nombre total d'offres ouvertes, titre en deux parties (la fin en couleur) et phrase d'introduction.
  const openAll = all.filter((item) => !isExpired(item)).length;
  // « appel d'offres » est masculin, les autres catégories sont féminines.
  const masculine = category === "tenders";
  const openLabel = `ouvert${masculine ? "" : "e"}${openAll > 1 ? "s" : ""}`;
  const updatedLabel = masculine ? "mis à jour" : "mises à jour";
  const heading = place
    ? { lead: `${config.title} à`, accent: place.name }
    : topic
      ? { lead: topic.heading.replace(/ en RDC$/, ""), accent: "en RDC" }
      : { lead: config.title, accent: "en RDC" };
  const intro = place
    ? `Les postes ouverts à ${place.name} dans les entreprises, ONG et institutions, mis à jour chaque jour.`
    : topic
      ? topic.intro
      : config.intro;
  const activeFilters = contracts.length + (city ? 1 : 0) + (period !== "all" ? 1 : 0) + (price ? 1 : 0);

  // Liste complète, sans filtre : de vraies pages numérotées. Avec un filtre ou une recherche : bouton « Afficher plus ».
  const basePath = place || topic ? undefined : LIST_PATHS[category];
  const numbered = Boolean(basePath) && !needle && activeFilters === 0 && sort === "recent";
  const pages = pageCount(filtered.length);
  const visible = numbered ? filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : filtered.slice(0, shown);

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
      <section className="lh">
        <div className="pub-container lh-grid">
          <div className="lh-main">
            <nav className="lh-crumbs" aria-label="Fil d’Ariane">
              <Link href="/">Accueil</Link>
              <ChevronRight size={14} aria-hidden="true" />
              {place || topic ? (
                <>
                  <Link href="/offres">{config.title}</Link>
                  <ChevronRight size={14} aria-hidden="true" />
                  <span aria-current="page">{place ? place.name : topic!.label}</span>
                </>
              ) : page > 1 && basePath ? (
                <>
                  <Link href={basePath}>{config.title}</Link>
                  <ChevronRight size={14} aria-hidden="true" />
                  <span aria-current="page">Page {page}</span>
                </>
              ) : (
                <span aria-current="page">{config.title}</span>
              )}
            </nav>
            <p className="lh-kicker">
              <span className="lh-pulse" aria-hidden="true" />
              {openAll} {openAll > 1 ? config.plural : config.noun} {openLabel} · {updatedLabel} chaque jour
            </p>
            <h1>
              {heading.lead} <em>{heading.accent}</em>
            </h1>
            <p className="lh-intro">{intro}</p>
            <form
              className="lh-search"
              role="search"
              onSubmit={(event) => {
                event.preventDefault();
                document.getElementById("resultats")?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              <label className="lh-field">
                <Search size={19} aria-hidden="true" />
                <input
                  type="search"
                  placeholder={trainings ? "Informatique, gestion, anglais, centre…" : "Poste, entreprise, mot-clé…"}
                  aria-label={`Rechercher parmi les ${config.title.toLowerCase()}`}
                  value={search}
                  onFocus={loadTexts}
                  onChange={(event) => {
                    loadTexts();
                    setSearch(event.target.value);
                    resetPaging();
                  }}
                />
              </label>
              {!place && (
                <label className="lh-field">
                  <MapPin size={19} aria-hidden="true" />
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
                  <ChevronDown className="lh-caret" size={18} aria-hidden="true" />
                </label>
              )}
              <button type="submit" className="lh-submit">
                <Search size={18} aria-hidden="true" />
                <span>Rechercher</span>
              </button>
            </form>
            {category === "jobs" && !place && (topic ? topic.others : contractLinks).length > 0 && (
              <div className="lh-chips">
                <span>{topic ? "Autres contrats :" : "Par contrat :"}</span>
                {(topic ? topic.others : contractLinks).map((link) => (
                  <Link key={link.slug} href={contractHref(link.slug)}>
                    {link.label}
                  </Link>
                ))}
              </div>
            )}
            {place && (
              <Link className="lh-alert" href={`/alertes?ville=${encodeURIComponent(place.name)}`}>
                <Bell size={16} aria-hidden="true" /> Recevoir les nouvelles offres de {place.name} par e-mail
              </Link>
            )}
          </div>
          <ul className="lh-panel" aria-label="En bref">
            <li>
              <span className="lh-panel-icon"><Briefcase size={20} aria-hidden="true" /></span>
              <strong>{openAll}</strong>
              <small>{openAll > 1 ? config.plural : config.noun} {openLabel}</small>
            </li>
            <li>
              <span className="lh-panel-icon"><MapPin size={20} aria-hidden="true" /></span>
              <strong>{place ? place.name : cityCounts.length}</strong>
              <small>{place ? "ville sélectionnée" : cityCounts.length > 1 ? "villes en RDC" : "ville en RDC"}</small>
            </li>
            <li>
              <span className="lh-panel-icon is-gold"><BadgeCheck size={20} aria-hidden="true" /></span>
              <strong>Gratuit</strong>
              <small>accès libre, sans inscription</small>
            </li>
          </ul>
        </div>
      </section>

      {insert}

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

        <section className="pub-results" id="resultats" aria-label={`Liste des ${config.title.toLowerCase()}`}>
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
                {visible.map((item) =>
                  isGrid ? <AnnouncementTile key={String(item.id)} item={item} /> : <OfferRow key={String(item.id)} item={item} />
                )}
              </ul>
              {numbered && pages > 1 && (
                <nav className="pub-pages" aria-label={`Pages des ${config.plural}`}>
                  {page > 1 && (
                    <Link className="pub-pages-step" href={listPageHref(basePath!, page - 1)} rel="prev" aria-label="Page précédente">
                      <ChevronLeft size={17} aria-hidden="true" /> <span>Précédent</span>
                    </Link>
                  )}
                  {pageNumbers(page, pages).map((number, index) =>
                    number === 0 ? (
                      <span key={`gap-${index}`} className="pub-pages-gap" aria-hidden="true">…</span>
                    ) : (
                      <Link
                        key={number}
                        href={listPageHref(basePath!, number)}
                        aria-label={`Page ${number}`}
                        aria-current={number === page ? "page" : undefined}
                      >
                        {number}
                      </Link>
                    )
                  )}
                  {page < pages && (
                    <Link className="pub-pages-step" href={listPageHref(basePath!, page + 1)} rel="next" aria-label="Page suivante">
                      <span>Suivant</span> <ChevronRight size={17} aria-hidden="true" />
                    </Link>
                  )}
                </nav>
              )}
              {!numbered && filtered.length > shown && (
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
