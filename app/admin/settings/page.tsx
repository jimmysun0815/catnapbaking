import { requireAdmin } from "@/lib/admin-guard";
import { getSiteMode, envSiteMode } from "@/lib/site-mode";
import { serviceClient } from "@/lib/supabase";
import { SiteModeToggle } from "@/components/SiteModeToggle";
import { fmtDateTime } from "@/lib/time";
import { getWeChatContact } from "@/lib/contact";
import { WeChatSettings } from "@/components/WeChatSettings";
import { EmailTest } from "@/components/EmailTest";
import { emailConfig } from "@/lib/email";

export const dynamic = "force-dynamic";

export default async function SettingsAdmin() {
  const admin = await requireAdmin();
  const [mode, wechat, mail] = await Promise.all([getSiteMode(), getWeChatContact(), emailConfig()]);

  const db = serviceClient();
  const { data: row } = db
    ? await db.from("site_settings").select("updated_at, updated_by").eq("id", 1).maybeSingle()
    : { data: null };

  // 数据库读不到时会退回环境变量，这种情况要让运营知道按钮点了不管用
  const usingFallback = !db || !row;

  return (
    <>
      <div className="admin-head">
        <div>
          <div className="section-index">settings</div>
          <h1>站点设置</h1>
          <p className="admin-sub">
            预热与正式运营共用同一套代码，切换即时生效，不需要重新部署。
          </p>
        </div>
      </div>

      {usingFallback && (
        <div className="admin-alert" style={{ marginTop: 22 }}>
          <strong>当前读的是环境变量兜底值（{envSiteMode}），切换不会生效。</strong>
          <ul>
            <li>数据库未连接，或 site_settings 表还没建（迁移 006 未执行）</li>
          </ul>
        </div>
      )}

      <SiteModeToggle current={mode} />

      {row?.updated_at && (
        <p className="admin-foot-note">
          上次切换：{fmtDateTime(row.updated_at, "zh")}
        </p>
      )}

      <p className="admin-foot-note" style={{ marginTop: row?.updated_at ? 0 : undefined }}>
        环境变量 <code>NEXT_PUBLIC_SITE_MODE</code> 现在只是兜底值，数据库读不到时才用它。
        它是构建期内联的，改了要重新部署，所以不能拿来当开关。
      </p>

      <section style={{ marginTop: 52 }}>
        <h2 style={{ margin: 0 }}>邮件</h2>
        <p className="admin-sub">
          订单确认、取货前一天的提醒、营销群发都用这里的发件人，改了立即生效，不用重新部署。
          发件邮箱的域名必须先在 Resend 里验证过，否则所有邮件都会被拒。改完点「发一封测试邮件」试一下。
        </p>
        <EmailTest configured={mail.configured} senderName={mail.sender.name}
          senderAddress={mail.sender.address} source={mail.sender.source} defaultTo={admin?.email ?? ""} />
        <p className="admin-sub" style={{ marginTop: 14 }}>
          看邮件长什么样（用示例订单，不会发出）：
          {" "}<a className="link-btn" href="/admin/email-preview?type=receipt&lang=zh" target="_blank">订单确认</a>
          {"（"}<a className="link-btn" href="/admin/email-preview?type=receipt&lang=zh&pickup=fri" target="_blank">周五取</a>
          {" · "}<a className="link-btn" href="/admin/email-preview?type=receipt&lang=zh&pickup=weekend" target="_blank">周末取</a>
          {" · "}<a className="link-btn" href="/admin/email-preview?type=receipt&lang=zh&pickup=later" target="_blank">之后再约</a>{"）"}
          {" · "}<a className="link-btn" href="/admin/email-preview?type=receipt&lang=en" target="_blank">英文版</a>
          {" · "}<a className="link-btn" href="/admin/email-preview?type=reminder&lang=zh" target="_blank">取货提醒</a>
          {" · "}<a className="link-btn" href="/admin/email-preview?type=test" target="_blank">测试邮件</a>
          <br />登录验证码邮件的模板在代码仓库的 <code>supabase/templates/</code>，要手动贴进 Supabase 后台，说明见同目录的 README。
        </p>
      </section>

      <section style={{ marginTop: 52 }}>
        <h2 style={{ margin: 0 }}>微信</h2>
        <p className="admin-sub">
          顾客付款成功后，成功页和确认邮件会显示「添加不太甜研究所的微信」：上面是微信号（手机上有「复制微信号，打开微信」按钮），下面是二维码。
        </p>
        <WeChatSettings wechatId={wechat.wechatId} wechatQrUrl={wechat.wechatQrUrl} />
      </section>
    </>
  );
}
