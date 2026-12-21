import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { Leaf, LogOut, Menu, X } from "lucide-react";
import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { dashboardPath } from "./ProtectedRoute";

export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link className="brand" to={user ? dashboardPath(user.role) : "/"}>
          <span className="brand-mark"><Leaf size={18} /></span>
          <span>FoodLoop</span>
        </Link>

        <button
          className="icon-button menu-button"
          type="button"
          aria-label={menuOpen ? "Close navigation" : "Open navigation"}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>

        <nav className={menuOpen ? "nav-links nav-open" : "nav-links"}>
          {user ? (
            <>
              <NavLink to={dashboardPath(user.role)} onClick={() => setMenuOpen(false)}>Dashboard</NavLink>
              {user.role === "DONOR" && (
                <NavLink to="/donor/donations" onClick={() => setMenuOpen(false)}>My donations</NavLink>
              )}
              {user.role === "RECIPIENT" && (
                <NavLink to="/recipient/requests" onClick={() => setMenuOpen(false)}>My requests</NavLink>
              )}
              <span className="user-name">{user.name}</span>
              <button className="button button-secondary button-small" type="button" onClick={handleLogout}>
                <LogOut size={16} /> Logout
              </button>
            </>
          ) : (
            <>
              <Link className="button button-secondary button-small" to="/login">Log in</Link>
              <Link className="button button-primary button-small" to="/register">Get started</Link>
            </>
          )}
        </nav>
      </header>

      <main className="app-main"><Outlet /></main>
    </div>
  );
}
