'use client';

import { useEffect, useState } from 'react';

interface CountdownTimerProps {
    endTime: string;
    onEnd?: () => void;
    isClosed?: boolean;
    closedLabel?: string;
    variant?: 'boxes' | 'inline';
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
            className={`px-2.5 py-1.5 rounded-[2px] text-center min-w-[46px] border ${
                isUrgent
                    ? 'bg-[var(--danger-soft)] border-destructive/40'
                    : 'bg-[var(--surface-alt)] border-border'
            }`}
        >
            <span
                suppressHydrationWarning
                className={`text-base font-bold font-mono tabular-nums block leading-tight ${
                    isUrgent ? 'text-destructive' : 'text-foreground'
                }`}
            >
                {String(value).padStart(2, '0')}
            </span>
            <span className="text-[10.5px] block text-muted-foreground leading-none mt-0.5">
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
    variant = 'boxes',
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
        const label = isClosed ? closedLabel : 'Ended';
        if (variant === 'inline') {
            return (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] bg-white/12 text-current font-mono text-sm font-bold tracking-wide uppercase">
                    <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />
                    {label}
                </span>
            );
        }
        return (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-muted text-muted-foreground border border-border">
                <span className="w-2 h-2 rounded-full bg-muted-foreground/60" />
                <span className="font-semibold text-sm">{label}</span>
            </div>
        );
    }

    if (variant === 'inline') {
        const hh = String(state.hours).padStart(2, '0');
        const mm = String(state.minutes).padStart(2, '0');
        const ss = String(state.seconds).padStart(2, '0');
        const text = state.days > 0 ? `${state.days}d ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;

        return (
            <span
                suppressHydrationWarning
                aria-label="Time remaining"
                className={`font-mono tabular-nums text-xl font-bold leading-tight ${
                    state.isUrgent ? 'text-amber-300' : 'text-current'
                }`}
            >
                {text}
            </span>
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
