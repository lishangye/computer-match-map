import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { Audience, Category, Lang } from "@/data/types";
import { AUDIENCES, CATEGORIES, CATEGORY_LABEL_KEYS } from "@/data/enums";
import { submitContest } from "@/lib/submission.functions";
import { langOf, seoHead } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/submit")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "en" || search.lang === "zh" ? search.lang : undefined,
  }),
  loader: seoOriginLoader,
  head: ({ match, loaderData }) =>
    seoHead({
      page: "submit",
      lang: langOf(match.search),
      path: "/submit",
      origin: loaderData?.origin,
    }),
  component: SubmitPage,
});

const emptyForm = {
  name_zh: "",
  name_en: "",
  official_url: "",
  category: "online" as Category,
  audience: "open" as Audience,
  registration_start: "",
  registration_end: "",
  contest_start: "",
  contest_end: "",
  summary_zh: "",
  summary_en: "",
  source_url: "",
  contact: "",
};

const inputClass = "mt-1 h-11 w-full rounded-lg border border-fg/15 bg-bg px-3 text-base text-fg";

function SubmitPage() {
  const { lang, t } = useI18n();
  const [form, setForm] = useState(emptyForm);
  const send = useMutation({
    mutationFn: () => submitContest({ data: form }),
  });

  if (send.isSuccess) {
    return (
      <div
        role="status"
        data-testid="submission-sent"
        className="max-w-2xl space-y-3 rounded-card border border-fg/10 bg-surface p-6"
      >
        <h1 className="text-2xl font-semibold">{t.submitSent}</h1>
        <p className="text-sm leading-relaxed text-muted">{t.submitSentBody}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="h-11 rounded-lg border border-fg/15 px-3 text-sm"
            onClick={() => {
              setForm(emptyForm);
              send.reset();
            }}
          >
            {t.submitButton}
          </button>
          <Link
            to="/contest"
            search={{ lang }}
            className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3 text-sm"
          >
            {t.navContests}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t.submitTitle}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">{t.submitLead}</p>
      </div>

      <form
        data-testid="submission-form"
        className="space-y-4 rounded-card border border-fg/10 bg-surface p-5"
        onSubmit={(event) => {
          event.preventDefault();
          send.mutate();
        }}
      >
        <p className="text-xs text-muted">{t.submitRequiredHint}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t.submitNameZh} *</span>
            <input
              name="name_zh"
              value={form.name_zh}
              onChange={(event) => setForm({ ...form, name_zh: event.target.value })}
              required
              maxLength={200}
              className={inputClass}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t.submitNameEn} *</span>
            <input
              name="name_en"
              value={form.name_en}
              onChange={(event) => setForm({ ...form, name_en: event.target.value })}
              required
              maxLength={200}
              className={inputClass}
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">{t.submitOfficialUrl} *</span>
            <input
              name="official_url"
              type="url"
              value={form.official_url}
              onChange={(event) => setForm({ ...form, official_url: event.target.value })}
              required
              maxLength={500}
              placeholder="https://"
              className={inputClass}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t.submitCategory} *</span>
            <select
              name="category"
              value={form.category}
              onChange={(event) => setForm({ ...form, category: event.target.value as Category })}
              className={inputClass}
            >
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {t[CATEGORY_LABEL_KEYS[category]]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t.submitAudience} *</span>
            <select
              name="audience"
              value={form.audience}
              onChange={(event) => setForm({ ...form, audience: event.target.value as Audience })}
              className={inputClass}
            >
              {AUDIENCES.map((audience) => (
                <option key={audience} value={audience}>
                  {audience === "middle" ? t.audMiddle : audience === "college" ? t.audCollege : t.audOpen}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t.submitRegStart}</span>
            <input
              name="registration_start"
              type="date"
              value={form.registration_start}
              onChange={(event) => setForm({ ...form, registration_start: event.target.value })}
              className={inputClass}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t.submitRegEnd}</span>
            <input
              name="registration_end"
              type="date"
              value={form.registration_end}
              onChange={(event) => setForm({ ...form, registration_end: event.target.value })}
              className={inputClass}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t.submitContestStart}</span>
            <input
              name="contest_start"
              type="date"
              value={form.contest_start}
              onChange={(event) => setForm({ ...form, contest_start: event.target.value })}
              className={inputClass}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t.submitContestEnd}</span>
            <input
              name="contest_end"
              type="date"
              value={form.contest_end}
              onChange={(event) => setForm({ ...form, contest_end: event.target.value })}
              className={inputClass}
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">{t.submitSummaryZh} *</span>
            <textarea
              name="summary_zh"
              value={form.summary_zh}
              onChange={(event) => setForm({ ...form, summary_zh: event.target.value })}
              rows={3}
              maxLength={4000}
              className="w-full rounded-lg border border-fg/15 bg-bg p-3 text-base text-fg"
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">{t.submitSummaryEn}</span>
            <textarea
              name="summary_en"
              value={form.summary_en}
              onChange={(event) => setForm({ ...form, summary_en: event.target.value })}
              rows={3}
              maxLength={4000}
              className="w-full rounded-lg border border-fg/15 bg-bg p-3 text-base text-fg"
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">{t.submitSourceUrl} *</span>
            <input
              name="source_url"
              type="url"
              value={form.source_url}
              onChange={(event) => setForm({ ...form, source_url: event.target.value })}
              required
              maxLength={500}
              placeholder="https://"
              className={inputClass}
            />
            <span className="mt-1 block text-xs text-muted">{t.submitSourceHint}</span>
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">{t.submitContact}</span>
            <input
              name="contact"
              value={form.contact}
              onChange={(event) => setForm({ ...form, contact: event.target.value })}
              placeholder={t.submitContactHint}
              maxLength={200}
              className={inputClass}
            />
          </label>
        </div>

        {send.isError ? (
          <p role="alert" className="text-sm text-accent">
            {t.submitFailed}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={send.isPending}
          className="h-11 w-full rounded-lg bg-accent text-sm font-medium text-bg disabled:opacity-60"
        >
          {send.isPending ? t.submitWorking : t.submitButton}
        </button>
      </form>
    </div>
  );
}
