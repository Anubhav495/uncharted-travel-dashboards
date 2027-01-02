import { supabase } from './report';

function timestamp(value: unknown) {
    if (typeof value !== 'string' && typeof value !== 'number') return null;
    const date = new Date(value);
    return date.getTime() > 0 ? date.toISOString() : null;
}

// Return timestamps only. The project response and database rows stay server-side.
async function projectDates() {
    const id = process.env.ANALYTICS_PROJECT_ID?.trim();
    const token = process.env.ANALYTICS_VERCEL_TOKEN?.trim();
    const team = process.env.ANALYTICS_TEAM_ID?.trim();
    if (!id || !token || !/^[a-zA-Z0-9_-]+$/.test(id)) return null;
    const url = new URL('https://api.vercel.com/v9/projects/' + id);
    if (team) url.searchParams.set('teamId', team);
    const response = await fetch(url, {
        headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return null;
    const project = await response.json();
    return {
        traffic: timestamp(project.webAnalytics?.enabledAt),
        speedEnabled: timestamp(project.speedInsights?.enabledAt),
        speedObserved: timestamp(project.speedInsights?.dataReceivedAt),
    };
}

async function earliest(filter?: string) {
    const field = filter ? 'at' : 'created_at';
    const query = new URLSearchParams({ select: field, order: field + '.asc', limit: '1' });
    const response = await supabase(filter
        ? `analytics_events?${query}&visitor=not.is.null&${filter}`
        : `booking_requests?${query}`, { method: 'GET' });
    const rows = await response.json();
    if (!Array.isArray(rows)) return null;
    return rows.length ? timestamp(rows[0][field]) : 'empty' as const;
}

// Match the single-segment trek detail pages used by analytics_report.
const trekPage = 'page=like./destinations/*&page=not.like./destinations/*/*';

async function loadCoverage() {
    const [project, sessions, journeys, signedOut, interactions, active, enquiries] = await Promise.all([
        projectDates().catch(() => null),
        earliest('name=eq.view').catch(() => null),
        earliest('name=eq.view&' + trekPage).catch(() => null),
        earliest('name=eq.request_clicked&signed_in=is.false&' + trekPage).catch(() => null),
        earliest('name=not.in.(view,active_time)').catch(() => null),
        earliest('name=eq.active_time').catch(() => null),
        earliest().catch(() => null),
    ]);
    return { project, sessions, journeys, signedOut, interactions, active, enquiries };
}

export type Coverage = Awaited<ReturnType<typeof loadCoverage>>;
let cache: { expires: number; result: Promise<Coverage> } | undefined;

// Coverage is site-wide and does not change when the viewer switches filters.
export function getCoverage() {
    const now = Date.now();
    if (!cache || cache.expires <= now) cache = { expires: now + 300_000, result: loadCoverage() };
    return cache.result;
}
