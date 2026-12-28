import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { getMyNote, saveMyNote } from "@/lib/atlas.functions";
import { useAtlas } from "@/lib/atlas-state";
import { useI18n } from "@/lib/i18n";
import { langSearch } from "@/lib/site";

export function ContestNote({ slug }: { slug: string }) {
  const { lang, t } = useI18n();
  const { authPending, signedIn, ready } = useAtlas();
  const [body, setBody] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hint, setHint] = useState("");

  useEffect(() => {
    if (authPending || !signedIn || !ready) return;
    let cancel = false;
    setLoaded(false);
    getMyNote({ data: slug })
      .then((note) => {
        if (cancel) return;
        setBody(note.body);
        setLoaded(true);
      })
      .catch(() => {
        if (!cancel) setLoaded(true);
      });
    return () => {
      cancel = true;
    };
  }, [authPending, ready, signedIn, slug]);

  if (authPending || (signedIn && !ready)) {
    return <div className="h-28 animate-pulse rounded-card border border-fg/10 bg-surface" />;
  }

  if (!signedIn) {
    return (
      <p className="text-sm text-muted">
        <Link to="/login" search={langSearch(lang)} className="font-medium text-accent">
          {t.signIn}
        </Link>
        {t.noteLocked}
      </p>
    );
  }

  return (
    <form
      className="rounded-card border border-fg/10 bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setSaving(true);
        setHint("");
        void saveMyNote({ data: { slug, body } })
          .then((saved) => {
            setBody(saved.body);
            setHint(t.noteSaved);
          })
          .catch(() => setHint(t.actionFailed))
          .finally(() => setSaving(false));
      }}
    >
      <label className="block text-sm font-medium" htmlFor={`note-${slug}`}>
        {t.noteTitle}
      </label>
      <textarea
        id={`note-${slug}`}
        value={body}
        disabled={!loaded || saving}
        maxLength={500}
        onChange={(event) => setBody(event.target.value)}
        placeholder={t.notePlaceholder}
        className="mt-2 min-h-28 w-full rounded-lg border border-fg/15 bg-bg px-3 py-2 text-base text-fg placeholder:text-muted"
      />
      <div className="mt-3 flex items-center gap-3">
        <button type="submit" disabled={!loaded || saving} className="h-11 rounded-lg bg-accent px-4 text-sm font-medium text-bg disabled:opacity-60">
          {saving ? t.working : t.noteSave}
        </button>
        {hint ? <p className="text-sm text-muted">{hint}</p> : null}
      </div>
    </form>
  );
}
