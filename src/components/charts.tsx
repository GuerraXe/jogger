/** Small, dependency-free charts. Single series each (no legend needed), with hover tooltips and a table for screen readers. */
import type { ReactNode } from 'react';

export interface BarDatum {
  label: string;
  value: number;
  display?: string;
  muted?: boolean;
}

export function BarChart({ data, caption, max, height = 'h-40', format = (v) => String(v) }: { data: BarDatum[]; caption: string; max?: number; height?: string; format?: (v: number) => string }) {
  const top = max ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <figure className="grid gap-2">
      <div className={`flex ${height} items-end gap-1 border-b border-slate-200 dark:border-navy-700`} aria-hidden>
        {data.map((d) => (
          <div key={d.label} className="group relative flex h-full flex-1 items-end justify-center">
            <div
              className={`w-full max-w-8 rounded-t ${d.muted ? 'bg-slate-200 dark:bg-navy-700' : 'bg-brand'} transition group-hover:opacity-80`}
              style={{ height: `${(d.value / top) * 100}%`, minHeight: d.value > 0 ? 3 : 0 }}
            />
            <span className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-md bg-navy-900 px-2 py-1 text-xs font-semibold text-white shadow group-hover:block dark:bg-white dark:text-navy-900">
              {d.label}: {d.display ?? format(d.value)}
            </span>
          </div>
        ))}
      </div>
      <div className="flex justify-between text-xs text-slate-500" aria-hidden>
        <span>{data[0]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
      <figcaption className="sr-only">
        <table>
          <caption>{caption}</caption>
          <tbody>
            {data.map((d) => (
              <tr key={d.label}>
                <th scope="row">{d.label}</th>
                <td>{d.display ?? format(d.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </figcaption>
    </figure>
  );
}

export function StatTile({ label, value, sub, icon }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="card p-5">
      <p className="flex items-center gap-2 text-sm font-bold uppercase text-slate-500">
        {icon}
        {label}
      </p>
      <p className="text-3xl font-black tabular-nums">{value}</p>
      {sub && <p className="text-sm text-slate-500">{sub}</p>}
    </div>
  );
}
