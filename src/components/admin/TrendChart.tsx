export interface ChartSeries {
  label: string;
  color: string;
  values: number[];
}

const WIDTH = 720;
const HEIGHT = 220;
const PAD = { top: 12, right: 14, bottom: 26, left: 38 };

function niceMax(value: number): number {
  if (value <= 4) return Math.max(value, 4);
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const steps = [1, 2, 2.5, 5, 10];
  for (const step of steps) {
    const candidate = step * magnitude;
    if (candidate >= value) return candidate;
  }
  return 10 * magnitude;
}

function shortDay(day: string): string {
  const parsed = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return day;
  return parsed.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * A dependency-free line chart. Values are counts, so the y-axis always starts
 * at zero and an all-zero series is labelled as empty rather than drawn flat.
 */
export function TrendChart({
  labels,
  series,
  emptyNote = "No activity recorded in this range.",
  height = HEIGHT,
}: {
  labels: string[];
  series: ChartSeries[];
  emptyNote?: string;
  height?: number;
}) {
  const count = Math.max(labels.length, ...series.map((item) => item.values.length), 0);
  if (count === 0) {
    return <p className="admin-note">{emptyNote}</p>;
  }

  const maxValue = Math.max(...series.flatMap((item) => item.values), 0);
  const yMax = niceMax(maxValue);
  const plotWidth = WIDTH - PAD.left - PAD.right;
  const plotHeight = height - PAD.top - PAD.bottom;
  const stepX = count > 1 ? plotWidth / (count - 1) : 0;

  const x = (index: number) => PAD.left + (count > 1 ? index * stepX : plotWidth / 2);
  const y = (value: number) => PAD.top + plotHeight - (value / yMax) * plotHeight;

  const ticks = [0, yMax / 2, yMax];
  const tickLabels = Array.from(new Set(ticks.map((tick) => Math.round(tick))));
  const labelIndexes = Array.from(new Set([0, Math.floor((count - 1) / 2), count - 1]));

  return (
    <div>
      <svg
        className="chart"
        viewBox={`0 0 ${WIDTH} ${height}`}
        role="img"
        aria-label={series.map((item) => `${item.label}: ${item.values.join(", ")}`).join("; ")}
      >
        {tickLabels.map((tick) => (
          <g key={tick}>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={y(tick)}
              y2={y(tick)}
              stroke="var(--line)"
              strokeWidth={1}
              strokeDasharray={tick === 0 ? undefined : "3 4"}
            />
            <text x={PAD.left - 8} y={y(tick) + 3.5} textAnchor="end" fontSize={10} fill="var(--mute)">
              {tick}
            </text>
          </g>
        ))}

        {labelIndexes.map((index) => (
          <text key={index} x={x(index)} y={height - 8} textAnchor="middle" fontSize={10} fill="var(--mute)">
            {labels[index] ? shortDay(labels[index]) : ""}
          </text>
        ))}

        {series.map((item) => {
          const points = item.values.map((value, index) => `${x(index)},${y(value)}`).join(" ");
          return (
            <g key={item.label}>
              <polyline
                points={points}
                fill="none"
                stroke={item.color}
                strokeWidth={2.4}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {item.values.map((value, index) => (
                <circle key={index} cx={x(index)} cy={y(value)} r={value > 0 ? 2.6 : 1.6} fill={item.color} />
              ))}
            </g>
          );
        })}
      </svg>
      <div className="chart-legend">
        {series.map((item) => (
          <span key={item.label}>
            <i style={{ background: item.color }} />
            {item.label}
          </span>
        ))}
      </div>
      {maxValue === 0 ? <p className="admin-note" style={{ marginTop: 6 }}>{emptyNote}</p> : null}
    </div>
  );
}
