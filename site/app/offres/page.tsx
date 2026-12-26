import type { Metadata } from "next";
import { Suspense } from "react";
import SiteHeader from "../components/SiteHeader";
import CategoryList from "../components/CategoryList";
import SiteFooter from "../components/SiteFooter";
import { toListItems } from "../lib/listing";
import { fetchAnnouncements } from "../lib/server";

export const metadata: Metadata = {
  title: "Offres d’emploi en RDC — recrutements du jour | Carrières RDC",
  description:
    "Toutes les offres d’emploi ouvertes en RDC, mises à jour chaque jour : CDI, CDD, stages et consultances à Kinshasa, Lubumbashi, Goma et ailleurs.",
  alternates: { canonical: "/offres" },
};

// Liste préparée côté serveur et mise en cache (affichage immédiat), rafraîchie à chaque publication et chaque matin.
export const revalidate = 43200;

export default async function Page() {
  const items = await fetchAnnouncements("Offre d’emploi");
  return (
    <>
      <SiteHeader />
      <Suspense fallback={null}>
        <CategoryList category="jobs" initialItems={toListItems(items)} />
      </Suspense>
      <SiteFooter />
    </>
  );
}
