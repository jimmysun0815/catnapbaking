import Image from "next/image";

export const metadata = { robots: { index: false } };

/** 线下活动扫码付款后，顾客手机上看到的页面。中英文写在一起：现场的人两种都有 */
export default function MarketThanks() {
  return (
    <div className="site zh-site">
      <main className="empty-shell">
        <Image src="/brand/cat-nap-mark-128.png" alt="" width={84} height={84} />
        <h1>付好啦，谢谢你！</h1>
        <p>Payment sent. Thank you!<br />把这一页给我们看一下，就可以拿曲奇了。<br />Please show us this screen to pick up your cookies.</p>
      </main>
    </div>
  );
}
