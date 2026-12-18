import type { Metadata } from "next";
import { Suspense } from "react";
import SiteHeader from "../components/SiteHeader";
import CategoryList from "../components/CategoryList";
import SiteFooter from "../components/SiteFooter";
import { fetchAnnouncements, SITE_URL } from "../lib/server";

export const metadata: Metadata = {
  title: "Appels d’offres en RDC — Marchés publics et ONG | Carrières RDC",
  description: "Appels d’offres, avis de marché et manifestations d’intérêt en République démocratique du Congo : travaux, fournitures, services et consultances des ONG, agences et projets.",
  alternates: { canonical: `${SITE_URL}/appels-offres` },
};

// Liste préparée côté serveur et mise en cache (affichage immédiat), rafraîchie à chaque publication et chaque matin.
export const revalidate = 43200;

export default async function Page() {
  const items = await fetchAnnouncements("Appel d’offre");
  return (
    <>
      <SiteHeader />
      <Suspense fallback={null}>
        <CategoryList category="tenders" initialItems={items} />
      </Suspense>
      <SiteFooter />
    </>
  );
}
