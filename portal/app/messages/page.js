import { requireUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import Header from "@/components/Header";
import { threadsForUser, getThread, userOwnsThread, markCustomerRead } from "@/lib/messages";
import { customerAsk, customerReply } from "@/app/actions/messages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Messages — Sacred Sampling Solutions" };

function when(v) {
  const d = new Date(v);
  return isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
const STATUS = { open: "Waiting for reply", answered: "Replied", closed: "Closed" };

export default async function Messages({ searchParams }) {
  const user = await requireUser();
  const ok = (searchParams?.ok || "").toString();
  const error = (searchParams?.error || "").toString();
  const tid = Number(searchParams?.t || 0);
  const threads = await threadsForUser(user);
  const kits = await sql`select sample_id, kit_panel, kit_code from sample_registrations where user_id=${user.id} order by created_at desc`;

  let thread = null;
  if (tid) {
    const t = await getThread(tid);
    if (userOwnsThread(user, t)) { thread = t; if (t.unread_customer) await markCustomerRead(tid); }
  }
  const showNew = !thread && (searchParams?.new || threads.length === 0);
  const presetSample = (searchParams?.sample || "").toString().toUpperCase();

  return (
    <>
      <Header user={user} />
      <main className="page">
        <div className="wrap" style={{ maxWidth: 820 }}>
          <div className="page-head" style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div>
              <h1>Messages</h1>
              <p className="muted">Ask a question about your kit, sample or results. We reply here and by email.</p>
            </div>
            {!showNew && <a className="btn btn-primary btn-sm" href="/messages?new=1">Ask a Question</a>}
          </div>
          {ok && <div className="alert alert-ok">{ok}</div>}
          {error && <div className="alert alert-error">{error}</div>}

          {thread ? (
            <div className="card msg-thread">
              <a className="linkbtn" href="/messages">&larr; All Messages</a>
              <h2 style={{ margin: "10px 0 2px" }}>{thread.subject || "Your question"}</h2>
              <p className="muted" style={{ marginBottom: 14 }}>
                {thread.sample_id ? <>Sample <span className="mono">{thread.sample_id}</span> · </> : null}{STATUS[thread.status] || thread.status}
              </p>
              <div className="msg-list">
                {thread.messages.map((m) => (
                  <div key={m.id} className={`msg ${m.sender === "staff" ? "msg-staff" : "msg-me"}`}>
                    <div className="msg-who">{m.sender === "staff" ? "Sacred Sampling Solutions" : "You"} · {when(m.created_at)}</div>
                    <div className="msg-body">{m.body}</div>
                  </div>
                ))}
              </div>
              {thread.status !== "closed" ? (
                <form action={customerReply} className="msg-form">
                  <input type="hidden" name="thread_id" value={thread.id} />
                  <div className="field"><label htmlFor="reply">Reply</label><textarea id="reply" name="body" rows={4} required maxLength={5000} /></div>
                  <button className="btn btn-primary" type="submit">Send Reply</button>
                </form>
              ) : (
                <p className="muted mt">This conversation is closed. <a href="/messages?new=1">Ask a new question</a>.</p>
              )}
            </div>
          ) : showNew ? (
            <div className="card">
              {threads.length > 0 && <a className="linkbtn" href="/messages">&larr; All Messages</a>}
              <h2 style={{ margin: "10px 0 12px" }}>Ask a Question</h2>
              <form action={customerAsk}>
                {kits.length > 0 && (
                  <div className="field">
                    <label htmlFor="sample_id">About a kit (optional)</label>
                    <select id="sample_id" name="sample_id" defaultValue={presetSample}>
                      <option value="">General question</option>
                      {kits.map((k) => <option key={k.sample_id} value={k.sample_id}>{(k.kit_panel || k.kit_code) + " — " + k.sample_id}</option>)}
                    </select>
                  </div>
                )}
                <div className="field"><label htmlFor="subject">Subject</label><input id="subject" name="subject" maxLength={200} placeholder="e.g. Question about my results" /></div>
                <div className="field"><label htmlFor="body">Your question</label><textarea id="body" name="body" rows={6} required maxLength={5000} /></div>
                <button className="btn btn-primary" type="submit">Send Message</button>
              </form>
            </div>
          ) : (
            <div className="card lead-card">
              <ul className="msg-index">
                {threads.map((t) => (
                  <li key={t.id}>
                    <a href={`/messages?t=${t.id}`}>
                      <span className="mi-top">
                        <b>{t.subject || "Your question"}</b>
                        {t.unread_customer && <span className="mi-new">New reply</span>}
                      </span>
                      <span className="mi-last">{String(t.last_body || "").slice(0, 140)}</span>
                      <span className="mi-meta">{STATUS[t.status] || t.status} · {when(t.updated_at)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </main>
    </>
  );
}
