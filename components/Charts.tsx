import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { count, trekName } from '../lib/journeys';
import type { Report } from '../lib/report';

export type Metric = [LucideIcon, string, string, string];
export function Metrics({ items, label }: { items: Metric[]; label: string }) {
    return <section aria-label={label} className={items.length > 4 ? 'metrics dense' : 'metrics'}>
        {items.map(([Icon, name, value, hint]) => <div key={name}>
            <span><Icon size={17} aria-hidden />{name}</span>
            <strong>{value}</strong><small>{hint}</small>
        </div>)}
    </section>;
}

export function Bar({ value, max, color }: { value: number; max: number; color?: string }) {
    return <div className="track" aria-hidden><i style={{
        width: (max ? Math.min(100, value / max * 100) : 0) + '%', backgroundColor: color,
    }} /></div>;
}

export const rank = (data: Record<string, number>) =>
    Object.entries(data).map(([label, value]) => ({ label, value }));

function displayLabel(label: string) {
    if (label === '/') return 'Home';
    if (label === '/destinations') return 'Destinations';
    const match = label.match(/^\/destinations\/([a-z0-9-]+)(\/gallery)?$/);
    if (match) return trekName(match[1]) + (match[2] ? ' · Gallery' : '');
    return label;
}

export function Ranking({ title, unit, rows, limit, footer }: {
    title: string; unit: string; rows?: Report['sources']; limit?: number; footer?: ReactNode;
}) {
    const sorted = rows?.slice().sort((a, b) => b.value - a.value);
    return <article>
        <div className="between"><h2>{title}</h2><span className="tag">{unit}</span></div>
        {sorted?.length ? <div className="ranking">
            {sorted.slice(0, limit).map(({ label, value }, i) => <div key={label + i}>
                <span title={label}>{displayLabel(label)}</span>
                <Bar value={value} max={sorted[0].value} /><b>{count(value)}</b>
            </div>)}
        </div> : <p>{rows ? 'No observations' : 'Source unavailable'}</p>}
        {footer}
    </article>;
}

export function Devices({ report }: { report: Report }) {
    const { totals, devices } = report;
    const sum = devices?.reduce((total, item) => total + item.value, 0);
    // Only draw a whole when the breakdown accounts for the full page-view total.
    if (!devices || !sum || sum !== totals?.pageviews || devices.length > 5) {
        return <Ranking title="Device breakdown" rows={devices} unit="Views" footer={
            totals && devices && devices.length < 10 && sum !== totals.pageviews &&
            <p className="warning">Vercel returned {totals.pageviews} total views and {sum} views by device. The breakdown is inconsistent with the total.</p>
        } />;
    }
    const colors = ['#167766', '#8294d8', '#efad56', '#ba7793', '#6e8381'];
    let end = 0;
    const slices = devices.map(({ value }, i) => {
        const start = end;
        end += value * 100 / sum;
        return colors[i] + ' ' + start + '% ' + end + '%';
    });
    return <article>
        <h2>Views by device</h2>
        <div className="devices">
            <div className="chartRing" style={{ background: 'conic-gradient(' + slices.join(',') + ')' }}>
                <span><b>{count(sum)}</b>views</span>
            </div>
            <div className="legend">{devices.map(({ label, value }, i) =>
                <div key={label}>
                    <i style={{ backgroundColor: colors[i] }} /><span>{label}</span>
                    <b>{+(value * 100 / sum).toFixed(1)}%</b><small>{count(value)} views</small>
                </div>)}</div>
        </div>
    </article>;
}
