import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import SiteHeader from "./SiteHeader";
import CategoryList from "./CategoryList";
import SiteFooter from "./SiteFooter";
import { LIST_PATHS, listPageHref, pageCount, toListItems } from "../lib/listing";
import { fetchAnnouncements, SITE_URL } from "../lib/server";

// Pages 2, 3, 4… des offres d'emploi et des appels d'offres (la page 1 est /offres ou /appels-offres).
const LISTS = {
  jobs: {
    category: "Offre d’emploi",
    title: "Offres d’emploi en RDC",
    description: "Offres d’emploi ouvertes en RDC, des plus récentes aux plus anciennes : CDI, CDD, stages et consultances à Kinshasa, Lubumbashi, Goma et ailleurs.",
  },
  tenders: {
    category: "Appel d’offre",
    title: "Appels d’offres en RDC",
    description: "Appels d’offres et avis de marché en RDC, des plus récents aux plus anciens : travaux, fournitures, services et consultances.",
  },
} as const;

export type ListKey = keyof typeof LISTS;
export type ListPageProps = { params: Promise<{ numero: string }> };

const readPage = (value: string) => (/^[1-9]\d{0,3}$/.test(value) ? Number(value) : 0);

export async function listStaticParams(list: ListKey) {
  const pages = pageCount((await fetchAnnouncements(LISTS[list].category)).length);
  return Array.from({ length: pages - 1 }, (_, index) => ({ numero: String(index + 2) }));
}

export async function listMetadata(list: ListKey, { params }: ListPageProps): Promise<Metadata> {
  const page = readPage((await params).numero);
  if (!page) return { title: "Page introuvable — Carrières RDC" };
  return {
    title: `${LISTS[list].title} — page ${page} | Carrières RDC`,
    description: `Page ${page} · ${LISTS[list].description}`,
    alternates: { canonical: `${SITE_URL}${listPageHref(LIST_PATHS[list], page)}` },
  };
}

export async function ListPage({ list, params }: ListPageProps & { list: ListKey }) {
  const page = readPage((await params).numero);
  if (!page) notFound();
  if (page === 1) permanentRedirect(LIST_PATHS[list]);
  const items = await fetchAnnouncements(LISTS[list].category);
  if (page > pageCount(items.length)) notFound();
  return (
    <>
      <SiteHeader active={LIST_PATHS[list]} />
      <Suspense fallback={null}>
        <CategoryList category={list} initialItems={toListItems(items)} page={page} />
      </Suspense>
      <SiteFooter />
    </>
  );
}
