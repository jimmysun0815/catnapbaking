# Supabase 登录邮件模板

这几个文件要手动贴进 Supabase 后台，代码部署不会自动更新它们。

位置：Supabase 后台 → Authentication → Emails → Templates（新版后台也可能叫 Email Templates）。
每个模板点开后，把「Subject」填成下表的标题，把「Body / Message」整段替换成对应文件的内容，保存。

| Supabase 里的模板 | 文件 | 标题（Subject） | 什么时候发 |
|---|---|---|---|
| Confirm signup | `confirmation.html` | `你的登录验证码 · 不太甜研究所` | 新顾客第一次用邮箱登录 |
| Magic Link | `magic_link.html` | `你的登录验证码 · 不太甜研究所` | 老顾客用邮箱登录 |
| Change Email Address | `email_change.html` | `确认你的新邮箱 · 不太甜研究所` | 更换账户邮箱（网站目前没有入口，备用） |
| Reauthentication | `reauthentication.html` | `确认是你本人 · 不太甜研究所` | 敏感操作前再确认身份（目前没用到，备用） |

Invite user、Reset Password 两个模板用不到（网站没有邀请和密码），不用改。

## 必须注意

- **模板里必须保留 `{{ .Token }}`**，Supabase 发信时会把它换成验证码。删掉的话顾客收到的邮件里没有验证码，登录不了。
- **不要加「点击登录」的链接**（`{{ .ConfirmationURL }}`）。网站的登录流程是「收验证码、在网站上输入」，
  那条链接跳回网站的方式和这个流程对不上，顾客点了会登录失败。
- 验证码位数现在是 **8 位**（Authentication → Providers → Email → Email OTP Length）。改了的话，把 `components/LoginForm.tsx` 里的 `OTP_LENGTH` 也改成一样的（决定输满几位自动提交）。
- SMTP 已经配成 Resend，发件人建议和订单邮件一致：`不太甜研究所 <orders@catnapbaking.com>`。

## 改样式

这几个文件是用 `lib/email-layout.ts`（订单确认邮件的版式）生成的，所以长得和订单邮件一样。
改了那边的颜色或字体，这里要重新生成并重新贴一遍。
