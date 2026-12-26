// Website chat sessions, so staff can read what visitors asked
// (Fulfillment → Messages → Website chats) and get an alert on new chats.
import { sql } from "@/lib/db";

let ready = false;
export async function ensureChatTable() {
  if (ready) return;
  await sql`create table if not exists chat_sessions (
    id          text primary key,
    page        text,
    transcript  jsonb not null default '[]'::jsonb,
    turns       int not null default 0,
    handed_off  boolean not null default false,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now())`;
  ready = true;
}

// Returns true when this is the first message of the session.
export async function logChat({ id, page, transcript }) {
  await ensureChatTable();
  const rows = await sql`
    insert into chat_sessions (id, page, transcript, turns)
    values (${id}, ${page || null}, ${JSON.stringify(transcript)}::jsonb, 1)
    on conflict (id) do update set transcript=excluded.transcript, turns=chat_sessions.turns+1, updated_at=now()
    returning turns`;
  return rows[0]?.turns === 1;
}

export async function markHandoff(id) {
  try { await ensureChatTable(); await sql`update chat_sessions set handed_off=true, updated_at=now() where id=${id}`; } catch {}
}

export async function recentChats(limit = 30) {
  try {
    await ensureChatTable();
    return await sql`select id, page, transcript, turns, handed_off, created_at, updated_at from chat_sessions order by updated_at desc limit ${limit}`;
  } catch { return []; }
}
