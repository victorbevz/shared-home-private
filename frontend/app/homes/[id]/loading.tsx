export default function Loading() {
  return (
    <div className="ui-page" aria-busy="true" aria-label="Loading">
      <div className="ui-group animate-pulse p-4" style={{ background: "var(--surface)" }}>
        <div className="h-5 w-40 rounded" style={{ background: "var(--separator)" }} />
        <div className="mt-4 h-4 w-2/3 rounded" style={{ background: "var(--separator)" }} />
        <div className="mt-3 h-4 w-1/2 rounded" style={{ background: "var(--separator)" }} />
      </div>
    </div>
  );
}
