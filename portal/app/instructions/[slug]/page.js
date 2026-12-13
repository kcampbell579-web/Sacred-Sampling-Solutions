import { getUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { notFound } from "next/navigation";
import Header from "@/components/Header";
import BottleKey from "@/components/BottleKey";
import { kitByCode } from "@/lib/catalog";
import { ensureKitTypeSeeds } from "@/lib/kitSeeds";

export const dynamic = "force-dynamic";

function parseLines(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((l) => {
      const i = l.indexOf("|");
      if (i === -1) return { title: l.trim(), desc: "" };
      return { title: l.slice(0, i).trim(), desc: l.slice(i + 1).trim() };
    })
    .filter((x) => x.title);
}

// Kit-specific collection instructions — open any time, no login or
// registration needed (e.g. re-reading the steps while collecting).
export default async function KitInstructions({ params }) {
  const user = await getUser();
  await ensureKitTypeSeeds();
  const slug = decodeURIComponent(params.slug);
  const rows = await sql`
    select code, title, slug, matrix, intro, tests, methods, containers, whats_inside, steps, video_url
    from kit_types where slug=${slug}`;
  if (!rows.length) notFound();
  const kit = rows[0];
  const inside = parseLines(kit.whats_inside);
  const steps = parseLines(kit.steps);
  const facts = [
    ["Tests", String(kit.tests || "").replace(/\b13 (heavy )?metals\b/gi, "Heavy metals")],
    ["Methods", kit.methods],
    ["Containers", kit.containers],
  ].filter(([, v]) => v);

  return (
    <>
      <Header user={user} />
      <main className="page">
        <div className="wrap">
          <a className="backlink" href="/instructions">← All kit instructions</a>

          <div className="hero-note">
            <span className="eyebrow" style={{ color: "#9fd0ff" }}>Kit Instructions · always available</span>
            <h1 style={{ marginTop: 8 }}>{kit.title}</h1>
            {kit.intro && <p>{kit.intro}</p>}
            {facts.length > 0 && (
              <div className="facts">
                {facts.map(([k, v]) => (
                  <div className="f" key={k}><div className="fk">{k}</div><div className="fv">{v}</div></div>
                ))}
              </div>
            )}
          </div>

          {kit.matrix === "water" && (
            <div className="freeze-note">
              <span className="freeze-ic">❄️</span>
              <div><b>Freeze your ice pack first.</b> Put it in the freezer until solid — <b>at least 6 hours ahead</b> (overnight is best).</div>
            </div>
          )}

          <BottleKey panels={kitByCode(kit.code)?.panels || []} />

          {inside.length > 0 && (
            <div className="card">
              <span className="eyebrow">In your box</span>
              <h2 className="mt" style={{ marginBottom: 16 }}>What&rsquo;s Inside</h2>
              <div className="boxgrid">
                {inside.map((it, i) => (
                  <div className="bx" key={i}>
                    <div className="bx-t">{it.title}</div>
                    {it.desc && <div className="bx-d">{it.desc}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {steps.length > 0 && (
            <div className="card">
              <span className="eyebrow">Step by step</span>
              <h2 className="mt" style={{ marginBottom: 16 }}>How to Collect Your Sample</h2>
              <div className="tsteps">
                {steps.map((st, i) => (
                  <div className="tstep-row" key={i}>
                    <div className="tstep-n">{i + 1}</div>
                    <div>
                      <div className="tstep-t">{st.title}</div>
                      {st.desc && <div className="tstep-d">{st.desc}</div>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {kit.video_url && (
            <div className="card">
              <span className="eyebrow">Video</span>
              <h2 className="mt" style={{ marginBottom: 8 }}>Watch the Walkthrough</h2>
              <a className="btn btn-primary" href={kit.video_url} target="_blank" rel="noopener">▶ Play the collection video</a>
            </div>
          )}

          <div className="card">
            <p className="muted" style={{ margin: 0 }}>
              Haven&rsquo;t registered your kit yet? <a href="/sampleregistration">Register it here</a> before you collect. Questions? Email <a href="mailto:support@sacredsamplingsolutions.com">support@sacredsamplingsolutions.com</a> or call 631-875-2958.
            </p>
          </div>
        </div>
      </main>
    </>
  );
}
