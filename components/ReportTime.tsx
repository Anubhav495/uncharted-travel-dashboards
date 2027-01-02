import Link from 'next/link';
import { useRouter } from 'next/router';
import { useState } from 'react';
import type { Coverage } from '../lib/coverage';
import { reportPath, todayRange, type Filters } from '../lib/filters';
import type { Report } from '../lib/report';

export const istTime = (value: string) => new Date(value).toLocaleString('en-GB', {
    timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'medium',
}) + ' IST';

function clock(value: string | number, seconds = false) {
    return new Date(value).toLocaleTimeString('en-GB', {
        timeZone: 'Asia/Kolkata', timeStyle: seconds ? 'medium' : 'short',
    });
}

const input = 'mt-1 block rounded-lg border border-slate-600 bg-slate-950 px-2 py-2 text-sm text-white';

export function TodayControls({ filters, range }: { filters: Filters; range: Report['reportRange'] }) {
    const router = useRouter();
    const custom = filters.today && 'start' in filters.today ? filters.today : null;
    const [start, setStart] = useState(custom?.start ?? clock(range.start));
    const [end, setEnd] = useState(custom?.end ?? '');
    const [error, setError] = useState('');
    const clippedEnd = custom?.end && custom.end > clock(range.end);
    const last = filters.today && 'last' in filters.today ? filters.today.last : null;
    const invalidLink = !filters.today && ['start', 'end', 'last'].some(key => router.query[key] !== undefined);
    return (
        <section aria-label="Today in IST" className="rounded-xl border border-slate-700 bg-slate-900 p-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <p className="text-sm font-medium text-teal-200">
                        {filters.today ? 'Selected time' : 'Today so far'} · {clock(range.start, true)} – {clock(range.end, true)} IST
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-center sm:flex sm:flex-wrap">
                        {([null, 30, 60, 180] as const).map((minutes, index) => {
                            const active = !custom && last === minutes;
                            return <Link key={index} prefetch={false} scroll={false}
                                href={reportPath({ ...filters, today: minutes ? { last: minutes } : null })}
                                aria-current={active ? 'true' : undefined}
                                className={'rounded-md px-3 py-2 text-sm ' + (active ? 'bg-teal-300 text-slate-950' : 'bg-slate-800 text-slate-200')}>
                                {['Since midnight', 'Last 30 min', 'Last hour', 'Last 3 hours'][index]}
                            </Link>;
                        })}
                    </div>
                </div>
                <form className="flex flex-wrap items-end gap-3 text-xs text-slate-300" onSubmit={event => {
                    event.preventDefault();
                    const today = todayRange({ start, end });
                    if (!today) return setError('Choose a start time before the end time.');
                    const now = clock(Date.now());
                    if (start > now || end > now) return setError('Choose times up to the current time in India.');
                    setError('');
                    void router.push(reportPath({ ...filters, today }), undefined, { scroll: false });
                }}>
                    <label>From (IST)<input type="time" required className={input} value={start} onChange={e => setStart(e.target.value)} /></label>
                    <label>Until (IST)<input type="time" className={input} value={end} onChange={e => setEnd(e.target.value)} /></label>
                    <button className="rounded-lg border border-teal-600 px-4 py-2 text-sm font-semibold text-teal-200">Apply</button>
                </form>
            </div>
            <p className="mt-3 text-xs text-slate-400">Leave Until blank to use now. The end time is excluded. Quick ranges start no earlier than midnight IST. Reports can be cached for five minutes.</p>
            {clippedEnd && <p className="mt-2 text-sm text-amber-300">The selected end is still ahead. Results run through {clock(range.end, true)} IST.</p>}
            {filters.today && <p className="mt-1 text-xs text-slate-300">Only events within this window count. A session or enquiry that crosses a boundary can look incomplete.</p>}
            {(error || invalidLink) && <p role="alert" className="mt-2 text-sm text-amber-300">
                {error || 'This time range is invalid or has not started yet. Showing today since midnight.'}
            </p>}
        </section>
    );
}

function date(value?: string | null) {
    if (value === 'empty') return 'No records yet';
    return value ? istTime(value) : 'Start unknown';
}

export function Availability({ coverage, report }: { coverage: Coverage; report: Report }) {
    const { project, sessions, journeys, signedOut, interactions, active, enquiries } = coverage;
    const { reportRange, speed, health, functionPlanLimited } = report;
    const speedRange = speed && 'range' in speed ? speed.range : null;
    const first = sessions && sessions !== 'empty' ? sessions : null;
    const beforeHistory = first && Date.parse(first) >= Date.parse(reportRange.end);
    const rows = [
        ['Visitors, views and breakdowns', date(project?.traffic), 'Web Analytics enabled'],
        ['Sessions and exit pages', date(sessions), 'Earliest retained page view'],
        ['Trek journeys and enquiry funnel', date(journeys), 'Earliest retained trek detail view'],
        ['Signed-out requests', date(signedOut), 'Earliest retained signed-out request click'],
        ['Interactions', date(interactions), 'Earliest retained interaction'],
        ['Active time', date(active), 'Earliest retained timing sample'],
        ['Saved enquiries', date(enquiries), 'Earliest saved request'],
        ['Speed Insights', date(project?.speedObserved ?? project?.speedEnabled), project?.speedObserved ? 'First free sample recorded by Vercel' : 'Speed Insights enabled'],
        [
            'Booking and auth functions',
            functionPlanLimited ? 'Plan limited' : health ? istTime((health.range ?? reportRange).start) : 'Unavailable',
            health ? 'Current query start only' : 'No function history for this period',
        ],
    ];
    return (
        <details className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm">
            <summary className="cursor-pointer text-teal-200">
                Data availability
                <span className="ml-3 inline-block text-slate-300">{first ? 'Session history from ' + istTime(first) : 'See start dates by metric'}</span>
                {beforeHistory && <span className="block pt-1 text-amber-300">This window ends before the first retained session.</span>}
            </summary>
            <p className="my-3 text-slate-300">Site-wide history across all devices. A first record or enablement date does not guarantee continuous coverage. Retention and plan limits can shorten history.</p>
            <dl className="divide-y divide-slate-800">
                {rows.map(([name, value, description]) => <div key={name} className="grid gap-1 py-2 md:grid-cols-3 md:gap-4">
                    <dt className="font-medium">{name}</dt>
                    <dd className="text-teal-100">{value}</dd>
                    <dd className="text-slate-400">{description}</dd>
                </div>)}
            </dl>
            <p className="mt-3 text-xs text-slate-300">Report window · {istTime(reportRange.start)} – {istTime(reportRange.end)}</p>
            {speedRange && <p className="mt-1 text-xs text-slate-300">Speed Insights window · {istTime(speedRange.start)} – {istTime(speedRange.end)}</p>}
        </details>
    );
}
