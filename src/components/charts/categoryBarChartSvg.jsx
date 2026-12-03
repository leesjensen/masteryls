import React from 'react';

// Horizontal categorical bar chart. Each item's bar is scaled by its primary value; an optional
// detail is printed beside that value (useful for related measures with different units). The full
// label is on hover; items should be pre-sorted by the caller. Height grows with item count.
// An item with an `href` renders its label as a real anchor (so right-click → open-in-new-tab works);
// `onLabelClick(item, event)` handles the plain left-click (typically in-app SPA navigation).
//
//   items:  [{ label, href?, value: number, detail?: string }]
export default function CategoryBarChartSvg({
  items = [],
  color = '#3b82f6',
  ariaLabel = 'Chart',
  onLabelClick,
  dense = false,
}) {
  const rows = (Array.isArray(items) ? items : []).filter((it) => it && Number.isFinite(Number(it.value)));
  if (rows.length === 0) return null;

  const maxValue = Math.max(1, ...rows.map((row) => Number(row.value) || 0));

  // `dense` packs more rows into the same height (used where several charts share the screen) by
  // shrinking the bar height, the gap between rows, the fonts, and the label/value gutters.
  const W = 800;
  const BAR_H = dense ? 12 : 14;
  const ROW_GAP = dense ? 6 : 12; // between topic groups
  // Dense packs rows tight but keeps the LABEL/VALUE text readable by giving them larger fonts and
  // wider gutters — the extra gutter width comes out of the bar (plot) width, not the row height.
  const PAD = dense ? { top: 6, right: 112, bottom: 6, left: 184 } : { top: 8, right: 110, bottom: 8, left: 190 };
  const LABEL_FS = dense ? 13 : 12;
  const VALUE_FS = dense ? 11 : 10;
  const LABEL_MAX = dense ? 24 : 32;
  const cw = W - PAD.left - PAD.right;
  const H = PAD.top + PAD.bottom + rows.length * BAR_H + Math.max(0, rows.length - 1) * ROW_GAP;

  // Size by the viewBox aspect ratio (height follows width) rather than a fixed pixel height: a
  // fixed height let `w-full` scale the 800-wide viewBox down to fit a narrow column, which (with
  // preserveAspectRatio) centered the shorter content and left empty bands above/below.
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" style={{ height: 'auto', aspectRatio: `${W} / ${H}` }} role="img" aria-label={ariaLabel}>
      {/* y axis */}
      <line x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={H - PAD.bottom} stroke="#e5e7eb" strokeWidth={1} />
      {rows.map((row, i) => {
        const y = PAD.top + i * (BAR_H + ROW_GAP);
        const label = String(row.label ?? '');
        const short = label.length > LABEL_MAX ? `${label.slice(0, LABEL_MAX - 1)}…` : label;
        const labelText = (
          <text x={PAD.left - 8} y={y + BAR_H / 2 + 4} textAnchor="end" fontSize={LABEL_FS} fill={row.href ? '#2563eb' : '#374151'}>
            {short}
            <title>{label}</title>
          </text>
        );
        return (
          <g key={`${label}-${i}`}>
            {row.href ? (
              <a href={row.href} onClick={(e) => onLabelClick?.(row, e)} className="hover:underline" style={{ cursor: 'pointer' }}>
                {labelText}
              </a>
            ) : (
              labelText
            )}
            {(() => {
              const value = Number(row.value) || 0;
              const barW = Math.max(value > 0 ? 2 : 0, (value / maxValue) * cw);
              const detail = String(row.detail || '').trim();
              const shown = `${value}${detail ? ` (${detail})` : ''}`;
              return (
                <g>
                  <rect x={PAD.left} y={y} width={barW} height={BAR_H} fill={color} rx={2} opacity={0.85}>
                    <title>{`${label}: ${shown}`}</title>
                  </rect>
                  <text x={PAD.left + barW + 5} y={y + BAR_H / 2 + 4} textAnchor="start" fontSize={VALUE_FS} fill="#6b7280">
                    {shown}
                  </text>
                </g>
              );
            })()}
          </g>
        );
      })}
    </svg>
  );
}
