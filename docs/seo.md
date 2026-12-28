# SEO, bilingual URLs and collection topics / SEO、双语 URL 与专题页

This document describes the bilingual technical-SEO setup added for
`https://atlas.ztyrlsy.site`, how to verify it repeatably, and how to roll it
back. / 本文说明 `https://atlas.ztyrlsy.site` 的双语技术 SEO 方案、可重复验证方法与回滚方式。

## URL and canonical model / URL 与规范链接

| Language | Canonical URL | Notes |
| --- | --- | --- |
| English (default) | `https://atlas.ztyrlsy.site/contest` | Bare path, no `?lang=en` |
| Chinese | `https://atlas.ztyrlsy.site/contest?lang=zh` | Self-referencing canonical with `?lang=zh` |

- English is the default language and the bare path is its canonical URL.
- Chinese uses the existing `?lang=zh` query URL. Its `rel="canonical"` now
  points to itself (`?lang=zh`) instead of the English page.
- Every indexable page emits all three alternates on both language versions:
  `hreflang="zh-CN"` → Chinese URL, `hreflang="en"` → bare English URL,
  `hreflang="x-default"` → bare English URL.
- Existing share links such as `/contest/lanqiao?lang=zh` and `/?lang=zh`
  continue to work and are now self-canonical. `?lang=en` is treated as a
  duplicate of the bare English URL and is redirected to it by the router.
- Filters, sort orders and tracking parameters (`category`, `sort`, `year`,
  `utm_*`, `fbclid`, `gclid`, …) are views of the same document and never
  appear in `canonical`, `hreflang`, `og:url`, JSON-LD URLs or the sitemap.
  The sitemap only allows `?lang=zh` as a query parameter.
- The language shown in the first server-rendered paint is derived from the
  URL, not `localStorage`. Toggling language updates the URL (`?lang=zh` or the
  bare path), `<html lang>`, title, canonical, hreflang, Open Graph/Twitter
  tags and JSON-LD together.

## Head, social cards and structured data / 页头、分享卡片与结构化数据

Every public route has its own natural title and description in both languages,
`<html lang="zh-CN">` / `<html lang="en">`, `robots`, Open Graph
(`og:type`, `og:site_name`, `og:title`, `og:description`, `og:url`, `og:image`,
`og:image:width`, `og:image:height`, `og:image:alt`, `og:locale`,
`og:locale:alternate`) and Twitter (`twitter:card`, `twitter:title`,
`twitter:description`, `twitter:image`, `twitter:image:alt`). The preview image
is the existing 1200×630 `public/og.jpg` served at `/og.jpg`.

Structured data uses the page's language-specific canonical URLs everywhere:

- Home `/`: `WebSite` + `WebPage` (`websiteJsonLd`), with a safe
  `SearchAction` template.
- Directory `/contest`, calendar `/calendar`, the five editorial collections
  and the new category/year topics: `CollectionPage` + `ItemList` +
  `BreadcrumbList`.
- Contest detail `/contest/:slug`: `WebPage` + `BreadcrumbList`, plus **one
  `Event` only when the page has exactly one unique, applicable, currently
  relevant dated contest phase**. Multi-round or multi-site series (two or more
  dated `prelim`/`regional`/`final`/`contest` phases, e.g. Lanqiao or ICPC
  regional series) keep the visible schedule, `WebPage` and `BreadcrumbList`
  but emit no `Event`, because independent events must not share one detail
  URL. A single dated contest phase that has already ended is also omitted
  rather than labelled as scheduled; no non-standard status values are emitted
  (`EventStatusType` only allows `EventScheduled` here, never a fabricated
  completion value). Registration and workshop nodes, periodic series,
  undated/invalid phases, multi-month regional season windows and same-day
  reversed clock times (for example 14:00 → 09:00) are not Event occurrences.
  A same-day start time without an end time omits `endDate` instead of
  producing an earlier date-only end. No location, virtual location URL,
  price, free-entry or rich-result claim is invented; `eventAttendanceMode`
  follows the catalog's real online/onsite/hybrid field and valid explicit
  clock times use `+08:00` (Asia/Shanghai). Visible timelines always keep
  every real phase regardless of Event eligibility.
- Other public pages (archive, sources, about, submit, teams) emit
  `WebPage` + `BreadcrumbList`.
- Visible breadcrumb navigation is shown on the list, detail, collection,
  topic, calendar, archive, sources, about, submit and teams pages.
- JSON-LD is serialized with `<`, `>`, `&`, U+2028 and U+2029 escaped so catalog
  text can never close the script element or inject markup.

### Search Console verification / 站长工具验证

The URL-prefix property `https://atlas.ztyrlsy.site/` is verified with the
public HTML meta tag on the home route only, rendered in SSR HTML for both `/`
and `/?lang=zh`:

```html
<meta name="google-site-verification" content="485HL1yNWUFaMB10KULZ2o8w4y8jVtviQRqeGZ4LeiY" />
```

It is not injected by client JavaScript and no other verification markers or
analytics scripts were added. The head-only rule is covered by the SEO
regression suite; `npm run seo:verify-build` checks that the marker survives in
the production build output.

## Editorial collections and new topics / 专题页

The existing five collections remain:

`/closing-soon`, `/ai`, `/cash-prizes`, `/online`, `/open-to-all`.

Each now includes the shared guide block (who it is for, how dates are read,
rules/format, selection advice), breadcrumbs and previous/next + cross-topic
navigation. An existing collection with no matching public contests stays
reachable, shows its honest empty state, is `noindex, follow` and is omitted
from the sitemap; it becomes indexable and listed again automatically when real
contests match.

New data-driven topics, generated only when the live public catalog contains
real contests:

- Type topics: `/category/oi`, `/category/algorithm`, `/category/ctf`,
  `/category/systems`, `/category/dev`, `/category/online`.
  `/category/ai` is deliberately **not** generated so there is no duplicate AI
  topic; AI uses `/ai`.
- Year topics: `/year/2026`, `/year/2027`, … only for calendar years present in
  active, dated, non-periodic public phases. There is no infinite year
  generator; unknown/empty years return 404.
- Empty category/year topics return 404 rather than an empty template page.
- New topics are linked from the `/contest` directory (category and year chips),
  the `/calendar` year links, and each topic page's previous/next and
  cross-topic navigation, so they are crawlable from existing pages without
  relying only on the sitemap.

All topic lists use the same public visibility rules as the rest of the site:
hidden and ended contests are excluded.

## Failure vs true empty / 加载异常与真实空态

Public data reads are classified explicitly instead of turning a transient
failure into a 404 or an empty `noindex` page:

- **True empty catalog**: an existing collection with no matching contests
  stays 200 with its honest empty state, is `noindex, follow` and is omitted
  from `/sitemap.xml`; a data-driven category/year topic with no real contests
  returns 404; the sitemap still returns 200 with only the valid static pages.
- **Data-source failure**: `loadPublicDataOrThrow()` wraps public readers on the
  category/year topics, the five collections, contest directory, calendar,
  archive, sources, teams and contest detail. A failure is logged server-side
  and reaches the safe `PublicDataErrorComponent` route boundary: the HTML
  routes return a retryable **500** (TanStack Start's route-error status) with
  `Cache-Control: no-store, max-age=0` and `Retry-After: 60`, showing localized
  English/Chinese "temporarily unavailable" copy and never the underlying SQL,
  hostname, stack or connection error. `/sitemap.xml` returns **503 Service
  Unavailable** with the same no-store/retry headers and a generic plain-text
  body. Invalid route parameters and invalid slugs are still validated before
  the data read and remain 404 even during an outage.
- The global default error boundary also no longer renders arbitrary
  `error.message` text, so unexpected SSR errors cannot leak internals.

## Sitemap, robots and noindex / 站点地图、robots 与 noindex

`/sitemap.xml` is generated from the live public catalog and emits **one
`<url>` entry per language for every canonical, indexable URL**:

- Both `https://atlas.ztyrlsy.site/path` and
  `https://atlas.ztyrlsy.site/path?lang=zh` are listed independently.
- Every entry contains `<link rel="alternate" hreflang="zh-CN|en|x-default">`
  including its own self-reference and the other language.
- XML and URL values are encoded/escaped; only `?lang=zh` is allowed as a
  query parameter. Filters, tracking parameters, `?lang=en` duplicates, admin,
  personal/account pages, auth pages, hidden/ended contests and empty
  collections/topics are excluded. `/archive` is retained for historical
  reference.
- `<lastmod>` is emitted only from reliable record timestamps
  (`updated_at` / `verified_at`, converted to the Asia/Shanghai calendar day).
  Pages with no reliable stamp omit `<lastmod>` rather than using today's date
  or the build time.

`/robots.txt` points to `https://atlas.ztyrlsy.site/sitemap.xml` (using the
request origin / `ATLAS_PUBLIC_ORIGIN`) and disallows admin, personal, auth and
API paths. Disallow is paired with real access control and SSR `noindex`
meta on `/saved`, `/account`, `/login`, `/forgot-password`,
`/reset-password`, `/admin`, `/admin-console/*`, 404/ended/hidden detail pages
and empty collections. Disallow is never used as a substitute for access
control.

### Submitting the sitemap / 提交站点地图

The owner has confirmed the Google Search Console **URL-prefix** property
`https://atlas.ztyrlsy.site/`. After deployment, verify the property using the
home-page meta tag above and submit:

```text
https://atlas.ztyrlsy.site/sitemap.xml
```

Technical indexability (200, canonical, hreflang, sitemap, JSON-LD, noindex
rules) is verified locally; actual indexing and reporting in Search Console
depend on Google crawling and are not guaranteed by these checks. No other
verification tag, analytics script or production data change is part of this
work.

## Repeatable verification / 可重复验证

No production database or writes are used. Local dev/preview uses the embedded
in-memory PGLite database seeded from `src/data/contests.ts`; E2E mutations stay
in that isolated process.

```bash
npm ci
npm run typecheck
npm test                       # unit/data/SEO/XML/topic tests (no server)
npm run lint
npm run build                  # default preset
npm run seo:verify-build       # home verification meta survives build output
NITRO_PRESET=node-server npm run build

# Against a running local server (no DATABASE_URL → isolated PGLite):
# The seo-failure group spawns the built .output/server/index.mjs on a free
# localhost port with an unreachable test DATABASE_URL; build node-server first.
npm run e2e                    # Playwright + HTTP regression suite
```

For the full E2E suites that exercise admin login, Agent API, password reset
and community flows, run a local server with test-only env values like CI
(`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL=http://127.0.0.1:8080`,
`ATLAS_PUBLIC_ORIGIN=http://127.0.0.1:8080`, `BOOTSTRAP_ADMIN_*`,
`ATLAS_AGENT_TOKEN`, `ATLAS_E2E_*`, and a local mail receiver). These are
throwaway CI values, never real production credentials.

The `seo` E2E group verifies, without production writes:

1. EN/ZH raw SSR head, html lang, self-canonical, hreflang pair, Open
   Graph/Twitter cards, reachable preview image, one tag per head identity and
   the home-only Search Console verification meta.
2. Canonicalization of filters/tracking/`?lang=en` and injection-safe
   canonical/alternate URLs.
3. XML-parseable sitemap with two language entries per canonical page, complete
   self/other/x-default links, URL/XML escaping, reliable `lastmod`, excluded
   private/hidden/ended/empty/parameter URLs, and HTTP 200 + self-canonical +
   matching hreflang + parseable on-origin JSON-LD for **every** sitemap `loc`.
4. Internal links on sitemap pages resolve and contain no `lang=en`, tracking
   or ended-contest links.
5. Empty existing collections are noindex/omitted from sitemap; new category and
   year topics are discoverable from `/contest` and `/calendar`, have guides,
   real contest lists and prev/next links; empty/unknown topics return 404.
6. Invalid, hidden and ended detail pages return 404/noindex with no leaked
   content or JSON-LD; private/admin/auth pages are noindex and robots.txt is
   still present.
7. Detail Event semantics in EN/ZH: multi-round/multi-site and an ended sole
   phase emit `WebPage` + `BreadcrumbList` without `Event`; a single active
   final emits exactly one `EventScheduled` Event whose URL is the page URL;
   no `EventCompleted`, location, offer or price fields; a temporary Agent API
   probe verifies same-day reversed clock times emit no Event. The probe is
   deleted in the same assertion.
8. Real browser checks: language toggle updates URL + head, client-side
   navigation keeps exactly one title/description/canonical/OG/Twitter/JSON-LD
   and removes home-only verification from other pages, plus desktop and 390px
   mobile overflow checks on directory/topic/detail pages.
9. The isolated `seo-failure` group spawns the built node-server on a free
   localhost port with an unreachable `DATABASE_URL` (never production data),
   then verifies category/year/collection/directory/calendar/archive/sources/
   teams/detail HTML returns a 5xx with `no-store`, `Retry-After`, localized
   generic copy and no internal markers; `/sitemap.xml` returns 503 with a
   generic body; invalid params still 404 and `/robots.txt` still 200. The
   child process is terminated in `finally`.

Unit coverage lives in `src/lib/seo.test.ts`, `src/lib/catalog-load.test.ts`,
`src/lib/site.test.ts`, `src/lib/sitemap.test.ts`, `src/lib/topics.test.ts` and
the existing dictionary parity tests.

## Build artefact check / 产物检查

`npm run seo:verify-build` scans build output directories (`.output`,
`.vercel`, `.nitro`, `dist`) for both the verification meta name and content
token and fails if they are missing. The rendered HTML check is part of E2E:
`GET /` and `GET /?lang=zh` must contain the exact meta tag once.

## Rollback / 回滚

This change has no database migration, contest-data edit, auth/proxy/Cloudflare
change or production write, so rollback is code-only:

1. Revert the feature branch commits (or revert the merge commit on `main`)
   and redeploy the previous build.
2. Re-run `npm ci && npm run typecheck && npm test && npm run lint && npm run build`.
3. Verify `/robots.txt` and `/sitemap.xml` return the previous expected output;
   the old `?lang=zh` share links remain valid either way.
4. If the sitemap changed substantially, resubmit
   `https://atlas.ztyrlsy.site/sitemap.xml` in Search Console after rollback.

## Known limits / 已知边界

- Technical indexability is not the same as actual indexing; Search Console
  submission and crawl timing belong to the owner.
- `lastmod` reflects stored `updated_at`/`verified_at` only; records without a
  stamp intentionally omit it.
- The local seed has fewer contests than the production database (for example
  no active AI contests), so some collection/topic pages are legitimately empty
  or omitted locally and become populated from real data on the deployed
  database without code changes.
- Event structured data intentionally omits address/virtual-location/offer
  fields because the catalog has no verified venue or streaming URL; pages may
  therefore not be eligible for Google Event rich results even when one valid
  Event is emitted. This is preferable to fabricating location or price data.
