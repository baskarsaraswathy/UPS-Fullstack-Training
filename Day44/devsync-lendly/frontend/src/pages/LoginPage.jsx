import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import "./LoginPage.css";
import { supabase } from "../lib/supabase";
import { getUserById } from "../services/api";
import { useMode } from "../context/ModeContext";
import {
  validateEmail,
  validateLoginPassword,
  focusFirstInvalidField,
} from "../utils/validators";

function LoginPage() {
  const navigate = useNavigate();
  const routeLocation = useLocation();
  const { setMode } = useMode();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const redirectTarget = "/";

  const handleLogin = async (event) => {
    event.preventDefault();
    setError("");

    const nextErrors = {
      email: validateEmail(email),
      password: validateLoginPassword(password),
    };
    setFieldErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) {
      focusFirstInvalidField(nextErrors, [
        ["email", "email"],
        ["password", "password"],
      ]);
      return;
    }

    setLoading(true);

    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: password,
      });

      if (authError) {
        setError(authError.message || "Unable to sign in. Please check your credentials.");
        return;
      }

      const userId = data.session?.user?.id;
      if (userId) {
        try {
          const profile = await getUserById(userId);
          if (profile?.location && profile.location.trim()) {
            localStorage.setItem("user_city", profile.location.trim());
          } else {
            const metaCity = data.session?.user?.user_metadata?.location;
            if (metaCity) localStorage.setItem("user_city", metaCity);
          }
        } catch {
          const metaCity = data.session?.user?.user_metadata?.location;
          if (metaCity) localStorage.setItem("user_city", metaCity);
        }
      }

      setMode("renting");
      navigate(redirectTarget, { replace: true });
    } catch {
      setError("An unexpected error occured. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
          <Link
            to="/login"
            state={routeLocation.state}
            role="tab"
            aria-selected="true"
            className="auth-tab active"
          >
            Login
          </Link>
          <Link
            to="/register"
            state={routeLocation.state}
            role="tab"
            aria-selected="false"
            className="auth-tab"
          >
            Create account
          </Link>
        </div>

        <div className="login-header">
          <Link to="/" className="login-logo">
            Lendly
          </Link>
          <h1>Welcome Back</h1>
          <p>Login to continue using Lendly.</p>
        </div>

        {error && <div className="login-error">{error}</div>}

        <form className="login-form" onSubmit={handleLogin} noValidate>
          <div className="form-group">
            <label htmlFor="email">Email Address</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="Enter your email"
              value={email}
              onChange={(event) => {
                const val = event.target.value;
                setEmail(val);
                if (fieldErrors.email) {
                  setFieldErrors((p) => ({ ...p, email: validateEmail(val) }));
                }
              }}
              onBlur={(event) =>
                setFieldErrors((p) => ({ ...p, email: validateEmail(event.target.value) }))
              }
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
            />
            {fieldErrors.email && (
              <span id="login-email-error" className="field-error">
                {fieldErrors.email}
              </span>
            )}
          </div>

          <div className="form-group">
            <div className="password-row">
              <label htmlFor="password">Password</label>
              <Link to="/forgot-password">Forgot Password?</Link>
            </div>

            <div className="password-input-wrap">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(event) => {
                  const val = event.target.value;
                  setPassword(val);
                  if (fieldErrors.password) {
                    setFieldErrors((p) => ({ ...p, password: validateLoginPassword(val) }));
                  }
                }}
                onBlur={(event) =>
                  setFieldErrors((p) => ({
                    ...p,
                    password: validateLoginPassword(event.target.value),
                  }))
                }
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
            {fieldErrors.password && (
              <span id="login-password-error" className="field-error">
                {fieldErrors.password}
              </span>
            )}
          </div>

          <button type="submit" className="login-button" disabled={loading}>
            {loading ? "Logging in..." : "Login"}
          </button>
        </form>

        <div className="register-section">
          <span>Don&apos;t have an account?</span>
          <Link to="/register" state={routeLocation.state}>
            Create an account
          </Link>
        </div>

        <div className="back-home">
          <Link to="/">Back to Lendly</Link>
        </div>
      </div>
    </div>
  );
}

export default LoginPage;
