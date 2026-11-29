import EntityForm from "@/components/entity-form";

export default async function NewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EntityForm homeId={id} module="settlements" />;
}