'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X, Plus, LayoutDashboard, ShieldCheck, LogOut, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/theme-toggle';
import { useAuth } from '@/context/AuthContext';
import NotificationBell from '@/components/notifications/NotificationBell';

export default function Header() {
    const pathname = usePathname();
    const { user, isLoading, logout } = useAuth();
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

    const navLinks = [
        { href: '/', label: 'Live Floor' },
        { href: '/auctions', label: 'All Lots' },
        { href: '/faq', label: 'How it works' },
        ...(user ? [{ href: '/dashboard', label: 'Dashboard' }] : []),
        ...(user?.role === 'admin' ? [{ href: '/admin', label: 'Admin' }] : []),
    ];

    const isActiveLink = (href: string) => {
        if (href === '/') return pathname === '/';
        if (href === '/auctions') {
            return pathname === '/auctions' || (pathname.startsWith('/auctions/') && pathname !== '/auctions/create');
        }
        return pathname === href || pathname.startsWith(`${href}/`);
    };

    return (
        <header className="sticky top-0 z-40 bg-card border-b-[1.5px] border-border">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex items-center justify-between h-[60px] gap-3">
                    {/* Brand Emblem + Desktop Nav */}
                    <div className="flex items-center gap-7 min-w-0">
                        <Link
                            href="/"
                            className="inline-flex items-center gap-2.5 text-foreground shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-[2px]"
                            onClick={() => setMobileMenuOpen(false)}
                        >
                            <span
                                aria-hidden="true"
                                className="w-7 h-7 bg-[var(--navy)] text-[var(--navy-foreground)] border-b-[3px] border-primary flex items-center justify-center font-display text-sm font-bold shrink-0"
                            >
                                B
                            </span>
                            <span className="font-display text-xl font-bold tracking-tight">
                                BidStrike
                            </span>
                        </Link>

                        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1 h-[60px]">
                            {navLinks.map((link) => {
                                const active = isActiveLink(link.href);
                                return (
                                    <Link
                                        key={link.href}
                                        href={link.href}
                                        className={`h-full inline-flex items-center px-3 text-[13.5px] font-semibold border-b-2 transition-colors ${
                                            active
                                                ? 'text-foreground border-primary'
                                                : 'text-muted-foreground border-transparent hover:text-foreground'
                                        }`}
                                    >
                                        {link.label}
                                    </Link>
                                );
                            })}
                        </nav>
                    </div>

                    {/* Right Actions */}
                    <div className="flex items-center gap-2 shrink-0">
                        <NotificationBell />
                        <ThemeToggle />

                        {!isLoading && (
                            <div className="hidden md:flex items-center gap-2">
                                <Link href="/auctions/create">
                                    <Button variant="outline" size="sm" className="h-9 px-3.5 text-[13px]">
                                        Sell item
                                    </Button>
                                </Link>
                                {user ? (
                                    <>
                                        <Link
                                            href="/profile"
                                            className="flex items-center gap-2 h-9 px-3 rounded-[2px] border-[1.5px] border-border bg-background hover:border-[var(--border-strong)] transition-colors"
                                        >
                                            <span className="w-5 h-5 rounded-[2px] bg-[var(--navy)] text-[var(--navy-foreground)] flex items-center justify-center text-[11px] font-bold">
                                                {user.username[0]?.toUpperCase()}
                                            </span>
                                            <span className="text-[13px] font-semibold max-w-[110px] truncate">
                                                {user.username}
                                            </span>
                                        </Link>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={logout}
                                            className="h-9 text-muted-foreground hover:text-foreground"
                                        >
                                            Sign out
                                        </Button>
                                    </>
                                ) : (
                                    <>
                                        <Link href="/login">
                                            <Button variant="ghost" size="sm" className="h-9 px-3 text-[13px]">
                                                Sign in
                                            </Button>
                                        </Link>
                                        <Link href="/register">
                                            <Button size="sm" className="h-9 px-4 text-[13px] font-bold">
                                                Create account
                                            </Button>
                                        </Link>
                                    </>
                                )}
                            </div>
                        )}

                        {/* Mobile Menu Toggle */}
                        <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="md:hidden h-9 w-9"
                            onClick={() => setMobileMenuOpen((prev) => !prev)}
                            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
                            aria-expanded={mobileMenuOpen}
                            aria-controls="mobile-navigation"
                        >
                            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                        </Button>
                    </div>
                </div>
            </div>

            {/* Mobile Navigation Drawer */}
            {mobileMenuOpen && (
                <div
                    id="mobile-navigation"
                    className="md:hidden border-t-[1.5px] border-border bg-card px-4 py-4 space-y-3 animate-fade-in"
                >
                    <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
                        {navLinks.map((link) => (
                            <Link
                                key={link.href}
                                href={link.href}
                                onClick={() => setMobileMenuOpen(false)}
                                className={`px-3 py-2.5 rounded-[2px] text-sm font-semibold flex items-center gap-2 border-l-2 ${
                                    isActiveLink(link.href)
                                        ? 'bg-[var(--primary-soft)] text-primary border-primary'
                                        : 'text-foreground border-transparent hover:bg-muted'
                                }`}
                            >
                                {link.href === '/dashboard' && <LayoutDashboard className="w-4 h-4" />}
                                {link.href === '/admin' && <ShieldCheck className="w-4 h-4" />}
                                {link.label}
                            </Link>
                        ))}
                        <Link
                            href="/auctions/create"
                            onClick={() => setMobileMenuOpen(false)}
                            className={`px-3 py-2.5 rounded-[2px] text-sm font-semibold flex items-center gap-2 border-l-2 ${
                                pathname === '/auctions/create'
                                    ? 'bg-[var(--primary-soft)] text-primary border-primary'
                                    : 'text-foreground border-transparent hover:bg-muted'
                            }`}
                        >
                            <Plus className="w-4 h-4" />
                            Sell item
                        </Link>
                    </nav>

                    <div className="pt-3 border-t border-border">
                        {user ? (
                            <div className="flex flex-col gap-2">
                                <Link
                                    href="/profile"
                                    onClick={() => setMobileMenuOpen(false)}
                                    className="flex items-center gap-2.5 px-3 py-2 rounded-[2px] border border-border bg-background text-sm font-semibold"
                                >
                                    <User className="w-4 h-4 text-primary" />
                                    <span>{user.username}</span>
                                    <span className="text-xs text-muted-foreground ml-auto">Profile</span>
                                </Link>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="w-full justify-start gap-2 h-9"
                                    onClick={() => {
                                        setMobileMenuOpen(false);
                                        logout();
                                    }}
                                >
                                    <LogOut className="w-4 h-4" />
                                    Sign out
                                </Button>
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 gap-2">
                                <Link href="/login" onClick={() => setMobileMenuOpen(false)}>
                                    <Button variant="outline" size="sm" className="w-full h-9">
                                        Sign in
                                    </Button>
                                </Link>
                                <Link href="/register" onClick={() => setMobileMenuOpen(false)}>
                                    <Button size="sm" className="w-full h-9 font-bold">
                                        Create account
                                    </Button>
                                </Link>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </header>
    );
}
