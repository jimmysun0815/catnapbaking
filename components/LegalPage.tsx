import Link from "next/link";
import { PageShell } from "@/components/PageShell";
import { getSessionUser } from "@/lib/supabase/server";
import { LEGAL, UPDATED } from "@/lib/legal";
import type { Locale } from "@/lib/types";

/**
 * 隐私政策和服务条款共用的页面。
 * 预热期也照常可以打开：Google 品牌验证会来抓隐私政策页。
 */
export async function LegalPage({ locale, doc }: { locale: Locale; doc: "privacy" | "terms" }) {
  const zh = locale === "zh";
  const d = LEGAL[doc][locale];
  const other = doc === "privacy" ? "terms" : "privacy";
  const user = await getSessionUser();

  return (
    <PageShell locale={locale} user={user ? { name: user.name, email: user.email, isAdmin: user.isAdmin } : null}>
      <article className="page-shell legal">
        <div className="page-head">
          <div>
            <div className="section-index">{d.eyebrow}</div>
            <h1>{d.title}</h1>
          </div>
        </div>
        <p className="legal-updated">
          {zh ? "最近更新：" : "Last updated: "}{UPDATED[locale]}
          {" · "}
          <Link href={`/${zh ? "en" : "zh"}/${doc}`}>{zh ? "English" : "中文"}</Link>
        </p>
        <p className="legal-intro">{d.intro}</p>

        {d.sections.map((s, i) => {
          return (
            <section key={s.h} className="legal-section">
              <h2><span>{String(i + 1).padStart(2, "0")}</span>{s.h}</h2>
              {/* 以「· 」开头的段落连成一个列表，其余照常是段落，保持原来的先后顺序 */}
              {s.p.map((para, n) => {
                if (!para.startsWith("· ")) return <p key={n}>{para}</p>;
                if (n > 0 && s.p[n - 1].startsWith("· ")) return null;
                const run: string[] = [];
                for (let k = n; k < s.p.length && s.p[k].startsWith("· "); k++) run.push(s.p[k].slice(2));
                return <ul key={n}>{run.map((li) => <li key={li}>{li}</li>)}</ul>;
              })}
            </section>
          );
        })}

        <p className="legal-foot">
          <Link href={`/${locale}/${other}`}>
            {other === "terms" ? (zh ? "服务条款 →" : "Terms of Service →") : (zh ? "隐私政策 →" : "Privacy Policy →")}
          </Link>
        </p>
      </article>
    </PageShell>
  );
}
