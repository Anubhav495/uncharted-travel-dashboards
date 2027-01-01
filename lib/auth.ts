import type { GetServerSidePropsContext } from 'next';
import type { NextAuthOptions } from 'next-auth';
import { getServerSession } from 'next-auth/next';
import GoogleProvider from 'next-auth/providers/google';

export function isViewer(email?: string | null) {
    return Boolean(email && process.env.DASHBOARD_VIEWER_EMAILS?.split(',')
        .some(entry => entry.trim().toLowerCase() === email.toLowerCase()));
}

export const authOptions: NextAuthOptions = {
    secret: process.env.NEXTAUTH_SECRET,
    session: { strategy: 'jwt', maxAge: 8 * 3600 },
    providers: [
        GoogleProvider({
            clientId: process.env.GOOGLE_CLIENT_ID || '',
            clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
        }),
    ],
    callbacks: {
        signIn({ account, profile, user }) {
            return account?.provider === 'google' && !!profile && 'email_verified' in profile
                && profile.email_verified === true && profile.email === user.email && isViewer(user.email);
        },
    },
};

export async function access({ req, res }: GetServerSidePropsContext) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (!process.env.DASHBOARD_VIEWER_EMAILS?.trim() || !process.env.NEXTAUTH_SECRET
        || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.NEXTAUTH_URL) {
        return 'unconfigured';
    }
    const session = await getServerSession(req, res, authOptions);
    if (!session) return 'anonymous';
    // Recheck membership on each request, including data requests from the Next router.
    return isViewer(session.user?.email) ? 'allowed' : 'denied';
}
