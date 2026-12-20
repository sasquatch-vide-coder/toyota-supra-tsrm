"use client";

interface ContentItem {
  model: string;
  views: number;
  pct: number;
}

const modelColors: Record<string, string> = {
  "MK4 Supra": "var(--color-primary)",
  "MK3 Supra": "#5797df",
  "MK2 Celica-Supra": "#d78f31",
  "Homepage": "#6B8E7B",
  "Landing Variants": "#7B9BAE",
  "Search": "#B8860B",
  "Other": "#76747b",
};

const modelOrder = ["MK2 Celica-Supra", "MK3 Supra", "MK4 Supra"];

export function ContentBreakdown({ data }: { data: ContentItem[] }) {
  const sorted = [...data].sort((a, b) => {
    const ai = modelOrder.indexOf(a.model);
    const bi = modelOrder.indexOf(b.model);
    return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
  });
  if (!sorted.length) {
    return <div className="stats-panel stats-loading">No content data yet</div>;
  }

  const total = sorted.reduce((sum, d) => sum + d.views, 0);
  const maxViews = Math.max(1, ...sorted.map(d => d.views));

  return (
    <section className="stats-panel">
      <div className="stats-panel-heading">
        <h2>Content Breakdown</h2>
        <span className="stats-summary">{total.toLocaleString()} total views</span>
      </div>
      <div className="stats-stacked-bar">
        {sorted.map(item => (
          <div
            key={item.model}
            style={{ width: `${item.pct}%`, background: modelColors[item.model] ?? modelColors.Other }}
            title={`${item.model}: ${item.pct}%`}
          />
        ))}
      </div>
      {sorted.map(item => (
        <div key={item.model} className="stats-content-row">
          <span style={{ background: modelColors[item.model] ?? modelColors.Other }} />
          {item.model}
          <div className="stats-bar">
            <div style={{ width: `${100 * item.views / maxViews}%`, background: modelColors[item.model] ?? modelColors.Other }} />
          </div>
          <span>{item.views.toLocaleString()} ({item.pct}%)</span>
        </div>
      ))}
    </section>
  );
}
