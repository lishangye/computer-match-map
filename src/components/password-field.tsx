import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { evaluatePasswordPolicy, type PasswordPolicyResult } from "@/lib/auth/security";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";

/**
 * Accessible password field with a 44px show/hide toggle. Used on /login,
 * /reset-password and /account so every credential form behaves the same.
 */
export function PasswordInput({
  label,
  value,
  onChange,
  autoComplete,
  name,
  required = true,
  placeholder,
  id,
  minLength,
  inputTestId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  name?: string;
  required?: boolean;
  placeholder?: string;
  id?: string;
  minLength?: number;
  inputTestId?: string;
}) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  return (
    <label className="block text-xs font-medium text-muted" htmlFor={id}>
      {label}
      <span className="relative mt-1 block">
        <input
          id={id}
          name={name}
          required={required}
          minLength={minLength}
          type={visible ? "text" : "password"}
          value={value}
          autoComplete={autoComplete}
          placeholder={placeholder}
          data-testid={inputTestId}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 pr-12 text-base text-fg placeholder:text-muted/70 focus:border-accent/60"
        />
        <button
          type="button"
          aria-label={visible ? t.hidePassword : t.showPassword}
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
          className="absolute right-0 top-0 inline-flex size-11 items-center justify-center rounded-lg text-muted hover:text-fg"
        >
          {visible ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
        </button>
      </span>
    </label>
  );
}

const STRENGTH_KEYS = [
  "strengthTooWeak",
  "strengthWeak",
  "strengthFair",
  "strengthGood",
  "strengthStrong",
] as const;

const STRENGTH_BAR = ["bg-rose-500", "bg-rose-400", "bg-amber-400", "bg-lime-400", "bg-emerald-400"];

function strengthLabelKey(score: number) {
  return STRENGTH_KEYS[Math.max(0, Math.min(4, Math.round(score)))];
}

/**
 * Live 0–4 strength meter plus per-rule checklist. All rules come from the same
 * pure `evaluatePasswordPolicy()` the server guard enforces.
 */
export function PasswordChecklist({
  password,
  email,
  result,
}: {
  password: string;
  email?: string;
  result?: PasswordPolicyResult;
}) {
  const { t } = useI18n();
  const evaluated = result ?? evaluatePasswordPolicy(password, email);
  const score = evaluated.score;
  const label = t[strengthLabelKey(score)];
  const checks = [
    { ok: evaluated.checks.minLength, label: t.checkMinLength },
    { ok: evaluated.checks.hasLetter, label: t.checkLetter },
    { ok: evaluated.checks.hasNumber, label: t.checkNumber },
    { ok: evaluated.checks.hasMixedOrSymbol, label: t.checkMixedOrSymbol },
    { ok: evaluated.checks.notCommon, label: t.checkNotCommon },
  ];
  return (
    <div data-testid="password-strength" data-score={score} className="space-y-2 rounded-lg border border-fg/10 bg-bg/60 p-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-muted">{t.passwordStrengthLabel}</span>
        <span data-testid="password-strength-label" className="font-medium text-fg">
          {label}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1" aria-hidden="true">
        {[0, 1, 2, 3].map((index) => (
          <span
            key={index}
            className={cn(
              "h-1.5 rounded-full transition-colors",
              index < score ? STRENGTH_BAR[score] : "bg-fg/10",
            )}
          />
        ))}
      </div>
      <ul className="grid gap-1 text-xs sm:grid-cols-2">
        {checks.map((check) => (
          <li
            key={check.label}
            data-ok={check.ok}
            className={cn("flex items-start gap-1.5", check.ok ? "text-emerald-300" : "text-muted")}
          >
            <span aria-hidden="true" className="mt-0.5 inline-block size-3.5 shrink-0 text-center leading-3">
              {check.ok ? "✓" : "·"}
            </span>
            <span>{check.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
