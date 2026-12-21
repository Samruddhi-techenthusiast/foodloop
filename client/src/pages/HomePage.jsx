import { ArrowRight, HeartHandshake, PackageCheck, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { dashboardPath } from "../components/ProtectedRoute";

export default function HomePage() {
  const { user } = useAuth();

  return (
    <div className="home-page">
      <section className="hero-panel">
        <p className="eyebrow">Surplus food, shared responsibly</p>
        <h1>Keep good food in the community.</h1>
        <p className="hero-copy">FoodLoop connects verified donors with nearby recipients so surplus meals reach people before they expire.</p>
        <div className="hero-actions">
          <Link className="button button-primary" to={user ? dashboardPath(user.role) : "/register"}>Get started <ArrowRight size={17} /></Link>
          {!user && <Link className="button button-secondary" to="/login">Log in</Link>}
        </div>
      </section>

      <section className="feature-grid" aria-label="Platform features">
        <article><PackageCheck /><h2>Share safely</h2><p>Publish surplus food with clear quantities and expiry details.</p></article>
        <article><HeartHandshake /><h2>Coordinate requests</h2><p>Recipients submit requests and track every allocation status.</p></article>
        <article><ShieldCheck /><h2>Keep control</h2><p>Role-based access and verification protect platform activity.</p></article>
      </section>
    </div>
  );
}
