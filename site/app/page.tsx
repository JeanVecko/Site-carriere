// Page d'accueil : bandeau (titre, recherche complète, recherches rapides, offres fraîchement publiées),
// dernières offres avec les emplois par ville, recruteurs, conseils carrière et alerte e-mail.
import type { Metadata } from "next";
import Link from "@/app/components/Link";
import { ArrowRight, Building2, MapPin, Megaphone, Search, Send, UserRound } from "lucide-react";
import SiteHeader from "./components/SiteHeader";
import SiteFooter from "./components/SiteFooter";
import SplashScreen from "./components/SplashScreen";
import OfferRow from "./components/OfferRow";
import ArticleCard from "./components/ArticleCard";
import { CONTRACT_TYPES, companyAvatar, decodeEntities, detailHref, isExpired } from "./lib/api";
import { displayTitle } from "./lib/titles";
import { fetchAnnouncements, fetchArticles, SITE_URL } from "./lib/server";
import { cityHref, cityLabel, citiesWithJobs } from "./lib/cities";
import { contractHref, contractsWithJobs } from "./lib/contracts";
import "./accueil.css";

export const revalidate = 43200;

// Titre et description vus dans Google : les mots que les gens tapent (« offre d'emploi RDC », « recrutement
// Kinshasa »…), pas seulement le nom du site.
const HOME_TITLE = "Offres d’emploi en RDC — Kinshasa, Lubumbashi, Goma | Carrières RDC";
const HOME_DESCRIPTION =
  "Offres d’emploi et recrutements en RDC publiés chaque jour : CDI, CDD, stages et consultances à Kinshasa, Lubumbashi, Goma et partout au Congo. Postulez gratuitement.";
export const metadata: Metadata = {
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  alternates: { canonical: SITE_URL },
  openGraph: { title: HOME_TITLE, description: HOME_DESCRIPTION, url: SITE_URL, siteName: "Carrières RDC", locale: "fr_CD", type: "website" },
};

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

export default async function Home() {
  const [all, articles] = await Promise.all([fetchAnnouncements(), fetchArticles(3)]);
  const open = all.filter((item) => !isExpired(item));
  const jobs = open.filter((item) => item.category === "Offre d’emploi");
  const fresh = jobs.slice(0, 3);
  const latest = jobs.slice(0, 6);
  const byCity = citiesWithJobs(jobs).slice(0, 8);
  const contracts = contractsWithJobs(jobs).slice(0, 4);
  const cityCounts = new Map<string, number>();
  for (const item of jobs) {
    const city = cityLabel(item.location);
    if (city) cityCounts.set(city, (cityCounts.get(city) || 0) + 1);
  }
  const cities = [...cityCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([city]) => city);

  return (
    <>
      <SplashScreen />
      <SiteHeader />
      <main className="h2x">
        {/* ----- Bandeau : titre, recherche complète, raccourcis, dernières offres ----- */}
        <section className="h2x-hero">
          <div className="pub-container h2x-hero-grid">
            <div className="h2x-hero-main">
              <h1>
                Votre prochain emploi en RDC <em>commence ici</em>
              </h1>
              <p className="h2x-lead">
                Les offres d’emploi, formations et appels d’offres des entreprises, ONG et institutions de toute la
                République démocratique du Congo, réunis au même endroit et mis à jour chaque jour.
              </p>

            </div>

            {/* Les 3 dernières offres, en cartes empilées */}
            {fresh.length > 0 && (
              <aside className="h2x-fresh" aria-labelledby="fresh-title">
                <p className="h2x-fresh-head" id="fresh-title">
                  Fraîchement publiées
                </p>
                <ul>
                  {fresh.map((item) => {
                    const avatar = companyAvatar(item.company);
                    return (
                      <li key={String(item.id)}>
                        <Link href={detailHref(item)}>
                          <span className={`pub-avatar tone-${avatar.tone}`} aria-hidden="true">{avatar.initial}</span>
                          <span className="h2x-fresh-text">
                            <strong>{displayTitle(decodeEntities(item.title))}</strong>
                            <small>
                              {decodeEntities(item.company)} · {cityLabel(item.location) || "RDC"}
                            </small>
                          </span>
                          {item.contract_type && item.contract_type !== "Autre" && <em>{item.contract_type}</em>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                <Link className="h2x-fresh-all" href="/offres">
                  Voir les {plural(jobs.length, "offre", "offres")} <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </aside>
            )}

            <div className="h2x-find">
                <form className="h2x-search" action="/offres" role="search">
                  <label className="h2x-field is-wide">
                    <Search size={19} aria-hidden="true" />
                    <span>
                      <small>Je cherche</small>
                      <input name="q" type="search" placeholder="Poste, entreprise, mot-clé…" aria-label="Poste, entreprise ou mot-clé" />
                    </span>
                  </label>
                  <label className="h2x-field">
                    <MapPin size={19} aria-hidden="true" />
                    <span>
                      <small>Où ?</small>
                      <select name="ville" defaultValue="" aria-label="Ville">
                        <option value="">Toutes les villes</option>
                        {cities.map((city) => (
                          <option key={city} value={city}>{city}</option>
                        ))}
                      </select>
                    </span>
                  </label>
                  <label className="h2x-field">
                    <UserRound size={19} aria-hidden="true" />
                    <span>
                      <small>Contrat</small>
                      <select name="contrat" defaultValue="" aria-label="Type de contrat">
                        <option value="">Tous les contrats</option>
                        {CONTRACT_TYPES.filter((type) => type !== "Autre").map((type) => (
                          <option key={type} value={type}>{type}</option>
                        ))}
                      </select>
                    </span>
                  </label>
                  <button className="h2x-submit" type="submit">
                    <Search size={18} aria-hidden="true" /> <span>Rechercher</span>
                  </button>
                </form>
  
                <div className="h2x-chips">
                  <span>Recherches rapides :</span>
                  {byCity.slice(0, 3).map((city) => (
                    <Link key={city.slug} href={cityHref(city.slug)}>
                      <MapPin size={13} aria-hidden="true" /> {city.name}
                    </Link>
                  ))}
                  {contracts.map((page) => (
                    <Link key={page.slug} href={contractHref(page.slug)}>
                      {page.label}
                    </Link>
                  ))}
                </div>
              </div>
          </div>
        </section>

        {/* ----- Dernières offres + colonne villes / alerte ----- */}
        <section className="pub-container h2x-latest" aria-labelledby="latest-title">
          <div className="h2x-latest-main">
            <header className="h2x-title">
              <div>
                <h2 id="latest-title">Dernières offres d’emploi</h2>
                <p>Les plus récentes, encore ouvertes aux candidatures.</p>
              </div>
              <Link className="h2x-link" href="/offres">
                Tout voir <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </header>
            {latest.length > 0 ? (
              <ul className="pub-jobs">
                {latest.map((item) => (
                  <OfferRow key={String(item.id)} item={item} />
                ))}
              </ul>
            ) : (
              <p className="pub-empty">Aucune offre d’emploi en cours pour le moment. Revenez bientôt !</p>
            )}
          </div>

          <aside className="h2x-side">
            {byCity.length > 0 && (
              <nav className="h2x-card" aria-labelledby="cities-title">
                <h2 id="cities-title">
                  <MapPin size={18} aria-hidden="true" /> Emplois par ville
                </h2>
                <ul className="h2x-cities">
                  {byCity.map((city) => (
                    <li key={city.slug}>
                      <Link href={cityHref(city.slug)}>
                        <span>{city.name}</span>
                        <em>{city.count}</em>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link className="h2x-link" href="/emplois">
                  Toutes les villes <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </nav>
            )}
          </aside>
        </section>

        {/* ----- Recruteurs ----- */}
        <section className="pub-container" aria-labelledby="recruit-title">
          <div className="h2x-recruit">
            <span className="h2x-recruit-icon" aria-hidden="true"><Building2 size={26} /></span>
            <div>
              <h2 id="recruit-title">Vous recrutez ?</h2>
              <p>Publiez votre offre d’emploi, votre formation ou votre appel d’offres et touchez des candidats partout en RDC.</p>
            </div>
            <Link className="h2x-btn is-gold" href="/recruteurs">
              Publier une offre <Megaphone size={16} aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* ----- Conseils carrière ----- */}
        {articles.length > 0 && (
          <section className="pub-container h2x-articles" aria-labelledby="articles-title">
            <header className="h2x-title">
              <div>
                <h2 id="articles-title">Conseils carrière</h2>
                <p>CV, entretien, candidature : nos guides pour réussir votre recherche.</p>
              </div>
              <Link className="h2x-link" href="/conseils">
                Tous les conseils <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </header>
            <div className="pub-article-grid">
              {articles.map((article) => (
                <ArticleCard key={article.slug} article={article} />
              ))}
            </div>
          </section>
        )}

        {/* ----- Alerte e-mail ----- */}
        <section className="pub-container h2x-news" aria-labelledby="news-title">
          <div>
            <h2 id="news-title">Les nouvelles offres, chaque matin</h2>
            <p>Un e-mail par jour au plus, avec les offres qui correspondent à votre ville.</p>
          </div>
          <form action="/alertes" className="h2x-news-form">
            <input name="email" type="email" required placeholder="Votre adresse e-mail" aria-label="Votre adresse e-mail" />
            <button className="h2x-btn is-gold" type="submit">
              Je m’inscris <Send size={15} aria-hidden="true" />
            </button>
          </form>
        </section>
      </main>
      <SiteFooter withContact />
    </>
  );
}
