import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

async function fetchWithAuth(url: string, options: RequestInit = {}) {
    const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
    const headers: HeadersInit = {
        'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }),
        ...options.headers,
    };

    const response = await fetch(url, { ...options, headers, credentials: 'same-origin' });

    if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Request failed' }));
        throw new Error(error.error || `HTTP ${response.status}`);
    }

    return response.json();
}

export function useLikedAuctions(enabled = true) {
    return useQuery({
        queryKey: ['likedAuctions'],
        queryFn: () => fetchWithAuth('/api/user/like'),
        enabled,
        staleTime: 1000 * 60,
    });
}

export function useToggleLike() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (auctionId: string) =>
            fetchWithAuth('/api/user/like', {
                method: 'POST',
                body: JSON.stringify({ auctionId }),
            }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['likedAuctions'] });
            queryClient.invalidateQueries({ queryKey: ['userAuctionStatus'] });
        },
    });
}

export function useWatchlist(enabled = true) {
    return useQuery({
        queryKey: ['watchlist'],
        queryFn: () => fetchWithAuth('/api/user/watchlist'),
        enabled,
        staleTime: 1000 * 60,
    });
}

export function useToggleWatchlist() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (auctionId: string) =>
            fetchWithAuth('/api/user/watchlist', {
                method: 'POST',
                body: JSON.stringify({ auctionId }),
            }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['watchlist'] });
            queryClient.invalidateQueries({ queryKey: ['userAuctionStatus'] });
        },
    });
}

export function useUserBids(enabled = true) {
    return useQuery({
        queryKey: ['userBids'],
        queryFn: () => fetchWithAuth('/api/bids'),
        enabled,
        staleTime: 1000 * 20,
    });
}

export function useUserWonAuctions(enabled = true) {
    return useQuery({
        queryKey: ['wonAuctions'],
        queryFn: () => fetchWithAuth('/api/auctions/won'),
        enabled,
        staleTime: 1000 * 30,
    });
}

export function useUserAuctionStatus(auctionId: string | undefined, isAuthenticated: boolean) {
    return useQuery({
        queryKey: ['userAuctionStatus', auctionId],
        queryFn: () => fetchWithAuth(`/api/user/status?auctionId=${auctionId}`),
        enabled: !!auctionId && isAuthenticated,
        retry: false,
    });
}
