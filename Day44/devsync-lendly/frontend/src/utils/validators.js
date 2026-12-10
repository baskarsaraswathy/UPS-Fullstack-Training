/**
 * Shared client-side form validators and input-sanitizing helpers.
 * Never alters backend payload keys or field names/ids.
 */

export function sanitizeMobile(value) {
  return String(value ?? "").replace(/\D/g, "").slice(0, 10);
}

export function validateMobile(value) {
  const digits = String(value ?? "").trim();
  if (!digits) return "Please enter your 10-digit mobile number.";
  if (!/^[6-9]\d{9}$/.test(digits)) {
    return "Enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.";
  }
  return "";
}

export function validateName(value, label = "Name") {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return `${label} is required.`;
  if (trimmed.length < 2 || trimmed.length > 50) {
    return `${label} must be between 2 and 50 characters.`;
  }
  if (!/^[A-Za-z\s.'-]+$/.test(trimmed)) {
    return `${label} can only contain letters, spaces, dots, hyphens, and apostrophes.`;
  }
  return "";
}

export function validateEmail(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "Email address is required.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return "Please enter a valid email address.";
  }
  return "";
}

/**
 * Evaluates strong password criteria used across sign-up and reset-password forms.
 */
export function evaluatePasswordRules(value) {
  const raw = String(value ?? "");
  const minLength = /^.{8,}$/.test(raw);
  const hasUppercase = /[A-Z]/.test(raw);
  const hasLowercase = /[a-z]/.test(raw);
  const hasUpperAndLower = hasUppercase && hasLowercase;
  const hasNumber = /[0-9]/.test(raw);
  const hasSpecial = /[@#$!%&*]/.test(raw) || /[^A-Za-z0-9\s]/.test(raw);
  const noWhitespace = raw.length > 0 && raw === raw.trim() && !/\s/.test(raw);
  return {
    minLength,
    hasUppercase,
    hasLowercase,
    hasUpperAndLower,
    hasNumber,
    hasSpecial,
    noWhitespace,
    isValid: minLength && hasUpperAndLower && hasNumber && hasSpecial && noWhitespace,
  };
}

/**
 * Apply ONLY on sign-up and password-change forms (never on login).
 */
export function validateStrongPassword(value) {
  const raw = String(value ?? "");
  if (!raw) return "Password is required.";
  const rules = evaluatePasswordRules(raw);
  if (!rules.noWhitespace) {
    return "Password cannot contain leading, trailing, or inline spaces.";
  }
  if (!rules.minLength) {
    return "Password must be at least 8 characters long.";
  }
  if (!rules.hasUpperAndLower) {
    return "Include at least 1 uppercase and 1 lowercase letter.";
  }
  if (!rules.hasNumber) {
    return "Include at least 1 number (0–9).";
  }
  if (!rules.hasSpecial) {
    return "Include at least 1 special character (@#$!%&* or symbol).";
  }
  return "";
}

export function validateConfirmPassword(confirmValue, passwordValue) {
  const raw = String(confirmValue ?? "");
  if (!raw) return "Please confirm your password.";
  if (raw !== String(passwordValue ?? "")) return "Passwords do not match.";
  return "";
}

export function validateLoginPassword(value) {
  if (!String(value ?? "")) return "Password is required.";
  return "";
}

export function validateLocation(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "City or location is required.";
  if (!/^[A-Za-z\s,-]{2,80}$/.test(trimmed)) {
    return "Location can only contain letters, spaces, commas, and hyphens.";
  }
  return "";
}

export function blockInvalidNumberKeys(event) {
  if (["e", "E", "+", "-"].includes(event.key)) {
    event.preventDefault();
  }
}

export function sanitizeDecimalInput(value) {
  const raw = String(value ?? "").replace(/[^0-9.]/g, "");
  const firstDot = raw.indexOf(".");
  if (firstDot === -1) return raw;
  const intPart = raw.slice(0, firstDot);
  const decPart = raw.slice(firstDot + 1).replace(/\./g, "").slice(0, 2);
  return `${intPart}.${decPart}`;
}

export function sanitizeWholeNumberInput(value) {
  return String(value ?? "").replace(/\D/g, "");
}

export function validatePrice(value, { label = "Price", max = 100000 } = {}) {
  const raw = String(value ?? "").trim();
  if (!raw) return `${label} is required.`;
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    return `${label} must be a valid number with up to 2 decimal places.`;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    return `${label} must be greater than 0.`;
  }
  if (num > max) {
    return `${label} cannot exceed ₹${max.toLocaleString("en-IN")}.`;
  }
  return "";
}

export function validateDeposit(value, { label = "Security deposit", max = 500000 } = {}) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    return `${label} must be a valid number with up to 2 decimal places.`;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    return `${label} cannot be negative.`;
  }
  if (num > max) {
    return `${label} cannot exceed ₹${max.toLocaleString("en-IN")}.`;
  }
  return "";
}

export function validateQuantity(value, { max = 100 } = {}) {
  const raw = String(value ?? "").trim();
  if (!raw) return "Quantity is required.";
  if (!/^\d+$/.test(raw)) {
    return "Quantity must be a whole number.";
  }
  const num = Number(raw);
  if (num < 1) return "Quantity must be at least 1.";
  if (num > max) return `Quantity cannot exceed ${max}.`;
  return "";
}

export function validateStartDateTime(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "Please choose a pickup date and time.";
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return "Please enter a valid date and time.";
  if (dt.getTime() < Date.now() - 60000) {
    return "Pickup date and time cannot be in the past.";
  }
  return "";
}

export function validateEndDateTime(startValue, endValue) {
  const start = new Date(startValue);
  const end = new Date(endValue);
  if (Number.isNaN(end.getTime())) return "Please enter a valid end date and time.";
  if (!Number.isNaN(start.getTime()) && end.getTime() <= start.getTime()) {
    return "End date and time must be after the start time.";
  }
  return "";
}

export function validateTextArea(
  value,
  { label = "Description", required = true, maxLength = 500 } = {}
) {
  const trimmed = String(value ?? "").trim();
  if (required && !trimmed) {
    return `${label} cannot be blank.`;
  }
  if (trimmed.length > maxLength) {
    return `${label} must be ${maxLength} characters or fewer.`;
  }
  return "";
}

export function validateUpiId(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "UPI ID is required.";
  if (!/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/.test(trimmed)) {
    return "Enter a valid UPI ID (for example, name@bank).";
  }
  return "";
}

export function focusFirstInvalidField(errors, orderedFieldIds) {
  for (const [key, id] of orderedFieldIds) {
    if (errors[key]) {
      const el = document.getElementById(id);
      if (el && typeof el.focus === "function") {
        el.focus();
      }
      break;
    }
  }
}
