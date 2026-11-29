import EntityForm from "@/components/entity-form";

export default async function EditPage({ params }: { params: Promise<{ id: string; entityId: string }> }) {
  const { id, entityId } = await params;
  return <EntityForm homeId={id} module="shopping" entityId={entityId} />;
}