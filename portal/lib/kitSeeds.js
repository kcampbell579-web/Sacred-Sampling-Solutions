// Self-healing kit_types rows for kits added after the original seed, so the
// portal works (labels, registration, training) without running SQL by hand.
import { sql } from "@/lib/db";

const ASB_INSIDE = [
  "Pre-labeled sample container | Already carries your Sample ID.",
  "Double-bag containment | Two resealable bags — seal the container inside both.",
  "Nitrile gloves | Put them on before you touch the material.",
  "N95 respirator | Wear it for the whole collection.",
  "Sample label + chain-of-custody card | Record the material, location and every layer.",
  "Prepaid return mailer | Ships your sample to the laboratory.",
].join("\n");

const SAFETY = "Never sand, grind, drill, saw, sweep or vacuum | If a sample can't be taken without real disturbance, stop and use a licensed asbestos professional.";

const ROWS = [
  {
    code: "ASF", title: "Asbestos Core Kit (Friable · PLM)", slug: "asbestos-core",
    intro: "Lab analysis of friable building materials — popcorn ceiling, pipe and boiler insulation, plaster, joint compound — before you disturb them.",
    tests: "Asbestos presence/absence · Asbestos type · Estimated percentage",
    methods: "Polarized light microscopy (PLM) · NYS ELAP Item 198.1",
    sensitivity: "Reported as % asbestos against the 1% regulatory threshold",
    containers: "One bulk sample container (friable material)",
    steps: [
      "Prepare the area | Turn off forced-air heating/cooling, close the door, and put on the gloves and N95 respirator.",
      "Wet the material first | Lightly mist the spot with water — the most effective way to keep fibres out of the air.",
      "Collect through the full depth | Take a portion about the size of a large coin, through every layer where practical. Depth matters more than quantity.",
      "Seal and double-bag | Close the container, seal it in both bags, and wipe the area with a damp cloth.",
      SAFETY,
      "Record, register, ship | Note the material and location, scan the QR to register, and return it in the prepaid mailer.",
    ].join("\n"),
  },
  {
    code: "ASN", title: "Asbestos Standard Kit (Non-Friable)", slug: "asbestos-standard",
    intro: "For floor tile, mastic, roofing and caulk — the New York State method strips the binder away before the analyst looks, so asbestos isn't hidden.",
    tests: "Asbestos presence/absence · Asbestos type · Percentage by point count",
    methods: "PLM with gravimetric reduction / point count · NYS ELAP Item 198.6",
    sensitivity: "Reported as % asbestos against the 1% regulatory threshold",
    containers: "One bulk sample container (non-friable material)",
    steps: [
      "Gear up | Put on the gloves and N95 respirator.",
      "Use a loose piece if you can | An already-lifting or loose piece is the safest sample. If you must cut, score with a hand blade and lift a small section — no power tools.",
      "Take every layer | Flooring, backing, adhesive and underlayment can differ — the adhesive often holds the asbestos. Sample the full thickness.",
      "Record the layers | Write down every visibly distinct layer on the form.",
      SAFETY,
      "Seal, register, ship | Seal and double-bag, scan the QR to register, and return it in the prepaid mailer.",
    ].join("\n"),
  },
  {
    code: "AST", title: "Asbestos Advanced Kit (TEM)", slug: "asbestos-advanced",
    intro: "Transmission electron microscopy — the most definitive asbestos result, for difficult materials and for results that have to hold up.",
    tests: "Asbestos identification · Fiber characterization · Quantification",
    methods: "Transmission electron microscopy (TEM) · NYS ELAP Item 198.4",
    sensitivity: "Resolves fibres too thin for light microscopy",
    containers: "One bulk sample container",
    steps: [
      "Gear up | Put on the gloves and N95 respirator.",
      "Use a loose piece if you can | If you must cut, score with a hand blade — no power tools. TEM needs very little material; a representative piece matters most.",
      "Take every layer | Sample through the full thickness and record each distinct layer on the form.",
      "Confirming an earlier result? | Note it on the form and include the previous Sample ID if you have it.",
      SAFETY,
      "Seal, register, ship | Seal and double-bag, scan the QR to register, and return it in the prepaid mailer.",
    ].join("\n"),
  },
];

// Water kits added after the original seed (matrix "water", single bottle).
const WATER_ROWS = [
  {
    code: "MIN", title: "Metals & Minerals Water Kit", slug: "metals-minerals-water", panels: "metals,chloride,fluoride",
    intro: "Every metal in the Heavy Metals panel, plus chloride and fluoride — the minerals that shape taste and safety — from a single bottle.",
    tests: "Heavy metals · Chloride · Fluoride",
    methods: "ICP-MS · EPA 200.8 + Ion Chromatography · EPA 300.0",
    sensitivity: "Metals in parts per billion (µg/L) · minerals in mg/L",
    containers: "One certified HDPE bottle (acid-preserved)",
    whats_inside: [
      "Certified HDPE sample bottle | Pre-cleaned and acid-preserved — do not rinse.",
      "Frozen cooling gel pack | Freeze solid before you collect.",
      "Powder-free nitrile gloves | Put them on before you handle the bottle.",
      "Sample label | Already carries your unique Sample ID.",
      "QR collection guide + chain-of-custody card | Scan to register and record the date and time.",
      "Insulated prepaid return mailer | Ships your sample to the lab.",
    ].join("\n"),
    steps: [
      "Pick a cold, unfiltered tap | Cold kitchen or bath tap, no aerator, filter or softener — not outdoors.",
      "Flush 2–3 minutes | Run cold water 2–3 minutes, then reduce to a gentle stream.",
      "Do NOT rinse the bottle | It is acid-preserved. Do not rinse or empty it.",
      "Fill to the shoulder | Fill without touching the faucet, then cap tightly.",
      "Chill on the gel pack | Keep the sample cold.",
      "Record, register, ship | Write the date and time, scan the QR to register, and ship the same day.",
    ].join("\n"),
  },
];

let done = false;
export async function ensureKitTypeSeeds() {
  if (done) return;
  try {
    for (const r of ROWS) {
      await sql`insert into kit_types (code, title, slug, matrix, intro, tests, methods, sensitivity, containers, whats_inside, steps, panels)
        values (${r.code}, ${r.title}, ${r.slug}, 'material', ${r.intro}, ${r.tests}, ${r.methods}, ${r.sensitivity}, ${r.containers}, ${ASB_INSIDE}, ${r.steps}, 'asbestos')
        on conflict (code) do nothing`;
    }
    for (const r of WATER_ROWS) {
      await sql`insert into kit_types (code, title, slug, matrix, intro, tests, methods, sensitivity, containers, whats_inside, steps, panels)
        values (${r.code}, ${r.title}, ${r.slug}, 'water', ${r.intro}, ${r.tests}, ${r.methods}, ${r.sensitivity}, ${r.containers}, ${r.whats_inside}, ${r.steps}, ${r.panels})
        on conflict (code) do nothing`;
    }
    done = true;
  } catch {
    // never block a page over seeding
  }
}
