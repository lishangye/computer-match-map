import { Link, createFileRoute } from "@tanstack/react-router";
import type { Lang } from "@/data/types";
import { useI18n } from "@/lib/i18n";
import { langOf, seoHead, webPageJsonLd } from "@/lib/seo";
import { seoOriginLoader } from "@/lib/seo-loader";
import { langSearch } from "@/lib/site";
import { Breadcrumbs } from "@/components/breadcrumb";
import { dictionary } from "@/i18n/dictionary";

export const Route = createFileRoute("/about")({
  validateSearch: (search: Record<string, unknown>): { lang?: Lang } => ({
    lang: search.lang === "zh" ? "zh" : undefined,
  }),
  loader: seoOriginLoader,
  head: ({ match, loaderData }) => {
    const lang = langOf(match.search);
    const origin = loaderData?.origin;
    const dict = dictionary[lang];
    return seoHead({
      page: "about",
      lang,
      path: "/about",
      origin,
      jsonLd: webPageJsonLd({
        lang,
        path: "/about",
        name: dict.seo.about.title,
        description: dict.seo.about.desc,
        origin,
        breadcrumbs: [
          { name: dict.navHome, path: "/" },
          { name: dict.navAbout, path: "/about" },
        ],
      }),
    });
  },
  component: AboutPage,
});

const sources = [
  ["NOI / CSP / NOIP", "https://www.noi.cn/"],
  ["ICPC", "https://icpc.global/"],
  ["ICPC 北京总部", "https://icpc.pku.edu.cn/"],
  ["CCPC", "https://ccpc.io/"],
  ["蓝桥杯", "https://dasai.lanqiao.cn/"],
  ["计算机设计大赛", "http://jsjds.blcu.edu.cn/"],
  ["C4", "http://www.c4best.cn/"],
  ["系统能力大赛", "https://cscc.educg.net/"],
  ["信息安全竞赛", "http://www.ciscn.cn/"],
  ["中国软件杯", "https://www.cnsoftbei.com/"],
  ["百度之星", "https://astar.baidu.com/"],
  ["Codeforces", "https://codeforces.com/contests"],
  ["AtCoder", "https://atcoder.jp/contests/"],
  ["洛谷", "https://www.luogu.com.cn/"],
  ["牛客", "https://ac.nowcoder.com/acm/contest/vip-index"],
  ["CTFtime", "https://ctftime.org/"],
  ["SuperMatch", "https://www.supermatch.fun/"],
];

function AboutPage() {
  const { lang, t } = useI18n();
  return (
    <div className="max-w-3xl space-y-8">
      <Breadcrumbs
        items={[
          { name: t.navHome, path: "/" },
          { name: t.navAbout },
        ]}
      />
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{t.aboutTitle}</h1>
        <p className="mt-3 text-base leading-relaxed text-muted">{t.aboutLead}</p>
      </div>
      <section>
        <h2 className="text-xl font-semibold">{t.statusTitle}</h2>
        <p className="mt-2 text-sm leading-relaxed text-fg">{t.statusBody}</p>
      </section>
      <section>
        <h2 className="text-xl font-semibold">{t.aboutCommunityTitle}</h2>
        <p className="mt-2 text-sm leading-relaxed text-fg">{t.aboutCommunityBody}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <Link
            to="/archive"
            search={langSearch(lang)}
            className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3"
          >
            {t.aboutArchiveLink}
          </Link>
          <Link
            to="/submit"
            search={langSearch(lang)}
            className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3"
          >
            {t.aboutSubmitLink}
          </Link>
          <a
            href="https://github.com/lishangye/computer-match-map"
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex h-11 items-center rounded-lg bg-accent px-3 font-medium text-bg"
          >
            {t.aboutGithubStar}
          </a>
        </div>
      </section>
      <section>
        <h2 className="text-xl font-semibold">{t.collectionsFooter}</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">{t.aboutCommunityBody}</p>
        <nav className="mt-3 flex flex-wrap gap-2 text-sm" aria-label={t.collectionsFooter}>
          <Link
            to="/closing-soon"
            search={langSearch(lang)}
            className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3"
          >
            {t.collectionClosingSoon}
          </Link>
          <Link
            to="/ai"
            search={langSearch(lang)}
            className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3"
          >
            {t.collectionAi}
          </Link>
          <Link
            to="/cash-prizes"
            search={langSearch(lang)}
            className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3"
          >
            {t.collectionCashPrizes}
          </Link>
          <Link
            to="/online"
            search={langSearch(lang)}
            className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3"
          >
            {t.collectionOnline}
          </Link>
          <Link
            to="/open-to-all"
            search={langSearch(lang)}
            className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3"
          >
            {t.collectionOpenToAll}
          </Link>
          <Link
            to="/sources"
            search={langSearch(lang)}
            className="inline-flex h-11 items-center rounded-lg border border-fg/15 px-3"
          >
            {t.navSources}
          </Link>
        </nav>
      </section>
      <section>
        <h2 className="text-xl font-semibold">{t.sourcesTitle}</h2>
        <ul className="mt-3 divide-y divide-fg/10 rounded-card border border-fg/10 bg-surface">
          {sources.map(([name, href]) => (
            <li key={href} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span>{name}</span>
              <a href={href} target="_blank" rel="noreferrer noopener" className="shrink-0 text-accent">
                {t.official}
              </a>
            </li>
          ))}
        </ul>
      </section>
      <p className="text-sm leading-relaxed text-muted">{t.disclaimer}</p>
    </div>
  );
}
