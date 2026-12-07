export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="animate-pulse">
      <div className="mb-6 h-7 w-56 rounded-lg bg-surface-2" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-[104px] rounded-xl bg-surface-2" />)}</div>
      <div className="mt-4 h-72 rounded-xl bg-surface-2" />
    </div>
  );
}
