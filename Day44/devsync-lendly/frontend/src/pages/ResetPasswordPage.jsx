import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import "./LoginPage.css";
import { supabase } from "../lib/supabase";
import {
  evaluatePasswordRules,
  validateStrongPassword,
  validateConfirmPassword,
  focusFirstInvalidField,
} from "../utils/validators";
import PasswordStrengthChecklist from "../components/PasswordStrengthChecklist";

function ResetPasswordPage() {
  const navigate = useNavigate();
  const redirectTimerRef = useRef(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});

  const [checkingSession, setCheckingSession] = useState(true);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  useEffect(() => {
    let mounted = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) {
        setRecoveryReady(true);
        setError("");
        setCheckingSession(false);
      }
    });

    async function initRecoverySession() {
      try {
        const url = new URL(window.location.href);
        const hashParams = new URLSearchParams(url.hash.replace(/^#/, ""));
        const errorDesc =
          url.searchParams.get("error_description") || hashParams.get("error_description");
        if (errorDesc) {
          if (mounted) {
            setError(errorDesc.replace(/\+/g, " "));
            setCheckingSession(false);
          }
          return;
        }

        const code = url.searchParams.get("code");
        const tokenHash = url.searchParams.get("token_hash");
        const type = url.searchParams.get("type") || hashParams.get("type");

        if (code) {
          const { data, error: codeError } = await supabase.auth.exchangeCodeForSession(code);
          if (codeError) {
            if (mounted) {
              setError(codeError.message || "Reset link has expired or is invalid.");
              setCheckingSession(false);
            }
            return;
          }
          if (data?.session && mounted) {
            setRecoveryReady(true);
            setCheckingSession(false);
            return;
          }
        } else if (tokenHash && type === "recovery") {
          const { data, error: otpError } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: "recovery",
          });
          if (otpError) {
            if (mounted) {
              setError(otpError.message || "Reset link has expired or is invalid.");
              setCheckingSession(false);
            }
            return;
          }
          if (data?.session && mounted) {
            setRecoveryReady(true);
            setCheckingSession(false);
            return;
          }
        }

        const { data } = await supabase.auth.getSession();
        if (mounted) {
          if (data?.session) {
            setRecoveryReady(true);
          } else {
            setError(
              "Invalid or expired password reset link. Please request a new reset email."
            );
          }
        }
      } catch {
        if (mounted) {
          setError("Unable to verify reset session. Please request a new reset link.");
        }
      } finally {
        if (mounted) {
          setCheckingSession(false);
        }
      }
    }

    initRecoverySession();

    return () => {
      mounted = false;
      subscription.unsubscribe();
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const handleResetPassword = async (event) => {
    event.preventDefault();
    setError("");
    setSuccessMessage("");

    const nextErrors = {
      newPassword: validateStrongPassword(newPassword),
      confirmPassword: validateConfirmPassword(confirmPassword, newPassword),
    };
    setFieldErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) {
      focusFirstInvalidField(nextErrors, [
        ["newPassword", "reset-new-password"],
        ["confirmPassword", "reset-confirm-password"],
      ]);
      return;
    }

    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        setError(updateError.message || "Failed to update password. Please try again.");
        return;
      }

      setSuccessMessage("Password updated successfully! Redirecting to login...");
      await supabase.auth.signOut().catch(() => {});

      redirectTimerRef.current = setTimeout(() => {
        navigate("/login", { replace: true });
      }, 1600);
    } catch {
      setError("An unexpected error occurred while resetting your password.");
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
          <h1>Reset Password</h1>
          <p>Choose a strong new password for your Lendly account.</p>
        </div>

        {error && <div className="login-error">{error}</div>}
        {successMessage && <div className="login-success">{successMessage}</div>}

        {checkingSession ? (
          <p style={{ textAlign: "center", color: "var(--muted)", fontSize: "var(--text-sm)" }}>
            Verifying your reset link...
          </p>
        ) : recoveryReady ? (
          <form className="login-form" onSubmit={handleResetPassword} noValidate>
            <div className="form-group">
              <label htmlFor="reset-new-password">New Password</label>
              <div className="password-input-wrap">
                <input
                  id="reset-new-password"
                  type={showNewPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="e.g., Lendly@2026"
                  value={newPassword}
                  onChange={(event) => {
                    const val = event.target.value;
                    setNewPassword(val);
                    if (fieldErrors.newPassword || fieldErrors.confirmPassword) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        newPassword: validateStrongPassword(val),
                        confirmPassword: prev.confirmPassword
                          ? validateConfirmPassword(confirmPassword, val)
                          : "",
                      }));
                    }
                  }}
                  onBlur={(event) =>
                    setFieldErrors((prev) => ({
                      ...prev,
                      newPassword: validateStrongPassword(event.target.value),
                    }))
                  }
                  aria-invalid={Boolean(fieldErrors.newPassword)}
                  aria-describedby={
                    fieldErrors.newPassword ? "reset-new-password-error" : undefined
                  }
                  disabled={loading || Boolean(successMessage)}
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                >
                  {showNewPassword ? "Hide" : "Show"}
                </button>
              </div>
              {fieldErrors.newPassword && (
                <span id="reset-new-password-error" className="field-error">
                  {fieldErrors.newPassword}
                </span>
              )}
              <PasswordStrengthChecklist password={newPassword} />
            </div>

            <div className="form-group">
              <label htmlFor="reset-confirm-password">Confirm New Password</label>
              <div className="password-input-wrap">
                <input
                  id="reset-confirm-password"
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Re-enter your new password"
                  value={confirmPassword}
                  onChange={(event) => {
                    const val = event.target.value;
                    setConfirmPassword(val);
                    if (fieldErrors.confirmPassword) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        confirmPassword: validateConfirmPassword(val, newPassword),
                      }));
                    }
                  }}
                  onBlur={(event) =>
                    setFieldErrors((prev) => ({
                      ...prev,
                      confirmPassword: validateConfirmPassword(event.target.value, newPassword),
                    }))
                  }
                  aria-invalid={Boolean(fieldErrors.confirmPassword)}
                  aria-describedby={
                    fieldErrors.confirmPassword ? "reset-confirm-password-error" : undefined
                  }
                  disabled={loading || Boolean(successMessage)}
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={
                    showConfirmPassword ? "Hide confirm password" : "Show confirm password"
                  }
                >
                  {showConfirmPassword ? "Hide" : "Show"}
                </button>
              </div>
              {fieldErrors.confirmPassword && (
                <span id="reset-confirm-password-error" className="field-error">
                  {fieldErrors.confirmPassword}
                </span>
              )}
            </div>

            <button
              type="submit"
              className="login-button"
              disabled={
                loading ||
                Boolean(successMessage) ||
                !evaluatePasswordRules(newPassword).isValid ||
                confirmPassword !== newPassword ||
                !confirmPassword
              }
            >
              {loading ? "Updating Password..." : "Update Password"}
            </button>
          </form>
        ) : (
          <div style={{ display: "grid", gap: "12px" }}>
            <Link
              to="/forgot-password"
              className="login-button"
              style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}
            >
              Request New Reset Link
            </Link>
          </div>
        )}

        <div className="register-section">
          <span>Back to sign in?</span>
          <Link to="/login">Back to Login</Link>
        </div>

        <div className="back-home">
          <Link to="/">Back to Lendly</Link>
        </div>
      </div>
    </div>
  );
}

export default ResetPasswordPage;
