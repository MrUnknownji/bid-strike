import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Member Profile',
    robots: { index: false, follow: false },
};

export default function UsersLayout({ children }: { children: React.ReactNode }) {
    return children;
}
