// Pages par type de contrat (/offres/cdi, /offres/stages…) : elles répondent aux recherches Google
// comme « stage Kinshasa » ou « offre CDI RDC ». Seuls les types qui ont des offres ouvertes ont une page.
import { type Announcement, isExpired } from "./api";

export type ContractPage = { type: string; slug: string; label: string; heading: string; intro: string };

export const CONTRACT_PAGES: ContractPage[] = [
  {
    type: "CDI",
    slug: "cdi",
    label: "CDI",
    heading: "Offres d’emploi en CDI en RDC",
    intro: "Les postes en contrat à durée indéterminée ouverts en RDC, dans les entreprises, ONG et institutions, mis à jour chaque jour.",
  },
  {
    type: "CDD",
    slug: "cdd",
    label: "CDD",
    heading: "Offres d’emploi en CDD en RDC",
    intro: "Les postes en contrat à durée déterminée ouverts en RDC, dans les entreprises, ONG et projets, mis à jour chaque jour.",
  },
  {
    type: "Stage",
    slug: "stages",
    label: "Stages",
    heading: "Offres de stage en RDC",
    intro: "Les stages ouverts aux étudiants et jeunes diplômés en RDC : stages académiques, professionnels et pré-emploi, mis à jour chaque jour.",
  },
  {
    type: "Consultance",
    slug: "consultance",
    label: "Consultance",
    heading: "Offres de consultance en RDC",
    intro: "Les missions de consultance proposées par les ONG, agences et entreprises en RDC, mises à jour chaque jour.",
  },
  {
    type: "Temps partiel",
    slug: "temps-partiel",
    label: "Temps partiel",
    heading: "Offres d’emploi à temps partiel en RDC",
    intro: "Les postes à temps partiel ouverts en RDC, mis à jour chaque jour.",
  },
  {
    type: "Intérim",
    slug: "interim",
    label: "Intérim",
    heading: "Offres d’emploi en intérim en RDC",
    intro: "Les missions d’intérim ouvertes en RDC, mises à jour chaque jour.",
  },
  {
    type: "Bénévolat",
    slug: "benevolat",
    label: "Bénévolat",
    heading: "Offres de bénévolat et volontariat en RDC",
    intro: "Les missions de bénévolat et de volontariat proposées en RDC, mises à jour chaque jour.",
  },
];

export const contractHref = (slug: string) => `/offres/${slug}`;

export function contractBySlug(slug: string): ContractPage | undefined {
  return CONTRACT_PAGES.find((page) => page.slug === slug);
}

/** Offres d'emploi d'un type de contrat (ouvertes et expirées encore visibles). */
export function jobsOfContract(items: Announcement[], type: string): Announcement[] {
  return items.filter((item) => item.category === "Offre d’emploi" && item.contract_type === type);
}

/** Types de contrat qui ont au moins une offre ouverte, avec leur nombre d'offres. */
export function contractsWithJobs(items: Announcement[]): Array<ContractPage & { count: number }> {
  return CONTRACT_PAGES.map((page) => ({
    ...page,
    count: items.filter((item) => item.category === "Offre d’emploi" && item.contract_type === page.type && !isExpired(item)).length,
  })).filter((page) => page.count > 0);
}
