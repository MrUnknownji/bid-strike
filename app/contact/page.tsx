'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Mail, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';

export default function ContactPage() {
    const [isLoading, setIsLoading] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [error, setError] = useState('');

    const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setIsLoading(true);
        setError('');

        const formData = new FormData(e.currentTarget);
        const data = {
            type: 'contact',
            email: formData.get('email'),
            message: formData.get('message'),
            context: `Name: ${formData.get('name')}`,
        };

        try {
            const res = await fetch('/api/feedback', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            });

            const json = await res.json().catch(() => ({}));
            if (res.ok) {
                setSubmitted(true);
            } else {
                setError(json.error || 'Failed to send message. Please try again.');
            }
        } catch {
            setError('Something went wrong. Please try again.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="max-w-4xl mx-auto px-4 py-12">
            <div className="mb-8">
                <h1 className="font-display text-3xl sm:text-4xl font-semibold mb-2">Contact support</h1>
                <p className="text-muted-foreground text-sm sm:text-base">
                    Questions about an auction lot, technical feedback, or platform inquiries.
                </p>
            </div>

            <div className="grid md:grid-cols-2 gap-8">
                <div className="space-y-6">
                    <Card className="border-border">
                        <CardHeader>
                            <CardTitle className="text-lg">Direct channel</CardTitle>
                            <CardDescription>
                                Messages sent through this form are stored in the platform feedback queue.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4 text-sm">
                            <div className="flex items-center gap-3 text-muted-foreground">
                                <Mail className="w-4 h-4 shrink-0 text-primary" />
                                <span>sandeepkhati788@gmail.com</span>
                            </div>
                            <div className="flex items-start gap-3 text-muted-foreground">
                                <ShieldCheck className="w-4 h-4 shrink-0 text-primary mt-0.5" />
                                <span>
                                    Please do not submit passwords, API keys, or real payment card numbers through support forms.
                                </span>
                            </div>
                        </CardContent>
                    </Card>
                </div>

                <Card className="border-border">
                    <CardHeader>
                        <CardTitle className="text-lg">Send a message</CardTitle>
                    </CardHeader>
                    <CardContent>
                        {submitted ? (
                            <div className="flex flex-col items-center justify-center py-8 text-center space-y-4">
                                <div className="w-12 h-12 bg-[var(--success)]/15 rounded-full flex items-center justify-center text-[var(--success)]">
                                    <CheckCircle2 className="w-6 h-6" />
                                </div>
                                <div>
                                    <h3 className="font-semibold text-lg">Message received</h3>
                                    <p className="text-sm text-muted-foreground mt-1">
                                        Thank you for reaching out. Your message has been logged.
                                    </p>
                                </div>
                                <Button onClick={() => setSubmitted(false)} variant="outline" size="sm">
                                    Send another message
                                </Button>
                            </div>
                        ) : (
                            <form onSubmit={handleSubmit} className="space-y-4">
                                {error && (
                                    <div role="alert" className="p-3 text-sm text-destructive bg-destructive/10 rounded-md">
                                        {error}
                                    </div>
                                )}
                                <div className="space-y-1.5">
                                    <Label htmlFor="name">Name</Label>
                                    <Input id="name" name="name" required placeholder="Your name" />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="email">Email</Label>
                                    <Input id="email" name="email" type="email" required placeholder="you@example.com" />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="message">Message</Label>
                                    <Textarea
                                        id="message"
                                        name="message"
                                        required
                                        minLength={5}
                                        placeholder="How can we help?"
                                        rows={5}
                                    />
                                </div>
                                <Button type="submit" disabled={isLoading} className="w-full">
                                    {isLoading ? (
                                        <>
                                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                            Sending...
                                        </>
                                    ) : (
                                        'Send message'
                                    )}
                                </Button>
                            </form>
                        )}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
