import { bottlesForPanels } from "@/lib/bottleColors";

// "Match the dot" key for a kit's bottles. Renders nothing for kits without bottles.
export default function BottleKey({ panels, compact = false }) {
  const bottles = bottlesForPanels(panels);
  if (!bottles.length) return null;
  if (compact) {
    return (
      <div className="bk-compact">
        {bottles.map((b) => (
          <span key={b.key} className="bk-item"><i className="bk-dot" style={{ background: b.color }} />{b.label}</span>
        ))}
      </div>
    );
  }
  return (
    <div className="card">
      <span className="eyebrow">Bottle Color Key</span>
      <h2 className="mt" style={{ marginBottom: 4 }}>Match the Dot</h2>
      <p className="muted" style={{ marginBottom: 14 }}>Each bottle has a colored dot sticker. Use this key to know which bottle is which before you fill.</p>
      <div className="bk-grid">
        {bottles.map((b) => (
          <div className="bk-row" key={b.key}>
            <i className="bk-dot bk-lg" style={{ background: b.color }} />
            <div><b>{b.name} dot</b> &middot; {b.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
