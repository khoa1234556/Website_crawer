import { notFound } from "next/navigation";
import DetailView from "../../../detail-view";

export default async function DetailPage({
  params,
}: {
  params: Promise<{ kind: string; id: string }>;
}) {
  const { kind, id } = await params;
  if (
    !["source", "article", "job"].includes(kind) ||
    !/^[1-9]\d*$/.test(id) ||
    !Number.isSafeInteger(Number(id))
  )
    notFound();
  return (
    <DetailView
      key={`${kind}:${id}`}
      kind={kind as "source" | "article" | "job"}
      id={Number(id)}
    />
  );
}
