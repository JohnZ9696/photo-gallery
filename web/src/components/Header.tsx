import { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export function Header() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const currentMenuLabel = pathname.startsWith("/my-photos") ? "My photos" : "Explore";

  const onLogout = async () => {
    setDrawerOpen(false);
    await logout().catch(() => undefined);
    navigate("/login", { replace: true });
  };

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const initial = user?.displayName.trim().charAt(0).toUpperCase() || "U";

  return (
    <>
      <header className="floating-header">
        <div className="floating-header-left">
          <Link className="wordmark wordmark-small" to="/explore">
            <span className="wordmark-mark">L</span>
            <span>Lumina</span>
          </Link>

          <nav className="header-nav" aria-label="Primary navigation">
            <NavLink
              to="/explore"
              className={({ isActive }) => `nav-pill ${isActive ? "is-active" : ""}`}
            >
              Explore
            </NavLink>
            <NavLink
              to="/my-photos"
              className={({ isActive }) => `nav-pill ${isActive ? "is-active" : ""}`}
            >
              My photos
            </NavLink>
          </nav>
        </div>

        <div className="floating-header-right">
          {user ? (
            <>
              <div className="user-chip" title={user.email}>
                <span className="user-avatar">{initial}</span>
                <span className="user-name">{user.displayName}</span>
              </div>
              <button className="btn btn-ghost btn-logout" onClick={onLogout} type="button">
                Log out
              </button>
            </>
          ) : null}

          <span className="mobile-current-page">{currentMenuLabel}</span>

          <button
            type="button"
            className="hamburger-btn"
            aria-label={drawerOpen ? "Close menu" : "Open menu"}
            aria-expanded={drawerOpen}
            aria-controls="mobile-nav-drawer"
            onClick={() => setDrawerOpen((open) => !open)}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
              {drawerOpen ? (
                <path
                  d="M6 6l12 12M18 6L6 18"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              ) : (
                <path
                  d="M4 7h16M4 12h16M4 17h16"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              )}
            </svg>
          </button>
        </div>
      </header>

      {drawerOpen ? (
        <div
          className="drawer-backdrop"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <aside
        id="mobile-nav-drawer"
        className={`mobile-drawer ${drawerOpen ? "is-open" : ""}`}
        aria-label="Mobile navigation"
        aria-hidden={!drawerOpen}
      >
        <div className="mobile-drawer-head">
          <Link
            className="wordmark wordmark-small"
            to="/explore"
            onClick={() => setDrawerOpen(false)}
          >
            <span className="wordmark-mark">L</span>
            <span>Lumina</span>
          </Link>
          <button
            type="button"
            className="hamburger-btn"
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        {user ? (
          <div className="mobile-drawer-user">
            <span className="user-avatar">{initial}</span>
            <div className="mobile-drawer-user-meta">
              <strong>{user.displayName}</strong>
              <span>{user.email}</span>
            </div>
          </div>
        ) : null}

        <nav className="mobile-drawer-nav" aria-label="Mobile menu">
          <NavLink
            to="/explore"
            onClick={() => setDrawerOpen(false)}
            className={({ isActive }) => `mobile-nav-link ${isActive ? "is-active" : ""}`}
          >
            Explore
          </NavLink>
          <NavLink
            to="/my-photos"
            onClick={() => setDrawerOpen(false)}
            className={({ isActive }) => `mobile-nav-link ${isActive ? "is-active" : ""}`}
          >
            My photos
          </NavLink>
        </nav>

        {user ? (
          <div className="mobile-drawer-footer">
            <button
              type="button"
              className="btn btn-secondary mobile-logout-btn"
              onClick={onLogout}
            >
              Log out
            </button>
          </div>
        ) : null}
      </aside>
    </>
  );
}
