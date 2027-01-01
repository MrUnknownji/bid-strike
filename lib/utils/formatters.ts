export function formatCurrency(amount: number, currency = 'USD'): string {
    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
    }).format(amount);
}

export function formatDate(date: Date | string): string {
    return new Date(date).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    });
}

export function formatDateTime(date: Date | string): string {
    return new Date(date).toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

export function formatTimeRemaining(endTime: Date | string): string {
    const end = new Date(endTime).getTime();
    const now = Date.now();
    const diff = end - now;

    if (diff <= 0) return 'Ended';

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${minutes}m`;
}

export function getAuctionTimeState(endTime: Date | string, status: string) {
    const now = Date.now();
    const endMs = new Date(endTime).getTime();
    const isTimeExpired = endMs <= now;
    const isEnded =
        status === 'ended' ||
        status === 'sold' ||
        status === 'cancelled' ||
        isTimeExpired;
    const isScheduled = status === 'scheduled' && !isTimeExpired;
    const isEndingSoon = !isEnded && !isScheduled && endMs - now < 3600000;
    return { isEnded, isScheduled, isEndingSoon, remainingText: isEnded ? 'Ended' : formatTimeRemaining(endTime) };
}

export function slugify(text: string): string {
    return text
        .toLowerCase()
        .trim()
        .replace(/[^\w\s-]/g, '')
        .replace(/[\s_-]+/g, '-')
        .replace(/^-+|-+$/g, '');
}
