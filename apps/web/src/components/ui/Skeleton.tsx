export interface SkeletonProps {
  rows?: number;
}

export function Skeleton({ rows = 3 }: SkeletonProps) {
  return (
    <div aria-busy="true" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      {Array.from({ length: rows }, (_, idx) => (
        <div
          key={idx}
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            padding: "10px 0",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <div
            style={{
              height: "14px",
              width: idx % 2 === 0 ? "55%" : "42%",
              backgroundColor: "var(--surface-2)",
              borderRadius: "var(--radius-sm)",
            }}
          />
          <div
            style={{
              height: "14px",
              width: "84px",
              backgroundColor: "var(--surface-2)",
              borderRadius: "var(--radius-sm)",
            }}
          />
        </div>
      ))}
    </div>
  );
}
