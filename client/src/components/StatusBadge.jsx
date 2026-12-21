export default function StatusBadge({ status }) {
  const normalized = String(status || "UNKNOWN").toLowerCase();
  return <span className={`status-badge status-${normalized}`}>{status || "UNKNOWN"}</span>;
}
