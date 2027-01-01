/** @type {import('next').NextConfig} */
module.exports = {
    outputFileTracingRoot: __dirname,
    poweredByHeader: false,
    async headers() {
        return [{
            source: '/:path*',
            headers: [
                { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
                { key: 'Referrer-Policy', value: 'no-referrer' },
                { key: 'X-Frame-Options', value: 'DENY' },
            ],
        }];
    },
};
