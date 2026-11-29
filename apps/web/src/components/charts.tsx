import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts';

/**
 * Chart conventions (validated with the dataviz palette check): blue = electricity / Scope 2,
 * orange = fuel / Scope 1 — the same mapping on every chart. Bars ≤ 24px with 4px rounded data ends,
 * 2px surface gaps between stacked segments, hairline solid grid, legend above, hover tooltip.
 * Orange sits below 3:1 contrast, so every chart is paired with a legend and a table of the same numbers.
 */
export const SERIES = { electricity: '#257de0', fuel: '#f47230' } as const;
const GRID = '#f0f0f0';
const AXIS = '#737373';
const SURFACE = '#ffffff';

export interface Series {
  key: string;
  label: string;
  color: string;
}

export function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

function TooltipBox({ active, payload, label, format, series, labelFormat }: TooltipContentProps<number, string> & { format: (v: number) => string; series: Series[]; labelFormat: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((s, p) => s + (Number(p.value) || 0), 0);
  return (
    <div className="rounded-md border border-line bg-surface-elevated px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium text-ink">{labelFormat(String(label))}</p>
      {series.map((s) => {
        const p = payload.find((x) => x.dataKey === s.key);
        if (!p) return null;
        return (
          <p key={s.key} className="flex items-center justify-between gap-4 text-ink-muted">
            <span className="flex items-center gap-1.5">
              <span className="inline-block size-2 rounded-sm" style={{ background: s.color }} aria-hidden />
              {s.label}
            </span>
            <span className="font-medium text-ink tabular-nums">{format(Number(p.value))}</span>
          </p>
        );
      })}
      {series.length > 1 && (
        <p className="mt-1 flex justify-between gap-4 border-t border-line pt-1 text-ink-muted">
          <span>Σ</span>
          <span className="font-medium text-ink tabular-nums">{format(total)}</span>
        </p>
      )}
    </div>
  );
}

export function StackedBars<T extends Record<string, unknown>>({
  data,
  xKey,
  series,
  format,
  axisFormat,
  labelFormat = (l) => l,
  height = 240,
}: {
  data: T[];
  xKey: keyof T & string;
  series: Series[];
  format: (v: number) => string;
  axisFormat?: (v: number) => string;
  labelFormat?: (l: string) => string;
  height?: number;
}) {
  return (
    <div>
      <Legend series={series} />
      <div style={{ height }} role="img" aria-label={series.map((s) => s.label).join(', ')}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap="30%">
            <CartesianGrid vertical={false} stroke={GRID} strokeWidth={1} />
            <XAxis dataKey={xKey as never} tickFormatter={labelFormat} tick={{ fill: AXIS, fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }} interval="preserveStartEnd" />
            <YAxis tickFormatter={axisFormat ?? format} tick={{ fill: AXIS, fontSize: 11 }} tickLine={false} axisLine={false} width={56} />
            <Tooltip cursor={{ fill: 'rgba(15,15,15,0.04)' }} content={(p) => <TooltipBox {...(p as TooltipContentProps<number, string>)} format={format} series={series} labelFormat={labelFormat} />} />
            {series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                stackId="a"
                fill={s.color}
                stroke={SURFACE}
                strokeWidth={series.length > 1 ? 2 : 0}
                maxBarSize={24}
                radius={i === series.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function TrendLine<T extends Record<string, unknown>>({
  data,
  xKey,
  series,
  format,
  labelFormat = (l) => l,
  height = 220,
}: {
  data: T[];
  xKey: keyof T & string;
  series: Series;
  format: (v: number) => string;
  labelFormat?: (l: string) => string;
  height?: number;
}) {
  return (
    <div style={{ height }} role="img" aria-label={series.label}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={GRID} strokeWidth={1} />
          <XAxis dataKey={xKey as never} tickFormatter={labelFormat} tick={{ fill: AXIS, fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }} interval="preserveStartEnd" />
          <YAxis tickFormatter={format} tick={{ fill: AXIS, fontSize: 11 }} tickLine={false} axisLine={false} width={56} />
          <Tooltip cursor={{ stroke: AXIS, strokeWidth: 1 }} content={(p) => <TooltipBox {...(p as TooltipContentProps<number, string>)} format={format} series={[series]} labelFormat={labelFormat} />} />
          <Line
            type="monotone"
            dataKey={series.key}
            stroke={series.color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            dot={{ r: 4, fill: series.color, stroke: SURFACE, strokeWidth: 2 }}
            activeDot={{ r: 5, stroke: SURFACE, strokeWidth: 2 }}
            connectNulls
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Thin horizontal magnitude bars (single series) for "by source" breakdowns. */
export function MagnitudeBars({ rows, format, color = SERIES.electricity }: { rows: { label: string; value: number; color?: string; onClick?: () => void }[]; format: (v: number) => string; color?: string }) {
  const max = Math.max(...rows.map((r) => r.value), 0) || 1;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label}>
          <button type="button" onClick={r.onClick} disabled={!r.onClick} className="group w-full text-left disabled:cursor-default">
            <div className="mb-1 flex justify-between gap-3 text-sm">
              <span className="text-ink group-enabled:underline group-enabled:decoration-line group-enabled:underline-offset-2">{r.label}</span>
              <span className="font-medium text-ink tabular-nums">{format(r.value)}</span>
            </div>
            <div className="h-2 rounded-full bg-surface-muted">
              <div className="h-2 rounded-full" style={{ width: `${Math.max((r.value / max) * 100, r.value > 0 ? 2 : 0)}%`, background: r.color ?? color }} />
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}
