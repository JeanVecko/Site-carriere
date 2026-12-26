import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "@/app/components/Link";
import { ArrowRight, GraduationCap } from "lucide-react";
import SiteHeader from "../components/SiteHeader";
import CategoryList from "../components/CategoryList";
import SiteFooter from "../components/SiteFooter";
import SurveySection from "../components/SurveySection";
import { detailHref, isExpired, isTraining } from "../lib/api";
import { toListItems } from "../lib/listing";
import { fetchAnnouncements, SHARE_IMAGES, SITE_URL } from "../lib/server";

const DESCRIPTION =
  "Formations et séminaires en RDC : informatique, gestion, langues, santé… Trouvez une formation à Kinshasa, Lubumbashi ou Goma et inscrivez-vous en ligne.";

export const metadata: Metadata = {
  title: "Formations en RDC — Carrières RDC",
  description: DESCRIPTION,
  alternates: { canonical: "/formations" },
  openGraph: { title: "Formations en RDC — Carrières RDC", description: DESCRIPTION, url: "/formations", images: SHARE_IMAGES },
};

// Même cache que la page Annonces : rafraîchie à chaque publication et chaque matin.
export const revalidate = 43200;

export default async function Page() {
  const items = (await fetchAnnouncements("Annonce")).filter(isTraining);
  const open = items.filter((item) => !isExpired(item));
  // Liste des formations ouvertes pour les moteurs de recherche.
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Formations en RDC",
    itemListElement: open.slice(0, 30).map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      url: `${SITE_URL}${detailHref(item)}`,
      name: item.title,
    })),
  };
  return (
    <>
      <SiteHeader />
      {open.length > 0 && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\u003c") }} />
      )}
      <Suspense fallback={null}>
        <CategoryList category="trainings" initialItems={toListItems(items)} insert={<SurveySection variant="embed" />} />
      </Suspense>
      <section className="pub-container pub-train-cta" aria-labelledby="train-cta-title">
        <span className="pub-train-cta-icon" aria-hidden="true">
          <GraduationCap size={28} />
        </span>
        <div>
          <h2 id="train-cta-title">Vous organisez des formations ?</h2>
          <p>
            Centres de formation, écoles, formateurs : publiez vos sessions sur Carrières RDC. Elles sont relayées sur Facebook,
            WhatsApp et TikTok, et vous recevez le bilan des vues et des inscriptions.
          </p>
        </div>
        <Link className="pub-btn pub-btn-gold" href="/recruteurs">
          Publier une formation <ArrowRight size={16} />
        </Link>
      </section>
      <SiteFooter />
    </>
  );
}
