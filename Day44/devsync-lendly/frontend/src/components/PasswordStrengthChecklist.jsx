import React from "react";
import { IconCheck } from "./Icons";
import { evaluatePasswordRules } from "../utils/validators";

/**
 * Compact live password strength checklist used on Sign Up and Reset Password forms.
 */
function PasswordStrengthChecklist({ password = "" }) {
  const rules = evaluatePasswordRules(password);

  const items = [
    { key: "minLength", label: "8+ characters", passed: rules.minLength },
    {
      key: "hasUpperAndLower",
      label: "Uppercase & lowercase letter",
      passed: rules.hasUpperAndLower,
    },
    { key: "hasNumber", label: "Number (0–9)", passed: rules.hasNumber },
    {
      key: "hasSpecial",
      label: "Special character (@#$!%&*)",
      passed: rules.hasSpecial,
    },
    { key: "noWhitespace", label: "No leading/trailing spaces", passed: rules.noWhitespace },
  ];

  return (
    <div className="password-checklist" aria-live="polite">
      <p className="password-helper-hint">
        Format: 8+ chars with uppercase, lowercase, number, and symbol like{" "}
        <code>Lendly@2026</code>
      </p>
      <ul className="password-checklist-grid">
        {items.map((item) => (
          <li
            key={item.key}
            className={`password-check-item${item.passed ? " is-passed" : ""}`}
          >
            <span className="password-check-dot" aria-hidden="true">
              {item.passed ? <IconCheck size={10} /> : null}
            </span>
            <span>{item.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default PasswordStrengthChecklist;
