import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import SiteHeader from "../../components/SiteHeader";
import CategoryList from "../../components/CategoryList";
import SiteFooter from "../../components/SiteFooter";
import { isExpired } from "../../lib/api";
import { contractBySlug, contractHref, contractsWithJobs, jobsOfContract } from "../../lib/contracts";
import { toListItems } from "../../lib/listing";
import { fetchAnnouncements, SHARE_IMAGES, SITE_URL } from "../../lib/server";

// Comme les autres listes : rafraîchie à chaque publication et chaque matin (voir lib/server.ts).
export const revalidate = 43200;

type Props = { params: Promise<{ contrat: string }> };

// Pages préparées pour chaque type de contrat qui a des offres ouvertes ; les autres le sont à leur première visite.
export async function generateStaticParams() {
  return contractsWithJobs(await fetchAnnouncements("Offre d’emploi")).map((page) => ({ contrat: page.slug }));
}

async function loadContract(slug: string) {
  const page = contractBySlug(slug);
  if (!page) return null;
  const all = await fetchAnnouncements("Offre d’emploi");
  const jobs = jobsOfContract(all, page.type);
  const open = jobs.filter((item) => !isExpired(item)).length;
  if (open === 0) return null; // pas de page vide (Google les pénalise)
  const others = contractsWithJobs(all)
    .filter((entry) => entry.slug !== page.slug)
    .map(({ label, slug: otherSlug, count }) => ({ label, slug: otherSlug, count }));
  return { page, jobs, open, others };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await loadContract((await params).contrat);
  if (!data) return { title: "Page introuvable — Carrières RDC" };
  const { page, open } = data;
  const title = `${page.heading} — ${open} offre${open > 1 ? "s" : ""} ouverte${open > 1 ? "s" : ""} | Carrières RDC`;
  const description = `${open} offre${open > 1 ? "s" : ""} ${page.type === "Stage" ? "de stage" : `en ${page.label}`} en cours en RDC, à Kinshasa, Lubumbashi, Goma et dans les autres villes. Postulez directement, sans frais.`;
  const url = `${SITE_URL}${contractHref(page.slug)}`;
  return { title, description, alternates: { canonical: url }, openGraph: { title, description, url, type: "website", images: SHARE_IMAGES } };
}

export default async function Page({ params }: Props) {
  const data = await loadContract((await params).contrat);
  if (!data) notFound();
  const { page, jobs, others } = data;
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Accueil", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: "Offres d’emploi", item: `${SITE_URL}/offres` },
      { "@type": "ListItem", position: 3, name: page.label, item: `${SITE_URL}${contractHref(page.slug)}` },
    ],
  };
  return (
    <>
      <SiteHeader active="/offres" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }} />
      <Suspense fallback={null}>
        <CategoryList
          category="jobs"
          initialItems={toListItems(jobs)}
          topic={{ label: page.label, heading: page.heading, intro: page.intro, others }}
        />
      </Suspense>
      <SiteFooter />
    </>
  );
}
