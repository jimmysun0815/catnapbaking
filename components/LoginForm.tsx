"use client";

import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { safeNext } from "@/lib/safe-next";
import { GoogleSignIn } from "./GoogleSignIn";
import type { Locale } from "@/lib/types";

/**
 * 两种登录方式，都不设密码：
 *   Google OAuth — 一键
 *   邮箱验证码   — 给不用 Google 的顾客兜底
 * 登录卡在付款之前，每张订单才能绑到账户，收据和取货提醒才发得准。
 */
/**
 * 邮箱验证码位数，要和 Supabase 后台 Authentication → Email → Email OTP Length 一致（现在是 8）。
 * 输满这么多位自动提交；按钮在 6–10 位之间都能点，后台改了位数也不会卡死。
 */
const OTP_LENGTH = 8;
const OTP_MIN = 6;
const OTP_MAX = 10;

export function LoginForm({
  locale, fromOrder = false, failed = false,
}: {
  locale: Locale;
  /** 是从下单页被请来登录的，文案要告诉顾客选好的东西还在 */
  fromOrder?: boolean;
  /** Google 登录失败后带着 error 跳回来的 */
  failed?: boolean;
}) {
  const zh = locale === "zh";
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [stage, setStage] = useState<"email" | "code">("email");
  // Google 登录失败之前什么都不显示，顾客只看到页面又回到了原样
  const [msg, setMsg] = useState<string | null>(
    failed
      ? (locale === "zh" ? "登录没有成功，请再试一次，或改用邮箱验证码。" : "Sign-in didn't go through. Try again, or use an email code.")
      : null
  );
  const [busy, setBusy] = useState(false);

  const supabase = supabaseBrowser();
  const demo = !supabase;

  /** 登录后去哪。next 来自 URL，必须过一遍 safeNext 才能用 */
  const nextPath = () =>
    safeNext(new URLSearchParams(window.location.search).get("next"), `/${locale}/account`);

  /** 跳转式的 Google 登录。官方按钮用不了时的后备 */
  async function google() {
    if (!supabase) {
      setMsg(zh ? "演示模式：尚未配置 Supabase。" : "Demo mode: Supabase not configured.");
      return;
    }
    setBusy(true);
    // 跳回 /auth/callback 换会话，next 指明换完去哪
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath())}`,
      },
    });
    if (error) { setMsg(error.message); setBusy(false); }
  }

  async function sendCode() {
    if (!email.includes("@") || busy) return;
    if (!supabase) {
      setMsg(zh ? "演示模式：验证码不会真的发出。" : "Demo mode: no code will be sent.");
      setStage("code");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } });
    setBusy(false);
    if (error) setMsg(error.message);
    else { setStage("code"); setMsg(zh ? "验证码已发送，请查收邮件（没看到的话看一下垃圾箱）。" : "Code sent. Check your email — and your spam folder."); }
  }

  async function verify(token = code) {
    if (!supabase || token.length < OTP_MIN || busy) return;
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: "email" });
    if (error) {
      setBusy(false);
      setMsg(zh ? "验证码不对或已过期，请重新输入或重发一次。" : "That code is wrong or expired. Re-enter it or send a new one.");
      return;
    }
    window.location.href = nextPath();
  }

  return (
    <section className="auth-shell">
      <div className="section-index">{zh ? "登录" : "sign in"}</div>
      <h1>{zh ? "先认个门" : "Let us know you"}</h1>
      <p className="auth-lede">
        {fromOrder
          ? (zh
              ? "登录后回到下单页继续结账，你刚才选的数量、时段和联系方式都还在。不用设密码。"
              : "Sign in and you'll go straight back to checkout — your boxes, pickup time and details are saved. No password needed.")
          : (zh
              ? "下单前需要登录，这样收据和取货提醒才发得到你。不用设密码。"
              : "Sign in before ordering, so your receipt and pickup reminder reach you. No password needed.")}
      </p>

      <GoogleSignIn
        supabase={supabase}
        locale={locale}
        theme={zh ? "light" : "dark"}
        onSignedIn={() => { window.location.href = nextPath(); }}
        onError={(m) => setMsg(m)}
        fallback={
          <button type="button" className="auth-oauth" onClick={google} disabled={busy}>
            {zh ? "用 Google 账号登录" : "Continue with Google"}
          </button>
        }
      />

      <div className="auth-divider">{zh ? "或用邮箱验证码" : "or email a code"}</div>

      {stage === "email" ? (
        <form onSubmit={(e) => { e.preventDefault(); void sendCode(); }}>
          <label className="auth-field-label" htmlFor="email">{zh ? "邮箱" : "Email"}</label>
          <input id="email" name="email" type="email" inputMode="email" className="field" value={email}
            autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            enterKeyHint="send"
            onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <button type="submit" className="auth-submit" disabled={!email.includes("@") || busy}>
            {busy ? (zh ? "发送中…" : "Sending…") : zh ? "发送验证码" : "Send code"}
          </button>
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void verify(); }}>
          <label className="auth-field-label" htmlFor="code">{zh ? "邮件里的验证码" : "Code from the email"}</label>
          {/* one-time-code：iOS 和 Android 会在键盘上方直接给出邮件里的验证码 */}
          <input id="code" name="code" inputMode="numeric" pattern="[0-9]*" maxLength={OTP_MAX}
            autoComplete="one-time-code" enterKeyHint="go" autoFocus
            className="field auth-otp" value={code}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "").slice(0, OTP_MAX);
              setCode(v);
              // 输满位数直接验证，手机上少点一下
              if (v.length === OTP_LENGTH) void verify(v);
            }} />
          <button type="submit" className="auth-submit" disabled={code.length < OTP_MIN || busy || demo}>
            {busy ? (zh ? "登录中…" : "Signing in…") : zh ? "登录" : "Sign in"}
          </button>
          <div className="auth-secondary">
            <button type="button" className="link-quiet" disabled={busy}
              onClick={() => { setCode(""); void sendCode(); }}>
              {zh ? "重发验证码" : "Resend code"}
            </button>
            <button type="button" className="link-quiet"
              onClick={() => { setStage("email"); setCode(""); setMsg(null); }}>
              {zh ? "换个邮箱" : "Use a different email"}
            </button>
          </div>
        </form>
      )}

      {msg && <p className="alert" style={{ color: "inherit", opacity: .75 }} role="status">{msg}</p>}

      <p className="auth-foot">
        {zh
          ? "我们只用邮箱发订单相关邮件。营销邮件需要你另行勾选同意，随时可退订。"
          : "We use your email for order messages only. Marketing needs separate consent and you can unsubscribe any time."}
        <br />
        {zh ? "登录即表示你同意我们的" : "By signing in you agree to our "}
        <a href={`/${locale}/terms`}>{zh ? "服务条款" : "Terms of Service"}</a>
        {zh ? "和" : " and "}
        <a href={`/${locale}/privacy`}>{zh ? "隐私政策" : "Privacy Policy"}</a>
        {zh ? "。" : "."}
      </p>
    </section>
  );
}
