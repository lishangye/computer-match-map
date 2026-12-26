import { Bookmark } from "lucide-react";
import { useAtlas } from "@/lib/atlas-state";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/cn";

export function FavoriteButton({ slug }: { slug: string }) {
  const { t } = useI18n();
  const { authPending, ready, slugs, toggle } = useAtlas();
  const saved = slugs.includes(slug);

  if (authPending || !ready) {
    return <span className="inline-flex h-11 w-24 animate-pulse rounded-lg bg-fg/10" aria-hidden="true" />;
  }

  return (
    <button
      type="button"
      data-slug={slug}
      onClick={() => toggle(slug)}
      className={cn(
        "inline-flex h-11 items-center gap-2 rounded-lg border px-4 text-sm font-medium",
        saved ? "border-accent bg-accent text-bg" : "border-fg/15 text-fg",
      )}
      aria-pressed={saved}
    >
      <Bookmark className="size-4" fill={saved ? "currentColor" : "none"} />
      {saved ? t.saved : t.save}
    </button>
  );
}
