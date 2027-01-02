export type TodayRange = { last: 30 | 60 | 180 } | { start: string; end: string };
export const views = ['overview', 'funnel', 'treks', 'traffic', 'interactions', 'health'] as const;
export type View = typeof views[number];
export type Filters = { view?: View; days: number; device: string; trek: string; today?: TodayRange | null };

const clock = (value: unknown): value is string =>
    typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export function todayRange({ start, end, last }: Record<string, unknown>): TodayRange | null {
    if (last === '30' || last === '60' || last === '180') return { last: Number(last) as 30 | 60 | 180 };
    if (clock(start) && (end === undefined || end === '' || (clock(end) && end > start))) {
        return { start, end: end || '' };
    }
    return null;
}

export function reportFilters(query: Record<string, unknown>): Filters {
    const { days, device, trek } = query;
    return {
        view: views.find(view => view === query.view) ?? 'overview',
        days: days === '0' ? 0 : days === '28' ? 28 : days === '1' ? 1 : 7,
        device: device === 'mobile' || device === 'desktop' || device === 'tablet' ? device : '',
        trek: typeof trek === 'string' && /^[a-z0-9-]{1,100}$/.test(trek) ? trek : '',
        today: days === '0' ? todayRange(query) : null,
    };
}

// Construct the link from dashboard filters alone, excluding arbitrary query parameters.
export function reportPath({ days, device, trek, today, view }: Filters) {
    const params = new URLSearchParams({ days: String(days) });
    if (device) params.set('device', device);
    if (trek) params.set('trek', trek);
    if (days === 0 && today) {
        if ('last' in today) params.set('last', String(today.last));
        else {
            params.set('start', today.start);
            if (today.end) params.set('end', today.end);
        }
    }
    if (view && view !== 'overview') params.set('view', view);
    return '/?' + params.toString();
}
