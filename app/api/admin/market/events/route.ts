import { NextResponse } from "next/server";
import { z } from "zod";
import { adminRequest, fail } from "@/lib/admin-api";

const Fields = z.object({
  name: z.string().trim().min(1, "请填活动名").max(80),
  event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式不对"),
  location: z.string().trim().max(120),
  unit_price_cents: z.number().int().min(0).max(100_000),
  bundle_qty: z.number().int().min(2).max(100).nullable(),
  bundle_price_cents: z.number().int().min(0).max(1_000_000).nullable(),
  donate_percent: z.number().int().min(0).max(100),
  donate_to: z.string().trim().max(80),
  stock: z.record(z.string(), z.number().int().min(0).max(100_000)),
}).refine((b) => (b.bundle_qty == null) === (b.bundle_price_cents == null), "组合价的块数和价格要一起填");

/** 新建活动 */
export async function POST(req: Request) {
  const r = await adminRequest(req, Fields);
  if ("error" in r) return r.error;
  const { data, error } = await r.db.from("market_events").insert(r.body).select("id").single();
  if (error) return fail(error.message);
  return NextResponse.json({ ok: true, id: data.id });
}

/** 改活动设置，或者结束 / 重新打开。已经记下的销售存的是当时的金额，改价不影响 */
export async function PATCH(req: Request) {
  const r = await adminRequest(req, z.union([
    z.object({ id: z.string().uuid(), closed: z.boolean() }),
    z.object({ id: z.string().uuid(), fields: Fields }),
  ]));
  if ("error" in r) return r.error;
  const patch = "fields" in r.body ? r.body.fields : { closed: r.body.closed };
  const { data, error } = await r.db.from("market_events").update(patch).eq("id", r.body.id).select("id");
  if (error) return fail(error.message);
  if (!data.length) return fail("活动不存在", 404);
  return NextResponse.json({ ok: true });
}
