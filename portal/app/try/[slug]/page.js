import { getUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { redirect, notFound } from "next/navigation";
import Header from "@/components/Header";
import { ensureKitTypeSeeds } from "@/lib/kitSeeds";
import { kitByCode } from "@/lib/catalog";
import { bottlesForPanels } from "@/lib/bottleColors";
import { shopUrl } from "@/lib/tryKits";
import DemoFlow from "./DemoFlow";

export const dynamic = "force-dynamic";

function parseLines(text) {
  return String(text || "").split(/\r?\n/).map((l) => {
    const i = l.indexOf("|");
    return i === -1 ? { title: l.trim(), desc: "" } : { title: l.slice(0, i).trim(), desc: l.slice(i + 1).trim() };
  }).filter((x) => x.title);
}

export default async function TryKit({ params }) {
  const slug = decodeURIComponent(params.slug);
  const user = await getUser();
  if (!user) redirect(`/signup?next=${encodeURIComponent(`/try/${slug}`)}`);
  await ensureKitTypeSeeds();
  const rows = await sql`select code, title, slug, matrix, intro, tests, whats_inside, steps from kit_types where slug=${slug}`;
  if (!rows.length) notFound();
  const k = rows[0];
  const kit = {
    code: k.code, title: k.title, slug: k.slug, matrix: k.matrix, intro: k.intro || "",
    tests: String(k.tests || "").replace(/\b13 (heavy )?metals\b/gi, "Heavy metals"),
    inside: parseLines(k.whats_inside), steps: parseLines(k.steps),
    bottles: bottlesForPanels(kitByCode(k.code)?.panels || []),
    demoId: `SS-${k.code}-00000`,
    shop: shopUrl(k.slug),
  };
  return (
    <>
      <Header user={user} />
      <main className="page">
        <div className="wrap">
          <a className="backlink" href="/try">← Try a different kit</a>
          <DemoFlow kit={kit} name={user.name || ""} />
        </div>
      </main>
    </>
  );
}
