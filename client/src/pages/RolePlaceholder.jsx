export default function RolePlaceholder({ title, description }) {
  return (
    <section className="page-header">
      <p className="eyebrow">Dashboard</p>
      <h1>{title}</h1>
      <p>{description}</p>
      <div className="empty-state"><strong>Dashboard setup in progress</strong><span>This area will use live FoodLoop data.</span></div>
    </section>
  );
}
