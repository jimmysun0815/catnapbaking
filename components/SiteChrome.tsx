"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Menu, UserRound, X } from "lucide-react";
import { BrandLockup } from "./BrandMark";
import { content } from "@/lib/content";
import { CONTACT_EMAIL } from "@/lib/contact-email";
import type { Locale } from "@/lib/types";

const ZH_NAV = [
  { href: "#why", label: "为什么不太甜" },
  { href: "#lineup", label: "本期口味" },
  { href: "#ritual", label: "我们的方式" },
  { href: "#pickup", label: "取货方式" },
];
const EN_NAV = [
  { href: "#why", label: "Why not too sweet" },
  { href: "#lineup", label: "This bake" },
  { href: "#ritual", label: "Our way" },
  { href: "#pickup", label: "Pickup" },
];

// 预热期只留讲产品的锚点，口味和取货都还没定
const ZH_NAV_TEASER = [
  { href: "#why", label: "为什么不太甜" },
  { href: "#ritual", label: "我们的方式" },
  { href: "#notify", label: "开业通知" },
];
const EN_NAV_TEASER = [
  { href: "#why", label: "Why not too sweet" },
  { href: "#ritual", label: "Our way" },
  { href: "#notify", label: "Get notified" },
];

export type NavUser = { name: string | null; email: string; isAdmin: boolean } | null;

export function Header({
  locale, anchors = false, user = null, isTeaser,
}: { locale: Locale; anchors?: boolean; user?: NavUser; isTeaser: boolean }) {
  const [open, setOpen] = useState(false);
  const zh = locale === "zh";
  const t = content(locale);
  const other: Locale = zh ? "en" : "zh";
  const links = isTeaser ? (zh ? ZH_NAV_TEASER : EN_NAV_TEASER) : (zh ? ZH_NAV : EN_NAV);

  return (
    <>
      {/* 页脚「回到顶部」的锚点。不能挂在 header 上：header 是 sticky，
          永远停在视口顶部，跳转到它等于原地不动。 */}
      <span id="top" className="top-anchor" aria-hidden="true" />
    <header className="nav zh-nav">
      <BrandLockup locale={locale} tone="cream" />

      <nav className={open ? "mobile-open" : ""}>
        {links.map((l) => (
          <Link
            key={l.href}
            href={anchors ? l.href : `/${locale}${l.href}`}
            onClick={() => setOpen(false)}
          >
            {l.label}
          </Link>
        ))}
        {/* 桌面端导航只放 4 个章节锚点，多了会挤爆；这两项收进移动菜单和页脚 */}
        <Link href={`/${locale}/faq`} className="nav-extra" onClick={() => setOpen(false)}>{t.nav.faq}</Link>
        {!isTeaser && (
          <Link href={`/${locale}/account`} className="nav-extra" onClick={() => setOpen(false)}>{t.nav.account}</Link>
        )}
        {/* 手机顶栏放不下登录和语言切换（会挤成竖排、把菜单按钮顶出屏幕），窄屏时收进菜单 */}
        {!isTeaser && !user && (
          <Link href={`/${locale}/login`} className="nav-narrow" onClick={() => setOpen(false)}>{t.nav.login}</Link>
        )}
        {!isTeaser && user && (
          <form action="/auth/signout" method="post" className="nav-narrow">
            <button type="submit" className="nav-menu-signout">{zh ? "退出登录" : "Sign out"}</button>
          </form>
        )}
        <Link href={`/${other}`} className="nav-narrow" onClick={() => setOpen(false)}>{zh ? "English" : "中文"}</Link>
      </nav>

      <div className="nav-actions">
        {isTeaser ? null : user ? (
          <div className="nav-user">
            {/* 原来只显示名字，看不出点了是去订单页。直接写「我的订单」，鼠标停留时显示登录的邮箱 */}
            <Link href={`/${locale}/account`} title={user.email}>{t.nav.account}</Link>
            <form action="/auth/signout" method="post">
              <button type="submit" className="nav-signout">{zh ? "退出" : "Sign out"}</button>
            </form>
          </div>
        ) : (
          <Link href={`/${locale}/login`} className="nav-user-link">{t.nav.login}</Link>
        )}

        <div className="language-toggle" role="group" aria-label="Language">
          <Link href={`/${locale}`} className="active" aria-current="true">{zh ? "中文" : "EN"}</Link>
          <span>/</span>
          <Link href={`/${other}`}>{zh ? "EN" : "中文"}</Link>
        </div>

        {isTeaser ? (
          <a href="#notify" className="order-button">
            {zh ? "订阅开业通知" : "Get notified"}
            <ArrowUpRight size={16} strokeWidth={1.8} />
          </a>
        ) : (
          <Link href={`/${locale}/order`} className="order-button">
            {/* 手机顶栏放不下长文字：会把菜单按钮挤出屏幕。窄屏换成短的 */}
            <span className="order-label-full">{zh ? "预订本周曲奇" : "Reserve this week's cookies"}</span>
            <span className="order-label-short">{zh ? "预订" : "Order"}</span>
            <ArrowUpRight size={16} strokeWidth={1.8} />
          </Link>
        )}

        {!isTeaser && user && (
          <Link href={`/${locale}/account`} className="nav-account-icon" aria-label={t.nav.account} title={t.nav.account}>
            <UserRound size={20} strokeWidth={1.8} />
          </Link>
        )}

        <button className="menu-button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          aria-label={open ? (zh ? "关闭菜单" : "Close menu") : (zh ? "打开菜单" : "Open menu")}>
          {open ? <X size={21} /> : <Menu size={21} />}
        </button>
      </div>
    </header>
    </>
  );
}

export function Footer({ locale, isTeaser }: { locale: Locale; isTeaser: boolean }) {
  const zh = locale === "zh";
  const t = content(locale);
  return (
    <footer className="footer zh-footer">
      <BrandLockup locale={locale} tone="cream" />
      <span>{t.footer.company} · {t.footer.location}</span>
      <Link href={`/${locale}/faq`}>{t.nav.faq}</Link>
      {!isTeaser && <Link href={`/${locale}/account`}>{t.nav.account}</Link>}
      <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
      <Link href={`/${locale}/privacy`}>{zh ? "隐私政策" : "Privacy"}</Link>
      <Link href={`/${locale}/terms`}>{zh ? "服务条款" : "Terms"}</Link>
      <span>{t.footer.nutritionNote}</span>
      <a href="#top" className="back-top">{zh ? "回到顶部 ↑" : "Back to top ↑"}</a>
    </footer>
  );
}
