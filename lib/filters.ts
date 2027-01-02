export function reportFilters(query: Record<string, unknown>) {
    const { days, device, trek } = query;
    return {
        days: days === '0' ? 0 : days === '28' ? 28 : days === '1' ? 1 : 7,
        device: device === 'mobile' || device === 'desktop' || device === 'tablet' ? device : '',
        trek: typeof trek === 'string' && /^[a-z0-9-]{1,100}$/.test(trek) ? trek : '',
    };
}

// Construct the link from dashboard filters alone, excluding arbitrary query parameters.
export function reportPath({ days, device, trek }: ReturnType<typeof reportFilters>) {
    const params = new URLSearchParams({ days: String(days) });
    if (device) params.set('device', device);
    if (trek) params.set('trek', trek);
    return '/?' + params.toString();
}
