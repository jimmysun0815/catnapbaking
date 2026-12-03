"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 用 Google 官方按钮登录，拿到 Google 的身份凭证（ID token）后交给 Supabase 验证。
 *
 * 和原来的跳转式登录（signInWithOAuth）相比，Google 的弹窗是从我们自己的域名发起的，
 * 不再经过 xxx.supabase.co 跳转，所以弹窗里显示的是我们的名字和域名。
 *
 * 防重放：生成一个随机数，SHA-256 后的十六进制交给 Google（会写进凭证里），
 * 原值交给 Supabase，由 Supabase 自己哈希后比对。
 *
 * 没配 NEXT_PUBLIC_GOOGLE_CLIENT_ID，或者 Google 的脚本加载不出来（网络、广告拦截插件），
 * 就显示 fallback —— 也就是原来的跳转式登录按钮，保证任何时候都能用 Google 登录。
 */

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const SCRIPT_SRC = "https://accounts.google.com/gsi/client";

type GoogleId = {
  initialize: (o: Record<string, unknown>) => void;
  renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
};
declare global {
  interface Window { google?: { accounts?: { id?: GoogleId } } }
}

async function makeNonce(): Promise<[raw: string, hashed: string]> {
  const raw = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return [raw, hashed];
}

/** 同一页面只插一次脚本 */
function loadScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    const s = existing ?? document.createElement("script");
    s.addEventListener("load", () => resolve());
    s.addEventListener("error", () => reject(new Error("gsi script failed")));
    if (!existing) {
      s.src = SCRIPT_SRC;
      s.async = true;
      document.head.appendChild(s);
    }
  });
}

export function GoogleSignIn({
  supabase, locale, theme, onSignedIn, onError, fallback,
}: {
  supabase: SupabaseClient | null;
  locale: "zh" | "en";
  theme: "light" | "dark";
  /** 登录成功后做什么（通常是跳回 next） */
  onSignedIn: () => void;
  onError: (message: string) => void;
  /** 用不了 Google 官方按钮时显示的东西 */
  fallback: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"loading" | "ready" | "fallback">(
    CLIENT_ID && supabase ? "loading" : "fallback"
  );

  useEffect(() => {
    if (!CLIENT_ID || !supabase) return;
    let cancelled = false;
    // 脚本 8 秒还没好（被拦截、网络差），换回跳转式按钮
    const timer = setTimeout(() => { if (!cancelled) setMode((m) => (m === "loading" ? "fallback" : m)); }, 8000);

    (async () => {
      try {
        const [[raw, hashed]] = await Promise.all([makeNonce(), loadScript()]);
        const gid = window.google?.accounts?.id;
        if (cancelled || !gid || !box.current) throw new Error("gsi unavailable");

        gid.initialize({
          client_id: CLIENT_ID,
          nonce: hashed,
          use_fedcm_for_prompt: true,
          itp_support: true,
          callback: async (res: { credential?: string }) => {
            if (!res.credential) { onError(locale === "zh" ? "Google 没有返回登录信息，请再试一次。" : "Google didn't return a sign-in. Please try again."); return; }
            const { error } = await supabase.auth.signInWithIdToken({
              provider: "google", token: res.credential, nonce: raw,
            });
            if (error) {
              console.error("[google] signInWithIdToken", error);
              onError(locale === "zh" ? "Google 登录没有成功，请再试一次，或改用邮箱验证码。" : "Google sign-in didn't go through. Try again, or use an email code.");
              return;
            }
            onSignedIn();
          },
        });

        // 按钮宽度跟着容器走，Google 允许的范围是 200–400px
        const width = Math.max(200, Math.min(400, Math.round(box.current.getBoundingClientRect().width)));
        gid.renderButton(box.current, {
          type: "standard",
          theme: theme === "dark" ? "filled_black" : "outline",
          size: "large",
          text: "continue_with",
          shape: "rectangular",
          logo_alignment: "center",
          width,
          locale: locale === "zh" ? "zh-CN" : "en",
        });
        if (!cancelled) setMode("ready");
      } catch (e) {
        console.warn("[google] falling back to redirect sign-in", e);
        if (!cancelled) setMode("fallback");
      } finally {
        clearTimeout(timer);
      }
    })();

    return () => { cancelled = true; clearTimeout(timer); };
    // 只在挂载时初始化一次；回调里用到的函数都是稳定的
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (mode === "fallback") return <>{fallback}</>;
  return (
    <div className="google-signin">
      {/* Google 在这里画它自己的按钮（一个 iframe），加载好之前先占住高度 */}
      <div ref={box} className={mode === "loading" ? "google-signin-loading" : undefined} />
    </div>
  );
}
