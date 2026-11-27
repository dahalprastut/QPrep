export default function Loading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      {[96, 56, 180].map((h, i) => <div key={i} className="card animate-pulse" style={{ height: h }} />)}
    </div>
  );
}
