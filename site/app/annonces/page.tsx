import type { Metadata } from "next";
import { Suspense } from "react";
import SiteHeader from "../components/SiteHeader";
import CategoryList from "../components/CategoryList";
import SiteFooter from "../components/SiteFooter";
import { toListItems } from "../lib/listing";
import { fetchAnnouncements, SITE_URL } from "../lib/server";

export const metadata: Metadata = {
  title: "Annonces en RDC — Concours, bourses et opportunités | Carrières RDC",
  description: "Annonces et opportunités en République démocratique du Congo : concours, bourses, appels à candidatures et communiqués des organisations.",
  alternates: { canonical: `${SITE_URL}/annonces` },
};

// Liste préparée côté serveur et mise en cache (affichage immédiat), rafraîchie à chaque publication et chaque matin.
export const revalidate = 43200;

export default async function Page() {
  const items = await fetchAnnouncements("Annonce");
  return (
    <>
      <SiteHeader />
      <Suspense fallback={null}>
        <CategoryList category="notices" initialItems={toListItems(items)} />
      </Suspense>
      <SiteFooter />
    </>
  );
}
