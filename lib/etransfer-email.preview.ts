/** 渲染 e-Transfer 付款说明邮件到文件，预览用。运行：npx tsx lib/etransfer-email.preview.ts <输出路径> */
import { writeFileSync } from "node:fs";
import { etransferEmail, sampleOrder } from "./email";

const order = {
  ...sampleOrder(),
  subtotal_cents: 4600, total_cents: 4598, etransfer_amount_cents: 4598, etransfer_cents_off: 2,
  order_items: sampleOrder().order_items?.slice(1),
  expires_at: new Date(Date.now() + 12 * 3600_000).toISOString(),
};
const mail = etransferEmail(order, "zh");
writeFileSync(process.argv[2] ?? "etransfer-email.html", mail.html);
console.log(mail.subject);
