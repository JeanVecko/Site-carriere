import { ListPage, type ListPageProps, listMetadata, listStaticParams } from "../../../components/ListPage";

// Rafraîchie à chaque publication et chaque matin, comme la première page.
export const revalidate = 43200;

export const generateStaticParams = () => listStaticParams("jobs");
export const generateMetadata = (props: ListPageProps) => listMetadata("jobs", props);

export default function Page({ params }: ListPageProps) {
  return <ListPage list="jobs" params={params} />;
}
