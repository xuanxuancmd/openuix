/**
 * GET /api/published —— 收藏列表（固化后的资产清单）。
 * 列表按 publishedAt 倒序；记录含 dsl 文本（demo 规模小，直接全量返回）。
 */
import { NextResponse } from "next/server";
import { listPublished } from "@/lib/published-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const items = await listPublished();
  return NextResponse.json({ items });
}
