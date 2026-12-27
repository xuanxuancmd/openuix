import type { Contract } from "../schema";

/**
 * The demo ticket-list contract (§4.2 of the design doc), verbatim: y side is
 * `{list, meta:{total}}`, filters are days ("7"|"30") and status ("open"|"closed").
 */
export const ticketsContract: Contract = {
  contractVersion: 3,
  tool: "list_tickets",
  title: "工单列表",

  rest: {
    method: "GET",
    path: "/api/v1/tickets",
    auth: "bearer",
    timeoutMs: 8000,
  },

  backendSchema: {
    type: "object",
    required: ["list", "meta"],
    properties: {
      list: {
        type: "array",
        items: {
          type: "object",
          required: ["id", "subject", "created_at", "amount", "status"],
          properties: {
            id: { type: "string" },
            subject: { type: "string" },
            created_at: { type: "string", format: "date-time" },
            amount: { type: "number" },
            status: { type: "string", enum: ["open", "closed"] },
          },
        },
      },
      meta: {
        type: "object",
        properties: { total: { type: "number" } },
      },
    },
  },

  projection: {
    rows: {
      title: "list[*].subject",
      day: "list[*].created_at",
      amount: "list[*].amount",
      status: "list[*].status",
    },
    total: "meta.total",
  },

  modelView: {
    var: "data",
    fields: ["title", "day", "amount", "status"],
    states: {
      days: {
        type: "string",
        default: "7",
        options: [
          ["7", "近7天"],
          ["30", "近30天"],
        ],
      },
      status: {
        type: "string",
        default: "open",
        options: [
          ["open", "未处理"],
          ["closed", "已关闭"],
        ],
      },
    },
    defaults: { rows: [], total: 0 },
    refreshInterval: 30,
  },

  aliases: {
    subject: "title",
    name: "title",
    ticket_title: "title",
    caption: "title",
    created_at: "day",
    createdAt: "day",
    time: "day",
    date: "day",
    gmtCreate: "day",
    money: "amount",
    price: "amount",
    value: "amount",
    state: "status",
    ticket_status: "status",
  },
};

/** A backend-shaped response the demo backend could return (§14.3). */
export const ticketsBackendResponse = {
  list: [
    {
      id: "t-1",
      subject: "登录页白屏",
      created_at: "2026-12-25T09:12:00Z",
      amount: 1200,
      status: "open",
    },
    {
      id: "t-2",
      subject: "导出超时",
      created_at: "2026-12-26T11:40:00Z",
      amount: 800,
      status: "closed",
    },
  ],
  meta: { total: 2 },
};
