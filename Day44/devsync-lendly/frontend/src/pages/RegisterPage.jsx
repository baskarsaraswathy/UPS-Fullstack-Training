import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { supabase } from "../lib/supabase";
import {
  sanitizeMobile,
  validateEmail,
  validateMobile,
  validateName,
  validateStrongPassword,
  validateConfirmPassword,
  evaluatePasswordRules,
  focusFirstInvalidField,
} from "../utils/validators";
import PasswordStrengthChecklist from "../components/PasswordStrengthChecklist";
import CityAutocomplete from "../components/CityAutocomplete";
import "./RegisterPage.css";

function RegisterPage() {
  const routeLocation = useLocation();
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [selectedPlace, setSelectedPlace] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const validateField = (field, value) => {
    switch (field) {
      case "name":
        return validateName(value, "Name");
      case "mobile":
        return validateMobile(value);
      case "location":
        return value?.placeId
          ? ""
          : "Please select a city from the suggestions.";
      case "email":
        return validateEmail(value);
      case "password":
        return validateStrongPassword(value);
      case "confirmPassword":
        return validateConfirmPassword(value, password);
      default:
        return "";
    }
  };

  async function handleSignup(event) {
    event.preventDefault();
    setMessage("");
    setError("");

    const nextErrors = {
      name: validateField("name", name),
      mobile: validateField("mobile", mobile),
      location: validateField("location", selectedPlace),
      email: validateField("email", email),
      password: validateField("password", password),
      confirmPassword: validateField("confirmPassword", confirmPassword),
    };
    setFieldErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) {
      focusFirstInvalidField(nextErrors, [
        ["name", "register-name"],
        ["mobile", "register-mobile"],
        ["location", "register-location"],
        ["email", "register-email"],
        ["password", "register-password"],
        ["confirmPassword", "register-confirm-password"],
      ]);
      return;
    }

    setLoading(true);

    try {
      const trimmedName = name.trim();
      const trimmedEmail = email.trim();
      const { error: signupError } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          data: {
            name: trimmedName,
            mobile,
            location: selectedPlace.label,
            placeId: selectedPlace.placeId,
            city: selectedPlace.city,
            state: selectedPlace.state,
            country: selectedPlace.country,
            latitude: selectedPlace.latitude,
            longitude: selectedPlace.longitude,
          },
        },
      });

      if (signupError) {
        setError(signupError.message || "Unable to create account.");
      } else {
        localStorage.setItem("user_city", selectedPlace.city);
        setMessage("Account created successfully! Check your email if confirmation is required.");
      }
    } catch {
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="register-page">
      <section className="register-card">
        <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
          <Link
            to="/login"
            state={routeLocation.state}
            role="tab"
            aria-selected="false"
            className="auth-tab"
          >
            Login
          </Link>
          <Link
            to="/register"
            state={routeLocation.state}
            role="tab"
            aria-selected="true"
            className="auth-tab active"
          >
            Create account
          </Link>
        </div>

        <Link to="/" className="register-logo">Lendly</Link>
        <h1>Create an account</h1>
        <p className="register-intro">Join your local rental community.</p>

        {message && <p className="register-message">{message}</p>}
        {error && <p className="register-error">{error}</p>}

        <form className="register-form" onSubmit={handleSignup} noValidate>
          <label htmlFor="register-name">Name</label>
          <input
            id="register-name"
            autoComplete="name"
            value={name}
            onChange={(event) => {
              const val = event.target.value;
              setName(val);
              if (fieldErrors.name) {
                setFieldErrors((p) => ({ ...p, name: validateField("name", val) }));
              }
            }}
            onBlur={(event) =>
              setFieldErrors((p) => ({ ...p, name: validateField("name", event.target.value) }))
            }
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={fieldErrors.name ? "register-name-error" : undefined}
          />
          {fieldErrors.name && (
            <span id="register-name-error" className="field-error">
              {fieldErrors.name}
            </span>
          )}

          <label htmlFor="register-mobile">Mobile</label>
          <input
            id="register-mobile"
            type="tel"
            inputMode="numeric"
            maxLength={10}
            autoComplete="tel"
            value={mobile}
            onChange={(event) => {
              const digits = sanitizeMobile(event.target.value);
              setMobile(digits);
              if (fieldErrors.mobile) {
                setFieldErrors((p) => ({ ...p, mobile: validateField("mobile", digits) }));
              }
            }}
            onPaste={(event) => {
              event.preventDefault();
              const digits = sanitizeMobile(event.clipboardData.getData("text"));
              setMobile(digits);
            }}
            onBlur={(event) =>
              setFieldErrors((p) => ({ ...p, mobile: validateField("mobile", event.target.value) }))
            }
            aria-invalid={Boolean(fieldErrors.mobile)}
            aria-describedby={fieldErrors.mobile ? "register-mobile-error" : undefined}
          />
          {fieldErrors.mobile && (
            <span id="register-mobile-error" className="field-error">
              {fieldErrors.mobile}
            </span>
          )}

          <label htmlFor="register-location">City / Location</label>
          <CityAutocomplete
            id="register-location"
            name="location"
            value={selectedPlace}
            placeholder="Start typing your city (e.g., Chennai)..."
            onChange={(place) => {
              setSelectedPlace(place);
              if (fieldErrors.location) {
                setFieldErrors((p) => ({
                  ...p,
                  location: validateField("location", place),
                }));
              }
            }}
            onBlur={() =>
              setFieldErrors((p) => ({
                ...p,
                location: validateField("location", selectedPlace),
              }))
            }
            ariaInvalid={Boolean(fieldErrors.location)}
            ariaDescribedBy={fieldErrors.location ? "register-location-error" : undefined}
          />
          {fieldErrors.location && (
            <span id="register-location-error" className="field-error">
              {fieldErrors.location}
            </span>
          )}

          <label htmlFor="register-email">Email</label>
          <input
            id="register-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => {
              const val = event.target.value;
              setEmail(val);
              if (fieldErrors.email) {
                setFieldErrors((p) => ({ ...p, email: validateField("email", val) }));
              }
            }}
            onBlur={(event) =>
              setFieldErrors((p) => ({ ...p, email: validateField("email", event.target.value) }))
            }
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "register-email-error" : undefined}
          />
          {fieldErrors.email && (
            <span id="register-email-error" className="field-error">
              {fieldErrors.email}
            </span>
          )}

          <label htmlFor="register-password">Password</label>
          <div className="password-input-wrap">
            <input
              id="register-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="e.g., Lendly@2026"
              value={password}
              onChange={(event) => {
                const val = event.target.value;
                setPassword(val);
                if (fieldErrors.password || fieldErrors.confirmPassword) {
                  setFieldErrors((p) => ({
                    ...p,
                    password: validateStrongPassword(val),
                    confirmPassword: p.confirmPassword
                      ? validateConfirmPassword(confirmPassword, val)
                      : "",
                  }));
                }
              }}
              onBlur={(event) =>
                setFieldErrors((p) => ({
                  ...p,
                  password: validateField("password", event.target.value),
                }))
              }
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? "register-password-error" : undefined}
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
            <span id="register-password-error" className="field-error">
              {fieldErrors.password}
            </span>
          )}
          <PasswordStrengthChecklist password={password} />

          <label htmlFor="register-confirm-password">Confirm Password</label>
          <div className="password-input-wrap">
            <input
              id="register-confirm-password"
              type={showConfirmPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Re-enter your password"
              value={confirmPassword}
              onChange={(event) => {
                const val = event.target.value;
                setConfirmPassword(val);
                if (fieldErrors.confirmPassword) {
                  setFieldErrors((p) => ({
                    ...p,
                    confirmPassword: validateConfirmPassword(val, password),
                  }));
                }
              }}
              onBlur={(event) =>
                setFieldErrors((p) => ({
                  ...p,
                  confirmPassword: validateConfirmPassword(event.target.value, password),
                }))
              }
              aria-invalid={Boolean(fieldErrors.confirmPassword)}
              aria-describedby={
                fieldErrors.confirmPassword ? "register-confirm-password-error" : undefined
              }
            />
            <button
              type="button"
              className="password-toggle-btn"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
            >
              {showConfirmPassword ? "Hide" : "Show"}
            </button>
          </div>
          {fieldErrors.confirmPassword && (
            <span id="register-confirm-password-error" className="field-error">
              {fieldErrors.confirmPassword}
            </span>
          )}

          <button
            type="submit"
            disabled={
              loading ||
              !evaluatePasswordRules(password).isValid ||
              confirmPassword !== password ||
              !confirmPassword
            }
          >
            {loading ? "Creating account..." : "Create account"}
          </button>
        </form>

        <p className="register-footer">
          Already have an account?{" "}
          <Link to="/login" state={routeLocation.state}>
            Log in
          </Link>
        </p>
      </section>
    </main>
  );
}

export default RegisterPage;
