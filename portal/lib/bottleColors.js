// Bottle dot color code. Each bottle type gets one colored dot sticker; kits
// show the dots for the bottles they contain (derived from the kit's panels).
export const BOTTLES = [
  { key: "metals",   color: "#1f6fe5", name: "Blue",   label: "Metals",                panels: ["metals"] },
  { key: "vocs",     color: "#111111", name: "Black",  label: "VOCs",                  panels: ["vocs"] },
  { key: "nitro",    color: "#1f9d55", name: "Green",  label: "Nitrate / Nitrite",     panels: ["nitrate", "nitrite"] },
  { key: "bacteria", color: "#d93025", name: "Red",    label: "Bacteria",              panels: ["bacteria"] },
  { key: "phhard",   color: "#f2c200", name: "Yellow", label: "pH / Hardness",         panels: ["ph", "hardness"] },
  { key: "pfas",     color: "#7b3fc4", name: "Purple", label: "PFAS",                  panels: ["pfas"] },
  { key: "minerals", color: "#f07c1b", name: "Orange", label: "Fluoride / Chloride",   panels: ["chloride", "fluoride"] },
];

// panels: array or comma string → the bottle types in that kit, in chart order.
export function bottlesForPanels(panels) {
  const set = new Set((Array.isArray(panels) ? panels : String(panels || "").split(",")).map((p) => p.trim().toLowerCase()));
  return BOTTLES.filter((b) => b.panels.some((p) => set.has(p)));
}
