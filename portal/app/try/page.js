import { getUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { redirect } from "next/navigation";
import Header from "@/components/Header";
import { ensureKitTypeSeeds } from "@/lib/kitSeeds";
import { insertLead } from "@/lib/leads";

export const dynamic = "force-dynamic";

// Practice mode: walk through the whole sampling process for any kit without
// ordering. Needs a free account (so we can follow up), nothing else.
export default async function TryPage() {
  const user = await getUser();
  if (!user) redirect(`/signup?next=${encodeURIComponent("/try")}`);
  await ensureKitTypeSeeds();
  try { await insertLead({ type: "demo", name: user.name, email: user.email, message: "Opened the practice walkthrough", source: "/try" }); } catch {}
  let kits = [];
  try { kits = await sql`select title, slug, matrix, intro from kit_types order by matrix desc, title`; } catch {}
  return (
    <>
      <Header user={user} />
      <main className="page">
        <div className="wrap">
          <div className="hero-note">
            <span className="eyebrow" style={{ color: "#9fd0ff" }}>Practice Mode · nothing is ordered</span>
            <h1 style={{ marginTop: 8 }}>Try the Sampling Process</h1>
            <p>Pick any kit and click through exactly what you&rsquo;d do with a real one: register it, learn the steps, fill out the chain of custody, ship it, and see your results. Nothing is ordered, charged or sent to a lab.</p>
          </div>
          <div className="card">
            <span className="eyebrow">Pick a kit</span>
            <h2 className="mt" style={{ marginBottom: 14 }}>Which Kit Do You Want to Try?</h2>
            <div className="kitlinks">
              {kits.map((k) => (
                <a key={k.slug} className="kitlink" href={`/try/${k.slug}`}>{k.title} <span aria-hidden="true">→</span></a>
              ))}
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
