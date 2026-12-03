import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { LEGAL } from "@/lib/legal";
import type { Locale } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const d = LEGAL.privacy[locale === "en" ? "en" : "zh"];
  return { title: `${d.title} · ${locale === "en" ? "Cat Nap Baking" : "不太甜研究所"}` };
}

export default async function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return <LegalPage locale={locale as Locale} doc="privacy" />;
}
