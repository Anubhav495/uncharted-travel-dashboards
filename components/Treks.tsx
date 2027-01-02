import { ArrowDown, ArrowRight, ArrowUp, CheckCircle2, FileText, Mountain, MousePointer2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type { Funnel } from '../lib/report';
import { reportPath } from '../lib/filters';
import { count, duration, journeyStats, percent, slug, trekName } from '../lib/journeys';
import { Bar, Metrics } from './Charts';
import { DropSummary, Steps, type JourneyProps } from './Funnel';

const photos = new Set([
    'har-ki-dun-trek', 'hampta-pass', 'kedarkantha-trek', 'buni-buni-pass', 'kareri-lake-trek',
    'baraadsar-lake-trek', 'dev-roopa-trek', 'kheerganga-trek', 'rupin-pass-trek', 'sar-pass-trek',
]);

function Photo({ id }: { id: string }) {
    // Unknown destinations use a local icon. Never request an arbitrary event path.
    return photos.has(id) ? <img src={'/treks/' + id + '.webp'} alt="" loading="lazy" /> : <Mountain aria-hidden />;
}

const columns = [
    ['viewed', 'Journeys'], ['median', 'Median active time'], ['clicked', 'Request clicks'],
    ['confirmed', 'Confirmed'], ['rate', 'Confirmation rate'],
] as const;
type Column = typeof columns[number][0];
const rate = (t: Funnel) => t.confirmed / t.viewed;

export function Comparison({ filters, data, compact = false }: JourneyProps & { compact?: boolean }) {
    const [expanded, setExpanded] = useState(false);
    const [sort, setSort] = useState<{ key: Column; desc: boolean }>({ key: 'viewed', desc: true });
    const value = (t: Funnel) => sort.key === 'rate' ? rate(t) : t[sort.key];
    const treks = data.funnels.slice().sort((a, b) => {
        const left = value(a), right = value(b);
        if (left == null || right == null) return Number(left == null) - Number(right == null);
        return sort.desc ? right - left : left - right;
    });
    const all = journeyStats(treks);
    const selected = treks.find(t => slug(t) === filters.trek) ??
        data.funnels.reduce((first, t) => t.viewed > first.viewed ? t : first);
    const stats = journeyStats([selected]);
    const benchmark = all.steps.find(step => step.key === stats.drop?.key);
    const maxViews = Math.max(...treks.map(t => t.viewed));
    const maxTime = Math.max(...treks.map(t => t.median ?? 0));
    const best = Math.max(...treks.map(rate));
    const difference = (rate(selected) - all.confirmed / all.viewed) * 100;
    const view = reportPath({ ...filters, view: 'treks' });
    const href = (t: Funnel) => reportPath({ ...filters, view: 'treks', trek: slug(t) });

    if (compact) return <article className="mini">
        <div className="between"><h2>Trek comparison</h2>
            <Link href={view} shallow scroll prefetch={false}>All treks <ArrowRight size={15} /></Link>
        </div>
        <table>
            <thead><tr><th>Trek</th><th>Journeys</th><th>Confirmed</th><th>Rate</th></tr></thead>
            <tbody>{treks.slice(0, 5).map(t => <tr key={t.page}>
                <td><Link href={href(t)} shallow scroll prefetch={false}>{trekName(slug(t))}</Link></td>
                <td>{count(t.viewed)}</td><td>{count(t.confirmed)}</td><td>{percent(t.confirmed, t.viewed)}</td>
            </tr>)}</tbody>
        </table>
    </article>;

    return <>
        <Metrics label="All treks" items={[
            [Mountain, 'Trek journeys', count(all.viewed), 'Across ' + count(treks.length) + (treks.length === 1 ? ' trek' : ' treks')],
            [MousePointer2, 'Request clicks', count(all.clicked), percent(all.clicked, all.viewed) + ' of journeys'],
            [FileText, 'Forms opened', count(all.opened), percent(all.opened, all.viewed) + ' of journeys'],
            [CheckCircle2, 'Confirmed', count(all.confirmed), all.rate + ' of journeys'],
        ]} />
        <div className="between">
            <h2>Performance by trek</h2>
            <button className="control expandTable" aria-expanded={expanded} aria-controls="comparison"
                onClick={() => setExpanded(!expanded)}>{expanded ? 'Fewer columns' : 'All columns'}</button>
            <p>Select a trek for details. Column headings sort the table.</p>
        </div>
        <article id="comparison" className={expanded ? 'wideTable' : 'wideTable concise'} tabIndex={0} aria-label="Scrollable trek comparison">
            <table>
                <thead><tr><th>Trek</th>{columns.map(([key, label]) =>
                    <th key={key} aria-sort={sort.key !== key ? undefined : sort.desc ? 'descending' : 'ascending'}>
                        <button aria-label={label} onClick={() => setSort({ key, desc: sort.key !== key || !sort.desc })}>
                            <span className="fullLabel">{label}</span>
                            <span className="shortLabel">{key === 'median' ? 'Median time' : key === 'rate' ? 'Rate' : label}</span>
                            {sort.key === key && (sort.desc ? <ArrowDown size={15} /> : <ArrowUp size={15} />)}
                        </button>
                    </th>)}</tr></thead>
                <tbody>{treks.map(t => <tr key={t.page} className={t === selected ? 'selected' : ''}>
                    <th scope="row">
                        <Link shallow scroll prefetch={false} href={href(t) + '#detail'} aria-current={t === selected ? 'true' : undefined}>
                            <Photo id={slug(t)} />{trekName(slug(t))}
                        </Link>
                    </th>
                    <td><div><Bar value={t.viewed} max={maxViews} />{count(t.viewed)}</div></td>
                    <td><div><Bar value={t.median ?? 0} max={maxTime} color="#5199ac" />{duration(t.median)}</div></td>
                    <td>{count(t.clicked)}</td><td>{count(t.confirmed)}</td>
                    <td><b>{percent(t.confirmed, t.viewed)}</b>
                        {best > 0 && best === rate(t) && treks.length > 1 && <span className="tag">Highest</span>}
                    </td>
                </tr>)}</tbody>
            </table>
        </article>
        <article className="trekDetail" id="detail">
            <div>
                <div className="photo"><Photo id={slug(selected)} /><div>Selected trek<h2>{trekName(slug(selected))}</h2></div></div>
                <div className="scores">
                    <div>Confirmed<strong>{stats.rate}</strong></div><div>All treks<strong>{all.rate}</strong></div>
                </div>
                <p>{Math.abs(difference) < 0.05 ? 'Matches the overall confirmation rate.' :
                    Math.abs(difference).toFixed(1) + ' percentage points ' + (difference > 0 ? 'above' : 'below') + ' the overall confirmation rate.'}</p>
            </div>
            <div>
                <div className="between"><h2>Enquiry funnel</h2>
                    <Link shallow scroll prefetch={false} href={reportPath({ ...filters, trek: slug(selected), view: 'funnel' })}>
                        Full funnel <ArrowRight size={16} />
                    </Link>
                </div>
                <Steps stats={stats} />
            </div>
            <div>
                <DropSummary stats={stats} />
                {benchmark && <div className="benchmark">
                    <small>Drop at the same step across all treks</small>
                    <b>{percent(benchmark.loss, benchmark.previous)}</b>
                </div>}
            </div>
        </article>
    </>;
}
