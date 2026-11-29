import { GroupedList, Icon, ListRow, PageHeader } from "@/components/ui";

export default async function MorePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="ui-page">
      <PageHeader title="More" subtitle="Everything else in this household" homeHref="/dashboard" />
      <GroupedList title="Household">
        <ListRow title="Calendar" icon="calendar" href={`/homes/${id}/calendar`} />
        <ListRow title="Inventory" icon="box" href={`/homes/${id}/inventory`} />
        <ListRow title="Rotations" icon="repeat" href={`/homes/${id}/rotations`} />
        <ListRow title="Members and invitations" icon="users" href={`/homes/${id}/settings`} />
        <ListRow title="Household settings" icon="settings" href={`/homes/${id}/settings`} />
      </GroupedList>
      <GroupedList title="Application">
        <ListRow title="Profile and appearance" icon="person" href="/profile" />
        <ListRow title="Installation" icon="home" href="/" />
      </GroupedList>
      <p className="ui-muted mt-4 flex items-center gap-2 text-xs"><Icon name="home" size={15} /> Home in the navigation always returns to the dashboard.</p>
    </div>
  );
}
