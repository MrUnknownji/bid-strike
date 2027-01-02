'use client';

import { useState } from 'react';
import Link from 'next/link';
import AuctionGrid from '@/components/auction/AuctionGrid';
import AuctionFilters, { Filters } from '@/components/auction/AuctionFilters';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Search, X, Plus, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuctions } from '@/hooks/api/useAuctions';
import { useCategories } from '@/hooks/api/useCategories';
import { useAuth } from '@/context/AuthContext';
import { useDebounce } from '@/hooks/useDebounce';
import type { PublicAuctionSummary, PublicCategory } from '@/lib/services/publicCatalog';

interface AuctionsBrowserProps {
    initialAuctions: PublicAuctionSummary[];
    initialTotal: number;
    initialPages: number;
    initialCategories: PublicCategory[];
    initialParams?: {
        search?: string;
        category?: string;
        status?: string;
        sort?: string;
    };
}

const STATUS_TABS = [
    { value: '', label: 'Open & Upcoming' },
    { value: 'active', label: 'Live Now' },
    { value: 'scheduled', label: 'Upcoming' },
    { value: 'all', label: 'All Lots' },
];

export default function AuctionsBrowser({
    initialAuctions,
    initialTotal,
    initialPages,
    initialCategories,
    initialParams,
}: AuctionsBrowserProps) {
    const { user } = useAuth();
    const [search, setSearch] = useState(initialParams?.search || '');
    const [status, setStatus] = useState(initialParams?.status || '');
    const [selectedCategory, setSelectedCategory] = useState<string | null>(
        initialParams?.category || null
    );
    const [selectedSubcategory, setSelectedSubcategory] = useState<string | null>(null);
    const [filters, setFilters] = useState<Filters>({
        sort: initialParams?.sort || 'endTime',
    });
    const [page, setPage] = useState(1);

    const debouncedSearch = useDebounce(search, 250);

    const { data: categoriesData } = useCategories();
    const categories: PublicCategory[] =
        categoriesData?.categories?.length ? categoriesData.categories : initialCategories;

    const isDefaultQuery =
        !debouncedSearch &&
        !status &&
        !selectedCategory &&
        !selectedSubcategory &&
        !filters.minPrice &&
        !filters.maxPrice &&
        !filters.condition &&
        (filters.sort || 'endTime') === 'endTime' &&
        page === 1;

    const { data: auctionsData, isLoading, error, refetch } = useAuctions({
        page,
        limit: 12,
        status: status || undefined,
        search: debouncedSearch || undefined,
        category: selectedCategory || undefined,
        subcategory: selectedSubcategory || undefined,
        minPrice: filters.minPrice,
        maxPrice: filters.maxPrice,
        condition: filters.condition,
        sort: filters.sort || 'endTime',
    });

    const auctions =
        auctionsData?.auctions ?? (isDefaultQuery ? initialAuctions : []);
    const pagination = auctionsData?.pagination ?? {
        page: 1,
        limit: 12,
        total: initialTotal,
        pages: initialPages,
    };

    const handleCategoryClick = (categoryId: string) => {
        setPage(1);
        if (selectedCategory === categoryId) {
            setSelectedCategory(null);
            setSelectedSubcategory(null);
        } else {
            setSelectedCategory(categoryId);
            setSelectedSubcategory(null);
        }
    };

    const handleSubcategoryClick = (subcategoryId: string) => {
        setPage(1);
        setSelectedSubcategory((prev) => (prev === subcategoryId ? null : subcategoryId));
    };

    const clearFilters = () => {
        setSelectedCategory(null);
        setSelectedSubcategory(null);
        setSearch('');
        setStatus('');
        setFilters({ sort: 'endTime' });
        setPage(1);
    };

    const activeCategory = categories.find((c) => c._id === selectedCategory);
    const hasFilters = Boolean(
        selectedCategory ||
            selectedSubcategory ||
            search ||
            status ||
            filters.minPrice ||
            filters.maxPrice ||
            filters.condition
    );

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
            <div className="flex flex-col gap-4 mb-6">
                {/* Floor Header + Search/Filters */}
                <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4 pb-4 border-b-[1.5px] border-border">
                    <div>
                        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                            Active auction floor
                        </h1>
                        <p className="text-sm text-muted-foreground mt-0.5 tabular-price">
                            {pagination.total === 1
                                ? '1 lot matching current view'
                                : `${pagination.total} lots matching current view`}
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                        <div className="relative flex-1 sm:flex-none sm:w-64">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <Input
                                aria-label="Search auctions"
                                placeholder="Filter by model, lot, brand..."
                                value={search}
                                onChange={(e) => {
                                    setSearch(e.target.value);
                                    setPage(1);
                                }}
                                className="pl-9 h-9 bg-card"
                            />
                        </div>
                        <AuctionFilters
                            activeFilters={filters}
                            onFiltersChange={(next) => {
                                setFilters(next);
                                setPage(1);
                            }}
                        />
                        {user && (
                            <Link href="/auctions/create">
                                <Button size="sm" className="h-9 gap-1.5 font-bold">
                                    <Plus className="w-4 h-4" />
                                    List item
                                </Button>
                            </Link>
                        )}
                    </div>
                </div>

                {/* Segmented Status Bar + Category Chips */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                        {STATUS_TABS.map((tab) => (
                            <button
                                key={tab.value || 'open'}
                                type="button"
                                onClick={() => {
                                    setStatus(tab.value);
                                    setPage(1);
                                }}
                                className={cn(
                                    'px-3 py-1.5 rounded-[2px] text-xs font-semibold border-[1.5px] transition-colors',
                                    status === tab.value
                                        ? 'bg-[var(--navy)] text-[var(--navy-foreground)] border-[var(--navy)]'
                                        : 'bg-card border-border text-muted-foreground hover:text-foreground hover:border-[var(--border-strong)]'
                                )}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    {categories.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                            {categories.map((cat) => (
                                <button
                                    key={cat._id}
                                    type="button"
                                    onClick={() => handleCategoryClick(cat._id)}
                                    className={cn(
                                        'px-2.5 py-1.5 rounded-[2px] text-xs font-semibold transition-colors border-[1.5px]',
                                        selectedCategory === cat._id
                                            ? 'bg-[var(--primary-soft)] text-primary border-primary'
                                            : 'bg-card border-border text-muted-foreground hover:text-foreground hover:border-[var(--border-strong)]'
                                    )}
                                >
                                    {cat.name}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {activeCategory && activeCategory.subcategories.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                        {activeCategory.subcategories.map((sub) => (
                            <button
                                key={sub._id}
                                type="button"
                                onClick={() => handleSubcategoryClick(sub._id)}
                                className={cn(
                                    'px-2.5 py-1 rounded-[2px] text-xs font-semibold transition-colors border',
                                    selectedSubcategory === sub._id
                                        ? 'bg-[var(--primary-soft)] text-primary border-primary'
                                        : 'bg-card border-border text-muted-foreground hover:text-foreground'
                                )}
                            >
                                {sub.name}
                            </button>
                        ))}
                    </div>
                )}

                {hasFilters && (
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-muted-foreground">Active filters:</span>
                        {selectedCategory && activeCategory && (
                            <Badge variant="strike" className="gap-1">
                                {activeCategory.name}
                                {selectedSubcategory && (
                                    <>
                                        {' / '}
                                        {activeCategory.subcategories.find((s) => s._id === selectedSubcategory)?.name}
                                    </>
                                )}
                            </Badge>
                        )}
                        {search && (
                            <Badge variant="secondary" className="gap-1">
                                &ldquo;{search}&rdquo;
                            </Badge>
                        )}
                        <Button variant="ghost" size="sm" onClick={clearFilters} className="h-7 gap-1 text-xs px-2">
                            <X className="w-3 h-3" /> Reset filters
                        </Button>
                    </div>
                )}
            </div>

            {error ? (
                <div className="rounded-[2px] border-[1.5px] border-destructive/40 bg-[var(--danger-soft)] p-8 text-center space-y-3">
                    <p className="font-display font-bold text-foreground">Unable to load auctions</p>
                    <p className="text-sm text-muted-foreground">{error.message}</p>
                    <Button variant="outline" size="sm" onClick={() => refetch()}>
                        Retry
                    </Button>
                </div>
            ) : (
                <AuctionGrid
                    auctions={auctions}
                    isLoading={isLoading && !isDefaultQuery}
                    emptyAction={
                        hasFilters ? (
                            <Button variant="outline" size="sm" onClick={clearFilters}>
                                Clear all filters
                            </Button>
                        ) : (
                            <Link href="/auctions/create">
                                <Button size="sm">Create a listing</Button>
                            </Link>
                        )
                    }
                />
            )}

            {pagination.pages > 1 && (
                <nav
                    aria-label="Pagination"
                    className="flex items-center justify-center gap-3 mt-10 pt-6 border-t border-border"
                >
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={page <= 1}
                        className="gap-1"
                    >
                        <ChevronLeft className="w-4 h-4" />
                        Previous
                    </Button>
                    <span className="text-sm text-muted-foreground tabular-price">
                        Page {page} of {pagination.pages}
                    </span>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
                        disabled={page >= pagination.pages}
                        className="gap-1"
                    >
                        Next
                        <ChevronRight className="w-4 h-4" />
                    </Button>
                </nav>
            )}
        </div>
    );
}
