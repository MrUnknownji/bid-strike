'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import AvatarPicker from '@/components/common/AvatarPicker';
import { uploadToCloudinary } from '@/lib/utils/cloudinary';
import { User, Mail, Phone, CheckCircle, AlertCircle } from 'lucide-react';

interface UserData {
    id: string;
    username: string;
    email: string;
    firstName?: string;
    lastName?: string;
    phone?: string;
    avatar?: string;
}

export default function ProfilePage() {
    const router = useRouter();
    const [user, setUser] = useState<UserData | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [message, setMessage] = useState({ type: '', text: '' });
    const [avatar, setAvatar] = useState<string | File>('');
    const [formData, setFormData] = useState({
        firstName: '',
        lastName: '',
        phone: '',
    });

    useEffect(() => {
        const token = localStorage.getItem('accessToken');
        if (!token) {
            router.push('/login');
            return;
        }

        const fetchUser = async () => {
            try {
                const res = await fetch('/api/auth/me', {
                    headers: { Authorization: `Bearer ${token}` },
                    credentials: 'same-origin',
                });

                if (!res.ok) {
                    router.push('/login');
                    return;
                }

                const data = await res.json();
                setUser(data.user);
                setAvatar(data.user.avatar || '');
                setFormData({
                    firstName: data.user.firstName || '',
                    lastName: data.user.lastName || '',
                    phone: data.user.phone || '',
                });
            } catch {
                router.push('/login');
            } finally {
                setIsLoading(false);
            }
        };

        fetchUser();
    }, [router]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setMessage({ type: '', text: '' });
        setIsSaving(true);

        const token = localStorage.getItem('accessToken');

        try {
            let avatarValue: string | undefined;
            if (typeof avatar === 'string') {
                avatarValue = avatar;
            } else {
                const uploaded = await uploadToCloudinary(avatar);
                avatarValue = uploaded.url;
            }

            const res = await fetch('/api/users', {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token && { Authorization: `Bearer ${token}` }),
                },
                credentials: 'same-origin',
                body: JSON.stringify({
                    ...formData,
                    avatar: avatarValue,
                }),
            });

            const data = await res.json();

            if (!res.ok) {
                setMessage({ type: 'error', text: data.error || 'Failed to update profile' });
                return;
            }

            if (avatarValue) setAvatar(avatarValue);
            setMessage({ type: 'success', text: 'Profile updated successfully' });
        } catch (err) {
            setMessage({
                type: 'error',
                text: err instanceof Error ? err.message : 'Something went wrong',
            });
        } finally {
            setIsSaving(false);
        }
    };

    if (isLoading) {
        return (
            <div className="max-w-2xl mx-auto px-4 py-8">
                <Skeleton className="h-10 w-48 mb-8" />
                <div className="space-y-6">
                    <Skeleton className="h-40 w-full rounded-xl" />
                    <Skeleton className="h-64 w-full rounded-xl" />
                </div>
            </div>
        );
    }

    if (!user) return null;

    return (
        <div className="max-w-2xl mx-auto px-4 py-10">
            <div className="mb-8">
                <h1 className="font-display text-3xl font-semibold tracking-tight mb-1.5">Your profile</h1>
                <p className="text-muted-foreground text-sm">
                    Manage your account details and public seller identity.
                </p>
            </div>

            {message.text && (
                <div
                    role="status"
                    className={`flex items-center gap-2 p-4 mb-6 text-sm rounded-lg border ${
                        message.type === 'error'
                            ? 'text-destructive bg-destructive/10 border-destructive/20'
                            : 'text-[var(--success)] bg-[var(--success)]/10 border-[var(--success)]/20'
                    }`}
                >
                    {message.type === 'error' ? (
                        <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    ) : (
                        <CheckCircle className="w-4 h-4 flex-shrink-0" />
                    )}
                    {message.text}
                </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
                <Card className="border-border">
                    <CardHeader className="pb-4">
                        <CardTitle className="text-base">Profile picture</CardTitle>
                        <CardDescription className="text-xs">
                            Upload a photo (requires Cloudinary config) or choose a preset avatar
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <AvatarPicker
                            currentAvatar={typeof avatar === 'string' ? avatar : undefined}
                            username={`${formData.firstName} ${formData.lastName}`.trim() || user.username}
                            onAvatarChange={setAvatar}
                        />
                    </CardContent>
                </Card>

                <Card className="border-border">
                    <CardHeader className="pb-4">
                        <CardTitle className="flex items-center gap-2 text-base">
                            <User className="w-4 h-4 text-primary" />
                            Account credentials
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1">
                            <p className="text-xs text-muted-foreground">Username</p>
                            <p className="font-medium text-sm">{user.username}</p>
                        </div>
                        <div className="space-y-1">
                            <p className="text-xs text-muted-foreground flex items-center gap-1">
                                <Mail className="w-3 h-3" /> Email
                            </p>
                            <p className="font-medium text-sm">{user.email}</p>
                        </div>
                    </CardContent>
                </Card>

                <Card className="border-border">
                    <CardHeader className="pb-4">
                        <CardTitle className="text-base">Personal details</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                                <Label htmlFor="firstName">First name</Label>
                                <Input
                                    id="firstName"
                                    placeholder="First name"
                                    value={formData.firstName}
                                    onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="lastName">Last name</Label>
                                <Input
                                    id="lastName"
                                    placeholder="Last name"
                                    value={formData.lastName}
                                    onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                                />
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="phone" className="flex items-center gap-1">
                                <Phone className="w-3 h-3" /> Phone number
                            </Label>
                            <Input
                                id="phone"
                                type="tel"
                                placeholder="+1 (555) 000-0000"
                                value={formData.phone}
                                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                            />
                        </div>
                    </CardContent>
                </Card>

                <Separator />

                <div className="flex justify-end">
                    <Button type="submit" disabled={isSaving} className="min-w-[130px]">
                        {isSaving ? 'Saving...' : 'Save changes'}
                    </Button>
                </div>
            </form>
        </div>
    );
}
