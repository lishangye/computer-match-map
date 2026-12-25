import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { submitFeedback } from "@/lib/reminders.functions";
import {
  feedbackKindLabel,
  feedbackOnContestSuffix,
  type FeedbackKind,
} from "@/lib/feedback";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";

/**
 * The correction channel.
 *
 * 18 contests and 36 phases are typed by hand from official sites. Before this,
 * a reader who spotted a wrong date had exactly two options — do nothing, or
 * already know the right answer and email the operator privately — and both lose
 * the correction. The catalog then decays silently, with nothing distinguishing
 * an old date from an abandoned one.
 *
 * Open to anonymous readers on purpose. Requiring an account to report a typo is
 * the fastest way to not get reports; the cost is spam, which the rate limiter
 * handles.
 */
export function FeedbackForm({
  contestSlug,
  defaultKind = "correction",
  className,
}: {
  /** Set when the form sits on a contest page, so the report is pre-attached. */
  contestSlug?: string;
  defaultKind?: FeedbackKind;
  className?: string;
}) {
  const { lang, t } = useI18n();
  const [body, setBody] = useState("");
  const [contact, setContact] = useState("");
  const [kind, setKind] = useState<FeedbackKind>(defaultKind);

  const send = useMutation({
    mutationFn: () => submitFeedback({ data: { kind, contestSlug: contestSlug ?? "", body, contact } }),
  });

  if (send.isSuccess) {
    return (
      <div
        role="status"
        data-testid="feedback-sent"
        className={cn("rounded-card border border-fg/10 bg-surface p-4 text-sm", className)}
      >
        <p className="font-medium">{t.feedbackSent}</p>
        <button
          type="button"
          className="mt-2 cursor-pointer text-sm text-accent underline-offset-4 hover:underline"
          onClick={() => {
            setBody("");
            setContact("");
            send.reset();
          }}
        >
          {t.feedbackSubmit}
        </button>
      </div>
    );
  }

  return (
    <form
      data-testid="feedback-form"
      className={cn("space-y-3 rounded-card border border-fg/10 bg-surface p-4", className)}
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate();
      }}
    >
      <div>
        <h2 className="text-lg font-semibold">{contestSlug ? t.feedbackWrongDate : t.feedbackTitle}</h2>
        <p className="mt-1 text-sm text-muted">{t.feedbackBody}</p>
      </div>

      <label className="block text-sm">
        <span className="mb-1 block font-medium">{t.feedbackKind}</span>
        <select
          name="feedbackKind"
          value={kind}
          onChange={(event) => setKind(event.target.value as FeedbackKind)}
          className="h-11 w-full rounded-lg border border-fg/15 bg-surface px-3"
        >
          {(["correction", "question", "bug", "other"] as const).map((value) => (
            <option key={value} value={value}>
              {feedbackKindLabel(value, lang)}
            </option>
          ))}
        </select>
      </label>

      <label className="block text-sm">
        <span className="mb-1 block font-medium">
          {t.feedbackBody}
          {contestSlug ? (
            <span className="font-normal text-muted">{feedbackOnContestSuffix(lang, t.feedbackOnContest)}</span>
          ) : null}
        </span>
        <textarea
          name="feedbackBody"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={4}
          required
          minLength={10}
          placeholder={t.feedbackBodyPlaceholder}
          className="w-full rounded-lg border border-fg/15 bg-surface p-3"
        />
      </label>

      <label className="block text-sm">
        <span className="mb-1 block font-medium">{t.feedbackContact}</span>
        <input
          name="feedbackContact"
          value={contact}
          onChange={(event) => setContact(event.target.value)}
          placeholder={t.feedbackContactHint}
          className="h-11 w-full rounded-lg border border-fg/15 bg-surface px-3"
        />
      </label>

      {send.isError ? (
        <p role="alert" className="text-sm text-accent">
          {t.feedbackSendFailed}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={send.isPending}
        className="h-11 w-full rounded-lg bg-accent text-sm font-medium text-bg disabled:opacity-60"
      >
        {send.isPending ? t.working : t.feedbackSubmit}
      </button>
    </form>
  );
}
