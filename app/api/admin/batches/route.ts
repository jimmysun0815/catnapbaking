import { NextResponse } from "next/server";
import { z } from "zod";
import { serviceClient } from "@/lib/supabase";
import { isAdminRequest } from "@/lib/admin-guard";
import { shopWallToDate } from "@/lib/time";

const Body = z.object({
  name_zh: z.string().trim().min(1).max(80),
  name_en: z.string().trim().min(1).max(80),
  opens_at: z.string().min(1),
  closes_at: z.string().min(1),
  capacity_boxes: z.number().int().positive().max(10000),
  pickup_address: z.string().trim().min(1).max(200),
  pickup_note_zh: z.string().trim().max(300).optional().nullable(),
  pickup_note_en: z.string().trim().max(300).optional().nullable(),
  flavour_ids: z.array(z.string().uuid()).default([]),
  // 周五的自取时段按「起点 + 时长 + 段数」批量生成，省得一条条填
  pickup_date: z.string().min(1),
  slot_start_hour: z.number().int().min(0).max(23),
  slot_count: z.number().int().min(1).max(12),
  slot_minutes: z.number().int().min(15).max(240),
  slot_max_orders: z.number().int().min(1).max(200),
  // 另外默认带上紧接着的周六、周日，每天一个时段，具体几点微信约
  include_weekend: z.boolean().default(true),
  weekend_max_orders: z.number().int().min(1).max(500).default(40),
  open_now: z.boolean().default(false),
});

export async function POST(req: Request) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const db = serviceClient();
  if (!db) {
    return NextResponse.json(
      { error: "数据库未连接。填好 .env.local 里的 Supabase 变量后重试。" },
      { status: 503 }
    );
  }

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") },
      { status: 400 }
    );
  }
  const b = parsed.data;

  // 后台填的都是店铺当地时间。不能交给 new Date() 去猜：
  // 线上服务器在 UTC，会把「10:00 开单」理解成温哥华凌晨 3 点
  const opensAt = shopWallToDate(b.opens_at);
  const closesAt = shopWallToDate(b.closes_at);
  if (Number.isNaN(opensAt.getTime()) || Number.isNaN(closesAt.getTime())) {
    return NextResponse.json({ error: "开单或截单时间格式不对" }, { status: 400 });
  }
  if (closesAt <= opensAt) {
    return NextResponse.json({ error: "截单时间必须晚于开单时间" }, { status: 400 });
  }

  const { data: batch, error } = await db.from("batches").insert({
    name_zh: b.name_zh,
    name_en: b.name_en,
    status: b.open_now ? "open" : "draft",
    opens_at: opensAt.toISOString(),
    closes_at: closesAt.toISOString(),
    capacity_boxes: b.capacity_boxes,
    pickup_address: b.pickup_address,
    pickup_note_zh: b.pickup_note_zh || null,
    pickup_note_en: b.pickup_note_en || null,
  }).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // 周五的自取时段
  const slots = Array.from({ length: b.slot_count }, (_, i) => {
    const start = shopWallToDate(b.pickup_date, b.slot_start_hour * 60 + i * b.slot_minutes);
    const end = new Date(start.getTime() + b.slot_minutes * 60_000);
    return {
      batch_id: batch.id,
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
      max_orders: b.slot_max_orders,
    };
  });
  // 周六、周日各一个整天的时段。钟点不给顾客看（lib/pickup.ts 的 isWeChatDay），
  // 只用来排序和发前一天的提醒
  if (b.include_weekend) {
    for (const d of [1, 2]) {
      slots.push({
        batch_id: batch.id,
        starts_at: shopWallToDate(b.pickup_date, d * 1440 + 10 * 60).toISOString(),
        ends_at: shopWallToDate(b.pickup_date, d * 1440 + 21 * 60).toISOString(),
        max_orders: b.weekend_max_orders,
      });
    }
  }
  const { error: slotErr } = await db.from("pickup_slots").insert(slots);
  if (slotErr) return NextResponse.json({ error: slotErr.message }, { status: 500 });

  if (b.flavour_ids.length) {
    await db.from("batch_flavours").insert(
      b.flavour_ids.map((flavour_id) => ({ batch_id: batch.id, flavour_id }))
    );
  }

  return NextResponse.json({ ok: true, id: batch.id, slots: slots.length });
}

/** 改批次：状态、口味、基本信息、自取时段，传哪样改哪样 */
export async function PATCH(req: Request) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const db = serviceClient();
  if (!db) return NextResponse.json({ error: "数据库未连接" }, { status: 503 });

  const Patch = z.object({
    id: z.string().uuid(),
    status: z.enum(["draft", "open", "closed", "completed", "cancelled"]).optional(),
    // 整组替换这一期的口味
    flavour_ids: z.array(z.string().uuid()).min(1).max(50).optional(),
    // 基本信息。时间都是后台填的店铺当地时间
    details: z.object({
      name_zh: z.string().trim().min(1).max(80),
      name_en: z.string().trim().min(1).max(80),
      opens_at: z.string().min(1),
      closes_at: z.string().min(1),
      capacity_boxes: z.number().int().positive().max(10000),
      pickup_address: z.string().trim().min(1).max(200),
      pickup_note_zh: z.string().trim().max(300).nullable().optional(),
      pickup_note_en: z.string().trim().max(300).nullable().optional(),
    }).optional(),
    // 自取时段，整组提交：带 id 的是改，不带 id 的是新增，没出现的旧时段会被删掉
    slots: z.array(z.object({
      id: z.string().uuid().optional(),
      starts_at: z.string().min(1),
      ends_at: z.string().min(1),
      max_orders: z.number().int().min(1).max(200),
    })).min(1).max(24).optional(),
  });
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") },
      { status: 400 }
    );
  }
  const { id, status, flavour_ids, details, slots } = parsed.data;

  // 先把所有时间校验完再动库，别改到一半才发现后面的填错了
  let detailCols: Record<string, unknown> | null = null;
  if (details) {
    const opensAt = shopWallToDate(details.opens_at);
    const closesAt = shopWallToDate(details.closes_at);
    if (Number.isNaN(opensAt.getTime()) || Number.isNaN(closesAt.getTime())) {
      return NextResponse.json({ error: "开单或截单时间格式不对" }, { status: 400 });
    }
    if (closesAt <= opensAt) {
      return NextResponse.json({ error: "截单时间必须晚于开单时间" }, { status: 400 });
    }
    detailCols = {
      name_zh: details.name_zh, name_en: details.name_en,
      opens_at: opensAt.toISOString(), closes_at: closesAt.toISOString(),
      capacity_boxes: details.capacity_boxes,
      pickup_address: details.pickup_address,
      pickup_note_zh: details.pickup_note_zh || null,
      pickup_note_en: details.pickup_note_en || null,
    };
  }

  const slotRows = (slots ?? []).map((sl) => ({
    id: sl.id, max_orders: sl.max_orders,
    start: shopWallToDate(sl.starts_at), end: shopWallToDate(sl.ends_at),
  }));
  for (const r of slotRows) {
    if (Number.isNaN(r.start.getTime()) || Number.isNaN(r.end.getTime())) {
      return NextResponse.json({ error: "自取时段的时间格式不对" }, { status: 400 });
    }
    if (r.end <= r.start) {
      return NextResponse.json({ error: "自取时段的结束时间必须晚于开始时间" }, { status: 400 });
    }
  }

  if (status) {
    const { error } = await db.from("batches").update({ status }).eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (detailCols) {
    const { data, error } = await db.from("batches").update(detailCols).eq("id", id).select("id");
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data?.length) return NextResponse.json({ error: "批次不存在" }, { status: 404 });
  }

  if (slots) {
    // 先删掉被去掉的旧时段。已经有订单约了的时段数据库不让删，这时整个时段改动都不做
    const keep = slotRows.filter((r) => r.id).map((r) => r.id as string);
    let del = db.from("pickup_slots").delete().eq("batch_id", id);
    if (keep.length) del = del.not("id", "in", `(${keep.join(",")})`);
    const { error: delErr } = await del;
    if (delErr) {
      return NextResponse.json({
        error: delErr.code === "23503"
          ? "要删掉的时段里已经有订单约了，不能删。可以把它的上限调小，不再接新单。"
          : delErr.message,
      }, { status: delErr.code === "23503" ? 409 : 500 });
    }
    for (const r of slotRows) {
      const cols = {
        starts_at: r.start.toISOString(), ends_at: r.end.toISOString(), max_orders: r.max_orders,
      };
      const { error } = r.id
        ? await db.from("pickup_slots").update(cols).eq("id", r.id).eq("batch_id", id)
        : await db.from("pickup_slots").insert({ batch_id: id, ...cols });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  if (flavour_ids) {
    // 先写入新勾的，再删掉没勾的。反过来做的话，中间有一瞬间这一期一个口味都没有
    const { error: addErr } = await db.from("batch_flavours").upsert(
      flavour_ids.map((flavour_id) => ({ batch_id: id, flavour_id })),
      { onConflict: "batch_id,flavour_id", ignoreDuplicates: true }
    );
    if (addErr) return NextResponse.json({ error: addErr.message }, { status: 500 });
    const { error: delErr } = await db.from("batch_flavours").delete()
      .eq("batch_id", id).not("flavour_id", "in", `(${flavour_ids.join(",")})`);
    if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

/** 删除批次。已经有订单的批次删不掉，接口会提示改为标记完成或取消 */
export async function DELETE(req: Request) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const db = serviceClient();
  if (!db) return NextResponse.json({ error: "数据库未连接" }, { status: 503 });

  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "缺少 id" }, { status: 400 });

  const { data, error } = await db.from("batches").delete().eq("id", id).select("id");
  if (error) {
    return NextResponse.json({
      error: error.code === "23503"
        ? "这个批次已经有订单，不能删除。先清空测试订单，或者把它标记为已完成。"
        : error.message,
    }, { status: error.code === "23503" ? 409 : 500 });
  }
  if (!data?.length) return NextResponse.json({ error: "批次不存在" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
