/**
 * 收藏固化存储（server 侧）—— .data/published.json 文件持久化。
 *
 * 只存 DSL 文本 + 契约版本指纹 + 状态无关元数据（§10.3：绝不存渲染 HTML，
 * HTML 是死快照没有 Query 可执行）。demo 阶段单进程 Next 服务，文件读写足够。
 */
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

export interface PublishedRecord {
  id: string;
  title: string;
  /** 通过固化闸门的 fullDsl（layout + 契约数据层模板）。 */
  dsl: string;
  contractVersion: number;
  projectionHash: string;
  publishedAt: number;
}

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "published.json");

async function readAll(): Promise<PublishedRecord[]> {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PublishedRecord[]) : [];
  } catch {
    return []; // 不存在或损坏 → 空库起步
  }
}

async function writeAll(list: PublishedRecord[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(list, null, 2) + "\n", "utf-8");
}

export async function addPublished(input: {
  title: string;
  dsl: string;
  contractVersion: number;
  projectionHash: string;
}): Promise<PublishedRecord> {
  const record: PublishedRecord = {
    id: randomUUID(),
    title: input.title,
    dsl: input.dsl,
    contractVersion: input.contractVersion,
    projectionHash: input.projectionHash,
    publishedAt: Date.now(),
  };
  const all = await readAll();
  all.unshift(record); // 新的在前
  await writeAll(all);
  return record;
}

export async function listPublished(): Promise<PublishedRecord[]> {
  return readAll();
}

export async function getPublished(id: string): Promise<PublishedRecord | null> {
  const all = await readAll();
  return all.find((r) => r.id === id) ?? null;
}
