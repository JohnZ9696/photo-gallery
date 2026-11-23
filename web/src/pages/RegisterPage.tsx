import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { ApiClientError } from "../api/client";
import { useAuth } from "../auth/AuthContext";

export function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }

    setSubmitting(true);
    try {
      await register(email, displayName, password);
      navigate("/", { replace: true });
    } catch (caught) {
      setError(
        caught instanceof ApiClientError
          ? caught.message
          : "Could not create account. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <section className="auth-visual auth-visual-alt">
        <div className="auth-visual-inner">
          <div className="wordmark">
            <span className="wordmark-mark">L</span>
            <span>Lumina</span>
          </div>
          <h1>One account. A shared library.</h1>
          <p>
            Your photos are normalized, resized, and stored on SeaweedFS.
            Everyone can view them, and you keep editing rights.
          </p>
          <div className="auth-art auth-art-register" aria-hidden="true">
            <div className="art-tile art-tile-1" />
            <div className="art-tile art-tile-2" />
            <div className="art-tile art-tile-3" />
            <div className="art-note">create · share · remix</div>
          </div>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <p className="eyebrow">Get started</p>
          <h2>Create account</h2>
          <p className="muted">Set up your shared album in a minute.</p>

          <form onSubmit={onSubmit} className="stack">
            <label>
              Display name
              <input
                required
                minLength={2}
                maxLength={50}
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Alex Morgan"
              />
            </label>
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="ban@example.com"
              />
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 8 characters"
              />
            </label>
            <label>
              Confirm password
              <input
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                placeholder="••••••••"
              />
            </label>

            {error ? <p className="form-error">{error}</p> : null}

            <button className="btn btn-primary btn-wide" disabled={submitting}>
              {submitting ? "Creating…" : "Create account"}
            </button>
          </form>

          <p className="auth-switch">
            Already have an account? <Link to="/login">Log in</Link>
          </p>
        </div>
      </section>
    </div>
  );
}
