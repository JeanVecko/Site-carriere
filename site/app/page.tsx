import Link from "@/app/components/Link";
import {
  ArrowRight, BellRing, Mail, MapPin, Megaphone, Search, Send, UserRound,
} from "lucide-react";
import SiteHeader from "./components/SiteHeader";
import SiteFooter from "./components/SiteFooter";
import HomeOfferCard from "./components/HomeOfferCard";
import HomeFeaturedCard from "./components/HomeFeaturedCard";
import "./home-latest.css";
import SplashScreen from "./components/SplashScreen";
import HolidayGreeting from "./components/HolidayGreeting";
import { CONTRACT_TYPES, isExpired, isTraining } from "./lib/api";
import AnnouncementTile from "./components/AnnouncementTile";
import ArticleCard from "./components/ArticleCard";
import type { Metadata } from "next";
import { fetchAnnouncements, fetchArticles, fetchCompanies, SITE_URL } from "./lib/server";
import { cityLabel } from "./lib/cities";

export const revalidate = 43200;

// Titre et description vus dans Google : les mots que les gens tapent (« offre d'emploi RDC », « recrutement
// Kinshasa »…), pas seulement le nom du site.
const HOME_TITLE = "Offres d’emploi en RDC — Kinshasa, Lubumbashi, Goma | Carrières RDC";
const HOME_DESCRIPTION =
  "Offres d’emploi et recrutements en RDC publiés chaque jour : CDI, CDD, stages et consultances à Kinshasa, Lubumbashi, Goma et partout au Congo.";
export const metadata: Metadata = {
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  alternates: { canonical: SITE_URL },
  // Preuve de propriété pour Bing Webmaster Tools : à conserver, sinon Bing retire la vérification.
  verification: { other: { "msvalidate.01": "DB9CF72AF54E8BA5CACE1AC66BF39A63" } },
  openGraph: { title: HOME_TITLE, description: HOME_DESCRIPTION, url: SITE_URL, siteName: "Carrières RDC", locale: "fr_CD", type: "website" },
};


export default async function Home() {
  const [all, articles] = await Promise.all([fetchAnnouncements(), fetchArticles(3)]);
  const open = all.filter((item) => !isExpired(item));
  // Publications « à la une », toutes catégories : affichées en premier, sans être répétées plus bas.
  const featured = open.filter((item) => item.featured).slice(0, 3);
  const companies = featured.some((item) => item.company_slug) ? await fetchCompanies() : [];
  const jobs = open.filter((item) => item.category === "Offre d’emploi");
  // Les 5 dernières offres d’emploi encore ouvertes (l’API trie de la plus récente à la plus ancienne).
  const latest = jobs.filter((item) => !featured.includes(item)).slice(0, 6);
  // Les 3 derniers appels d’offres encore ouverts.
  const tenders = open.filter((item) => item.category === "Appel d’offre" && !featured.includes(item)).slice(0, 3);
  // Formations ouvertes : la date limite d'inscription la plus proche d'abord.
  const trainings = open
    .filter((item) => isTraining(item) && !featured.includes(item))
    .sort((a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999"))
    .slice(0, 3);
  const cityCounts = new Map<string, number>();
  for (const item of jobs) {
    const city = cityLabel(item.location);
    if (city) cityCounts.set(city, (cityCounts.get(city) || 0) + 1);
  }
  const cities = [...cityCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([city]) => city);

  // Données structurées pour Google : l’organisation (nom et logo) et le site (nom affiché dans les résultats).
  const structuredData = [
    { "@context": "https://schema.org", "@type": "Organization", name: "Carrières RDC", url: SITE_URL, logo: `${SITE_URL}/og-logo.png`, email: "carrieresrdc@gmail.com" },
    { "@context": "https://schema.org", "@type": "WebSite", name: "Carrières RDC", url: SITE_URL, inLanguage: "fr" },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      <SplashScreen />
      <HolidayGreeting />
      <SiteHeader />
      <main className="home">
        {/* ----- Bandeau ----- */}
        <section className="pub-hero home-hero">
          <div className="pub-container home-hero-grid">
            <div className="home-hero-text">
              <h1>
                Votre prochain emploi en RDC <em>commence ici</em>
              </h1>
              <p className="pub-lead">
                Offres d’emploi, annonces et appels d’offres vérifiés, publiés chaque jour par les employeurs et organisations de
                toute la République démocratique du Congo.
              </p>
              <div className="home-hero-actions">
                <Link className="pub-btn pub-btn-navy" href="/offres">
                  Voir les offres <ArrowRight size={16} />
                </Link>
                <Link className="pub-btn pub-btn-outline" href="/recruteurs">
                  Publier une offre <Megaphone size={16} />
                </Link>
              </div>
            </div>

            {/* Une seule carte, sobre : les dernières offres sont listées juste en dessous. */}
            <div className="home-hero-visual">
              <div className="home-hero-card">
                <span className="home-hero-card-icon" aria-hidden="true"><BellRing size={22} /></span>
                <strong>Ne ratez aucune offre</strong>
                <p>{open.length} publications ouvertes aujourd’hui. Recevez les nouvelles chaque matin par e-mail.</p>
                <Link className="pub-btn pub-btn-navy pub-btn-sm" href="/alertes">
                  Créer une alerte <BellRing size={14} />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* ----- Barre de recherche à cheval sur le bandeau ----- */}
        <div className="pub-container">
          <form className="home-search" action="/offres" role="search">
            <label>
              <Search size={18} aria-hidden="true" />
              <span>
                <small>Je cherche</small>
                <input name="q" type="search" placeholder="Poste, entreprise…" aria-label="Poste ou entreprise" />
              </span>
            </label>
            <label>
              <MapPin size={18} aria-hidden="true" />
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
            <label>
              <UserRound size={18} aria-hidden="true" />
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
            <button className="pub-btn pub-btn-dark" type="submit">Rechercher</button>
          </form>
        </div>

        {/* ----- Publications à la une ----- */}
        {featured.length > 0 && (
          <section className="pub-container hl hl-featured" aria-label="À la une">
            <ul>
              {featured.map((item) => (
                <HomeFeaturedCard key={String(item.id)} item={item} company={companies.find((company) => company.slug === item.company_slug)} />
              ))}
            </ul>
          </section>
        )}

        {/* ----- Dernières offres ----- */}
        <section className="pub-container hl" aria-labelledby="latest-title">
          <header className="hl-head">
            <div>
              <p className="hl-kicker">Mis à jour chaque jour</p>
              <h2 id="latest-title">Dernières offres d’emploi</h2>
              <span className="hl-brandline" aria-hidden="true"><i /><i /><i /><i /></span>
              <p className="hl-sub">Les offres les plus récentes, encore ouvertes aux candidatures.</p>
            </div>
            <Link className="hl-all" href="/offres">
              Toutes les offres d’emploi en RDC <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </header>
          {latest.length > 0 ? (
            <ul className="hl-grid">
              {latest.map((item) => (
                <HomeOfferCard key={String(item.id)} item={item} />
              ))}
            </ul>
          ) : (
            <p className="pub-empty">Aucune offre d’emploi en cours pour le moment. Revenez bientôt !</p>
          )}
        </section>

        {/* ----- Derniers appels d'offres, présentés comme les offres d'emploi ----- */}
        {tenders.length > 0 && (
          <section className="pub-container hl" aria-labelledby="tenders-title">
            <header className="hl-head">
              <div>
                <h2 id="tenders-title">Derniers appels d’offres</h2>
                <span className="hl-brandline" aria-hidden="true"><i /><i /><i /><i /></span>
                <p className="hl-sub">Les marchés et consultations les plus récents, encore ouverts.</p>
              </div>
              <Link className="hl-all" href="/appels-offres">
                Voir tous les appels d’offres <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </header>
            <ul className="hl-grid">
              {tenders.map((item) => (
                <HomeOfferCard key={String(item.id)} item={item} />
              ))}
            </ul>
          </section>
        )}

        {/* ----- Formations à venir ----- */}
        {trainings.length > 0 && (
          <section className="pub-container home-trainings" aria-labelledby="trainings-title">
            <header className="home-title">
              <h2 id="trainings-title">Formations à venir</h2>
              <p>Renforcez vos compétences : formations et séminaires ouverts aux inscriptions.</p>
            </header>
            <ul className="pub-tiles">
              {trainings.map((item) => (
                <AnnouncementTile key={String(item.id)} item={item} />
              ))}
            </ul>
            <div className="pub-more">
              <Link className="pub-btn pub-btn-outline" href="/formations">
                Toutes les formations <ArrowRight size={16} />
              </Link>
            </div>
          </section>
        )}

        {/* ----- Derniers conseils carrière ----- */}
        {articles.length > 0 && (
          <section className="pub-container home-articles" aria-labelledby="articles-title">
            <header className="home-title">
              <h2 id="articles-title">Conseils carrière</h2>
              <p>CV, entretien, appels d’offres : nos guides pour réussir votre recherche d’emploi.</p>
            </header>
            <div className="pub-article-grid">
              {articles.map((article) => (
                <ArticleCard key={article.slug} article={article} />
              ))}
            </div>
            <div className="pub-more">
              <Link className="pub-btn pub-btn-outline" href="/conseils">
                Tous les conseils <ArrowRight size={16} />
              </Link>
            </div>
          </section>
        )}

        {/* ----- Inscription rapide aux alertes, à cheval sur le pied de page ----- */}
        <section className="pub-container home-newsletter pub-follow" aria-labelledby="newsletter-title">
          <span className="home-newsletter-icon" aria-hidden="true"><Mail size={30} /></span>
          <div>
            <h2 id="newsletter-title">Restez informé des nouvelles offres</h2>
            <p>Inscrivez-vous à l’alerte gratuite : un e-mail par jour au plus, désabonnement en un clic.</p>
          </div>
          <form action="/alertes" className="home-newsletter-form">
            <input name="email" type="email" required placeholder="Votre adresse e-mail" aria-label="Votre adresse e-mail" />
            <button className="pub-btn pub-btn-dark" type="submit">
              Je m’inscris <Send size={14} />
            </button>
          </form>
        </section>
      </main>
      <SiteFooter withContact />
    </>
  );
}
