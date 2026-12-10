import React, { useState } from "react";
import { Link } from "react-router-dom";
import "./LoginPage.css";
import { supabase } from "../lib/supabase";
import { validateEmail, focusFirstInvalidField } from "../utils/validators";

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setSuccessMessage("");

    const emailError = validateEmail(email);
    const nextErrors = { email: emailError };
    setFieldErrors(nextErrors);
    if (emailError) {
      focusFirstInvalidField(nextErrors, [["email", "forgot-email"]]);
      return;
    }

    setLoading(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo: `${window.location.origin}/reset-password`,
        }
      );

      if (resetError) {
        setError(resetError.message || "Unable to send password reset email. Please try again.");
        return;
      }

      setSuccessMessage(
        "Password reset link sent to your email. Please check your inbox and follow the link to set a new password."
      );
    } catch {
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-header">
          <Link to="/" className="login-logo">
            Lendly
          </Link>
          <h1>Forgot Password</h1>
          <p>Enter your registered email and we&apos;ll send you a reset link.</p>
        </div>

        {error && <div className="login-error">{error}</div>}
        {successMessage && <div className="login-success">{successMessage}</div>}

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          <div className="form-group">
            <label htmlFor="forgot-email">Email Address</label>
            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              placeholder="Enter your email"
              value={email}
              onChange={(event) => {
                const val = event.target.value;
                setEmail(val);
                if (fieldErrors.email) {
                  setFieldErrors((prev) => ({ ...prev, email: validateEmail(val) }));
                }
              }}
              onBlur={(event) =>
                setFieldErrors((prev) => ({ ...prev, email: validateEmail(event.target.value) }))
              }
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "forgot-email-error" : undefined}
              disabled={loading}
            />
            {fieldErrors.email && (
              <span id="forgot-email-error" className="field-error">
                {fieldErrors.email}
              </span>
            )}
          </div>

          <button type="submit" className="login-button" disabled={loading}>
            {loading ? "Sending Reset Link..." : "Send Reset Link"}
          </button>
        </form>

        <div className="register-section">
          <span>Remembered your password?</span>
          <Link to="/login">Back to Login</Link>
        </div>

        <div className="back-home">
          <Link to="/">Back to Lendly</Link>
        </div>
      </div>
    </div>
  );
}

export default ForgotPasswordPage;
