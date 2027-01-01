'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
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
        { href: '/auctions', label: 'Auctions' },
        { href: '/auctions/create', label: 'Sell an item' },
        { href: '/faq', label: 'How it works' },
        ...(user ? [{ href: '/dashboard', label: 'Dashboard' }] : []),
        ...(user?.role === 'admin' ? [{ href: '/admin', label: 'Admin' }] : []),
    ];

    const isActiveLink = (href: string) => {
        if (href === '/') return pathname === '/';
        if (href === '/auctions') return pathname === '/auctions' || (pathname.startsWith('/auctions/') && pathname !== '/auctions/create');
        return pathname === href || pathname.startsWith(`${href}/`);
    };

    return (
        <header className="sticky top-0 z-40 bg-card/95 backdrop-blur-md border-b border-border">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex items-center justify-between h-16 gap-3">
                    {/* Brand + Desktop Nav */}
                    <div className="flex items-center gap-8 min-w-0">
                        <Link
                            href="/"
                            className="flex items-center gap-2.5 text-lg font-bold text-foreground tracking-tight shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                            onClick={() => setMobileMenuOpen(false)}
                        >
                            <Image
                                src="/icon.svg"
                                alt=""
                                width={30}
                                height={30}
                                className="rounded-md shrink-0"
                            />
                            <span className="font-display text-xl font-semibold tracking-tight">
                                BidStrike
                            </span>
                        </Link>

                        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1">
                            {navLinks.map((link) => {
                                const active = isActiveLink(link.href);
                                return (
                                    <Link
                                        key={link.href}
                                        href={link.href}
                                        className={`px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                                            active
                                                ? 'text-primary bg-primary/10'
                                                : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                                        }`}
                                    >
                                        {link.label}
                                    </Link>
                                );
                            })}
                        </nav>
                    </div>

                    {/* Right actions */}
                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <NotificationBell />
                        <ThemeToggle />

                        {!isLoading && (
                            <div className="hidden md:flex items-center gap-2 ml-1">
                                {user ? (
                                    <>
                                        <Link
                                            href="/profile"
                                            className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-border bg-background hover:bg-muted transition-colors"
                                        >
                                            <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-xs font-semibold">
                                                {user.username[0]?.toUpperCase()}
                                            </span>
                                            <span className="text-sm font-medium max-w-[120px] truncate">
                                                {user.username}
                                            </span>
                                        </Link>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={logout}
                                            className="text-muted-foreground hover:text-foreground"
                                        >
                                            Sign out
                                        </Button>
                                    </>
                                ) : (
                                    <>
                                        <Link href="/login">
                                            <Button variant="ghost" size="sm">
                                                Sign in
                                            </Button>
                                        </Link>
                                        <Link href="/register">
                                            <Button size="sm">Create account</Button>
                                        </Link>
                                    </>
                                )}
                            </div>
                        )}

                        {/* Mobile Menu Toggle */}
                        <Button
                            type="button"
                            variant="ghost"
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
                    className="md:hidden border-t border-border bg-card px-4 py-4 space-y-3 animate-fade-in"
                >
                    <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
                        <Link
                            href="/"
                            onClick={() => setMobileMenuOpen(false)}
                            className={`px-3 py-2.5 rounded-md text-sm font-medium ${
                                pathname === '/' ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-muted'
                            }`}
                        >
                            Home
                        </Link>
                        {navLinks.map((link) => (
                            <Link
                                key={link.href}
                                href={link.href}
                                onClick={() => setMobileMenuOpen(false)}
                                className={`px-3 py-2.5 rounded-md text-sm font-medium flex items-center gap-2 ${
                                    isActiveLink(link.href)
                                        ? 'bg-primary/10 text-primary'
                                        : 'text-foreground hover:bg-muted'
                                }`}
                            >
                                {link.href === '/auctions/create' && <Plus className="w-4 h-4" />}
                                {link.href === '/dashboard' && <LayoutDashboard className="w-4 h-4" />}
                                {link.href === '/admin' && <ShieldCheck className="w-4 h-4" />}
                                {link.label}
                            </Link>
                        ))}
                    </nav>

                    <div className="pt-3 border-t border-border">
                        {user ? (
                            <div className="flex flex-col gap-2">
                                <Link
                                    href="/profile"
                                    onClick={() => setMobileMenuOpen(false)}
                                    className="flex items-center gap-2.5 px-3 py-2 rounded-md bg-muted/60 text-sm font-medium"
                                >
                                    <User className="w-4 h-4 text-primary" />
                                    <span>{user.username}</span>
                                    <span className="text-xs text-muted-foreground ml-auto">Profile</span>
                                </Link>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="w-full justify-start gap-2"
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
                                    <Button variant="outline" size="sm" className="w-full">
                                        Sign in
                                    </Button>
                                </Link>
                                <Link href="/register" onClick={() => setMobileMenuOpen(false)}>
                                    <Button size="sm" className="w-full">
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
