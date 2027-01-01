'use client';

import { useEffect, useState } from 'react';

interface CountdownTimerProps {
    endTime: string;
    onEnd?: () => void;
    isClosed?: boolean;
    closedLabel?: string;
}

function computeRemaining(endTime: string) {
    const end = new Date(endTime).getTime();
    const diff = end - Date.now();

    if (diff <= 0 || Number.isNaN(diff)) {
        return { days: 0, hours: 0, minutes: 0, seconds: 0, isEnded: true, isUrgent: false };
    }

    return {
        days: Math.floor(diff / (1000 * 60 * 60 * 24)),
        hours: Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)),
        minutes: Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60)),
        seconds: Math.floor((diff % (1000 * 60)) / 1000),
        isEnded: false,
        isUrgent: diff < 3600000,
    };
}

function TimeBox({ value, label, isUrgent }: { value: number; label: string; isUrgent: boolean }) {
    return (
        <div
            className={`px-2.5 py-1.5 rounded-md text-center min-w-[48px] border ${
                isUrgent
                    ? 'bg-[var(--live)]/10 border-[var(--live)]/30'
                    : 'bg-muted/70 border-border'
            }`}
        >
            <span
                suppressHydrationWarning
                className={`text-lg font-semibold font-mono tabular-nums block leading-tight ${
                    isUrgent ? 'text-[var(--live)]' : 'text-foreground'
                }`}
            >
                {String(value).padStart(2, '0')}
            </span>
            <span className="text-[11px] block text-muted-foreground leading-none mt-0.5">
                {label}
            </span>
        </div>
    );
}

export default function CountdownTimer({
    endTime,
    onEnd,
    isClosed = false,
    closedLabel = 'Ended',
}: CountdownTimerProps) {
    const [state, setState] = useState(() => computeRemaining(endTime));

    useEffect(() => {
        if (isClosed) return;

        const update = () => {
            const next = computeRemaining(endTime);
            setState(next);
            if (next.isEnded) {
                onEnd?.();
            }
        };

        update();
        const timer = setInterval(update, 1000);
        return () => clearInterval(timer);
    }, [endTime, onEnd, isClosed]);

    if (isClosed || state.isEnded) {
        return (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-muted text-muted-foreground border border-border">
                <span className="w-2 h-2 rounded-full bg-muted-foreground/60" />
                <span className="font-medium text-sm">{isClosed ? closedLabel : 'Ended'}</span>
            </div>
        );
    }

    return (
        <div className="flex gap-1.5" aria-label="Time remaining">
            {state.days > 0 && <TimeBox value={state.days} label="d" isUrgent={state.isUrgent} />}
            <TimeBox value={state.hours} label="h" isUrgent={state.isUrgent} />
            <TimeBox value={state.minutes} label="m" isUrgent={state.isUrgent} />
            <TimeBox value={state.seconds} label="s" isUrgent={state.isUrgent} />
        </div>
    );
}
