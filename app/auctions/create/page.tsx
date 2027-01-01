'use client';

import { useState, useCallback, useEffect, memo, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import ImageUploader from '@/components/common/ImageUploader';
import ImagePreview, { PreviewImage } from '@/components/common/ImagePreview';
import SuggestionDialog from '@/components/common/SuggestionDialog';
import { uploadMultipleToCloudinary } from '@/lib/utils/cloudinary';
import { useAuth } from '@/context/AuthContext';
import { ImageIcon, AlertCircle, Clock, DollarSign, Tag, Loader2, ShieldCheck, Link2 } from 'lucide-react';

const CONDITIONS = [
    { value: 'new', label: 'New' },
    { value: 'like-new', label: 'Like New' },
    { value: 'good', label: 'Good' },
    { value: 'fair', label: 'Fair' },
    { value: 'poor', label: 'Poor' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = Array.from({ length: 31 }, (_, i) => (i + 1).toString());
const HOURS = Array.from({ length: 24 }, (_, i) => i.toString().padStart(2, '0'));
const MINUTES = ['00', '15', '30', '45'];

interface Category {
    _id: string;
    name: string;
    subcategories: { _id: string; name: string }[];
}

interface ScheduleState {
    startMonth: string;
    startDay: string;
    startYear: string;
    startHour: string;
    startMinute: string;
    endMonth: string;
    endDay: string;
    endYear: string;
    endHour: string;
    endMinute: string;
}

const MemoizedImageUploader = memo(function MemoizedImageUploader({
    onImagesSelect,
}: {
    onImagesSelect: (files: File[]) => void;
}) {
    return <ImageUploader onImagesSelect={onImagesSelect} maxFiles={10} />;
});

const MemoizedImagePreview = memo(function MemoizedImagePreview({
    images,
    thumbnailId,
    onThumbnailChange,
    onRemove,
}: {
    images: PreviewImage[];
    thumbnailId: string | null;
    onThumbnailChange: (id: string) => void;
    onRemove: (id: string) => void;
}) {
    return (
        <ImagePreview
            images={images}
            thumbnailId={thumbnailId}
            onThumbnailChange={onThumbnailChange}
            onRemove={onRemove}
        />
    );
});

const DateTimeRow = memo(function DateTimeRow({
    label,
    prefix,
    values,
    onDateChange,
    years,
}: {
    label: string;
    prefix: 'start' | 'end';
    values: ScheduleState;
    onDateChange: (field: keyof ScheduleState, value: string) => void;
    years: string[];
}) {
    return (
        <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium w-14 shrink-0">{label}</span>
            <Select
                value={values[`${prefix}Month`]}
                onValueChange={(v) => onDateChange(`${prefix}Month`, v)}
            >
                <SelectTrigger className="w-[82px]">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {MONTHS.map((m, i) => (
                        <SelectItem key={m} value={(i + 1).toString()}>
                            {m}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <Select
                value={values[`${prefix}Day`]}
                onValueChange={(v) => onDateChange(`${prefix}Day`, v)}
            >
                <SelectTrigger className="w-[68px]">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {DAYS.map((d) => (
                        <SelectItem key={d} value={d}>
                            {d}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <Select
                value={values[`${prefix}Year`]}
                onValueChange={(v) => onDateChange(`${prefix}Year`, v)}
            >
                <SelectTrigger className="w-[92px]">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {years.map((y) => (
                        <SelectItem key={y} value={y}>
                            {y}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <span className="text-muted-foreground text-xs">at</span>
            <Select
                value={values[`${prefix}Hour`]}
                onValueChange={(v) => onDateChange(`${prefix}Hour`, v)}
            >
                <SelectTrigger className="w-[68px]">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {HOURS.map((h) => (
                        <SelectItem key={h} value={h}>
                            {h}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <span className="text-muted-foreground">:</span>
            <Select
                value={values[`${prefix}Minute`]}
                onValueChange={(v) => onDateChange(`${prefix}Minute`, v)}
            >
                <SelectTrigger className="w-[68px]">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {MINUTES.map((m) => (
                        <SelectItem key={m} value={m}>
                            {m}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
});

const CategorySelects = memo(function CategorySelects({
    categories,
    selectedCategory,
    selectedSubcategory,
    onCategoryChange,
    onSubcategoryChange,
}: {
    categories: Category[];
    selectedCategory: string;
    selectedSubcategory: string;
    onCategoryChange: (v: string) => void;
    onSubcategoryChange: (v: string) => void;
}) {
    const activeCat = categories.find((c) => c._id === selectedCategory);
    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
                <Label className="text-sm">Category</Label>
                <Select value={selectedCategory} onValueChange={onCategoryChange}>
                    <SelectTrigger>
                        <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent className="z-[60]">
                        {categories.length > 0 ? (
                            categories.map((cat) => (
                                <SelectItem key={cat._id} value={cat._id}>
                                    {cat.name}
                                </SelectItem>
                            ))
                        ) : (
                            <SelectItem value="empty_categories">No categories available</SelectItem>
                        )}
                    </SelectContent>
                </Select>
            </div>
            {selectedCategory &&
            selectedCategory !== 'empty_categories' &&
            activeCat &&
            activeCat.subcategories.length > 0 ? (
                <div className="space-y-1.5">
                    <Label className="text-sm">Subcategory</Label>
                    <Select value={selectedSubcategory} onValueChange={onSubcategoryChange}>
                        <SelectTrigger>
                            <SelectValue placeholder="Select subcategory" />
                        </SelectTrigger>
                        <SelectContent className="z-[60]">
                            {activeCat.subcategories.map((sub) => (
                                <SelectItem key={sub._id} value={sub._id}>
                                    {sub.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            ) : null}
            <div className="col-span-1 md:col-span-2">
                <SuggestionDialog />
            </div>
        </div>
    );
});

export default function CreateAuctionPage() {
    const router = useRouter();
    const { user, isLoading: authLoading } = useAuth();
    const [isLoading, setIsLoading] = useState(false);
    const [uploadProgress, setUploadProgress] = useState<string>('');
    const [error, setError] = useState('');
    const [images, setImages] = useState<PreviewImage[]>([]);
    const [imageUrlInput, setImageUrlInput] = useState('');
    const [thumbnailId, setThumbnailId] = useState<string | null>(null);
    const [categories, setCategories] = useState<Category[]>([]);
    const [selectedCategory, setSelectedCategory] = useState<string>('');
    const [selectedSubcategory, setSelectedSubcategory] = useState<string>('');

    const defaultDates = useMemo(() => {
        const start = new Date();
        const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
        return { start, end };
    }, []);

    const years = useMemo(
        () => Array.from({ length: 6 }, (_, i) => (defaultDates.start.getFullYear() + i).toString()),
        [defaultDates]
    );

    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [condition, setCondition] = useState('new');
    const [startingPrice, setStartingPrice] = useState('');
    const [bidIncrement, setBidIncrement] = useState('5');
    const [reservePrice, setReservePrice] = useState('');
    const [buyNowPrice, setBuyNowPrice] = useState('');
    const [autoExtend, setAutoExtend] = useState(true);

    const [schedule, setSchedule] = useState<ScheduleState>({
        startMonth: (defaultDates.start.getMonth() + 1).toString(),
        startDay: defaultDates.start.getDate().toString(),
        startYear: defaultDates.start.getFullYear().toString(),
        startHour: defaultDates.start.getHours().toString().padStart(2, '0'),
        startMinute: '00',
        endMonth: (defaultDates.end.getMonth() + 1).toString(),
        endDay: defaultDates.end.getDate().toString(),
        endYear: defaultDates.end.getFullYear().toString(),
        endHour: defaultDates.end.getHours().toString().padStart(2, '0'),
        endMinute: '00',
    });

    useEffect(() => {
        fetch('/api/categories')
            .then((res) => res.json())
            .then((data) => {
                if (data.categories && Array.isArray(data.categories)) {
                    setCategories(data.categories);
                }
            })
            .catch(() => {});
    }, []);

    const handleImagesSelect = useCallback(
        (files: File[]) => {
            const newImages: PreviewImage[] = files.map((file) => ({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
                file,
                url: URL.createObjectURL(file),
            }));

            setImages((prev) => {
                const updated = [...prev, ...newImages];
                if (!thumbnailId && updated.length > 0) {
                    setThumbnailId(updated[0].id);
                }
                return updated;
            });
        },
        [thumbnailId]
    );

    const handleAddImageUrl = () => {
        const trimmed = imageUrlInput.trim();
        if (!trimmed) return;
        try {
            const parsed = new URL(trimmed);
            if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
                setError('Image URL must start with http:// or https://');
                return;
            }
        } catch {
            setError('Please enter a valid image URL');
            return;
        }
        const entry: PreviewImage = {
            id: `url-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            url: trimmed,
        };
        setImages((prev) => {
            const updated = [...prev, entry];
            if (!thumbnailId) setThumbnailId(entry.id);
            return updated;
        });
        setImageUrlInput('');
        setError('');
    };

    const handleRemoveImage = useCallback(
        (id: string) => {
            setImages((prev) => {
                const updated = prev.filter((img) => img.id !== id);
                if (thumbnailId === id && updated.length > 0) {
                    setThumbnailId(updated[0].id);
                } else if (updated.length === 0) {
                    setThumbnailId(null);
                }
                return updated;
            });
        },
        [thumbnailId]
    );

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');

        if (!selectedCategory || selectedCategory === 'empty_categories') {
            setError('Please select a category');
            return;
        }

        const selectedCatObj = categories.find((c) => c._id === selectedCategory);
        if (selectedCatObj && selectedCatObj.subcategories.length > 0 && !selectedSubcategory) {
            setError('Please select a subcategory');
            return;
        }

        const startTime = new Date(
            Number.parseInt(schedule.startYear, 10),
            Number.parseInt(schedule.startMonth, 10) - 1,
            Number.parseInt(schedule.startDay, 10),
            Number.parseInt(schedule.startHour, 10),
            Number.parseInt(schedule.startMinute, 10)
        );

        const endTime = new Date(
            Number.parseInt(schedule.endYear, 10),
            Number.parseInt(schedule.endMonth, 10) - 1,
            Number.parseInt(schedule.endDay, 10),
            Number.parseInt(schedule.endHour, 10),
            Number.parseInt(schedule.endMinute, 10)
        );

        if (endTime <= startTime) {
            setError('Auction end time must be after start time.');
            return;
        }

        const token = localStorage.getItem('accessToken');
        if (!user && !token) {
            router.push('/login');
            return;
        }

        setIsLoading(true);
        setUploadProgress('Preparing images...');

        try {
            const filesToUpload = images.filter((img) => img.file).map((img) => img.file as File);
            const directUrls = images.filter((img) => !img.file).map((img) => img.url);
            let uploadedUrls: string[] = [];

            if (filesToUpload.length > 0) {
                const uploadResults = await uploadMultipleToCloudinary(
                    filesToUpload,
                    (completed, total) => setUploadProgress(`Uploading ${completed}/${total} images...`)
                );
                uploadedUrls = uploadResults.map((r) => r.url);
            }

            const imageUrls = [...directUrls, ...uploadedUrls];
            setUploadProgress('Publishing lot...');
            const thumbnailIndex = images.findIndex((img) => img.id === thumbnailId);

            const res = await fetch('/api/auctions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token && { Authorization: `Bearer ${token}` }),
                },
                credentials: 'same-origin',
                body: JSON.stringify({
                    title,
                    description,
                    condition,
                    category: selectedSubcategory || selectedCategory || undefined,
                    startingPrice: Number.parseFloat(startingPrice),
                    bidIncrement: Number.parseFloat(bidIncrement),
                    reservePrice: reservePrice ? Number.parseFloat(reservePrice) : undefined,
                    buyNowPrice: buyNowPrice ? Number.parseFloat(buyNowPrice) : undefined,
                    autoExtend,
                    startTime,
                    endTime,
                    images: imageUrls,
                    thumbnailIndex: thumbnailIndex >= 0 ? thumbnailIndex : 0,
                }),
            });

            const data = await res.json();

            if (!res.ok) {
                setError(data.error || 'Failed to create auction');
                return;
            }

            router.push(`/auctions/${data.auction._id}`);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Something went wrong');
        } finally {
            setIsLoading(false);
            setUploadProgress('');
        }
    };

    const handleCategoryChange = useCallback((v: string) => {
        if (v === 'empty_categories') return;
        setSelectedCategory(v);
        setSelectedSubcategory('');
    }, []);

    const handleSubcategoryChange = useCallback((v: string) => {
        setSelectedSubcategory(v);
    }, []);

    const handleDateChange = useCallback((field: keyof ScheduleState, value: string) => {
        setSchedule((prev) => ({ ...prev, [field]: value }));
    }, []);

    if (!authLoading && !user) {
        return (
            <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
                <h1 className="font-display text-3xl font-semibold">Sign in to list an item</h1>
                <p className="text-sm text-muted-foreground">
                    Create a seller account or sign in to publish timed auctions on BidStrike.
                </p>
                <div className="flex justify-center gap-3">
                    <Link href="/login">
                        <Button>Sign in</Button>
                    </Link>
                    <Link href="/register">
                        <Button variant="outline">Create account</Button>
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <div className="max-w-3xl mx-auto px-4 py-8 sm:py-10">
            <div className="mb-6">
                <h1 className="font-display text-3xl font-semibold mb-1">List an auction lot</h1>
                <p className="text-muted-foreground text-sm">
                    Set transparent opening bids, increments, schedule, and anti-sniping rules.
                </p>
            </div>

            {error && (
                <div role="alert" className="flex items-center gap-2 p-3 mb-4 text-sm text-destructive bg-destructive/10 rounded-lg border border-destructive/20">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {error}
                </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
                <Card className="border-border">
                    <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-base">
                            <ImageIcon className="w-4 h-4 text-primary" />
                            Lot imagery
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <MemoizedImageUploader onImagesSelect={handleImagesSelect} />
                        <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                                <Link2 className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                                <Input
                                    type="url"
                                    value={imageUrlInput}
                                    onChange={(e) => setImageUrlInput(e.target.value)}
                                    placeholder="Or paste a hosted image URL (https://...)"
                                    className="pl-9"
                                />
                            </div>
                            <Button type="button" variant="outline" size="sm" onClick={handleAddImageUrl}>
                                Add URL
                            </Button>
                        </div>
                        <MemoizedImagePreview
                            images={images}
                            thumbnailId={thumbnailId}
                            onThumbnailChange={setThumbnailId}
                            onRemove={handleRemoveImage}
                        />
                    </CardContent>
                </Card>

                <Card className="border-border">
                    <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Tag className="w-4 h-4 text-primary" />
                            Item specifications
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                            <div className="md:col-span-3 space-y-1.5">
                                <Label htmlFor="title" className="text-sm">
                                    Title
                                </Label>
                                <Input
                                    id="title"
                                    placeholder="e.g., Leica M6 35mm Rangefinder Camera"
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    required
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label className="text-sm">Condition</Label>
                                <Select value={condition} onValueChange={setCondition}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {CONDITIONS.map((c) => (
                                            <SelectItem key={c.value} value={c.value}>
                                                {c.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                        <CategorySelects
                            categories={categories}
                            selectedCategory={selectedCategory}
                            selectedSubcategory={selectedSubcategory}
                            onCategoryChange={handleCategoryChange}
                            onSubcategoryChange={handleSubcategoryChange}
                        />
                        <div className="space-y-1.5">
                            <Label htmlFor="description" className="text-sm">
                                Description
                            </Label>
                            <textarea
                                id="description"
                                className="flex min-h-[120px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                placeholder="Describe condition, provenance, included accessories, and defects..."
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                required
                            />
                        </div>
                    </CardContent>
                </Card>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <Card className="border-border">
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2 text-base">
                                <DollarSign className="w-4 h-4 text-primary" />
                                Pricing &amp; rules
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <Label htmlFor="startingPrice" className="text-sm">
                                        Opening bid
                                    </Label>
                                    <Input
                                        id="startingPrice"
                                        type="number"
                                        min="1"
                                        step="0.01"
                                        placeholder="50.00"
                                        value={startingPrice}
                                        onChange={(e) => setStartingPrice(e.target.value)}
                                        className="tabular-price"
                                        required
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="bidIncrement" className="text-sm">
                                        Min increment
                                    </Label>
                                    <Input
                                        id="bidIncrement"
                                        type="number"
                                        min="1"
                                        step="1"
                                        value={bidIncrement}
                                        onChange={(e) => setBidIncrement(e.target.value)}
                                        className="tabular-price"
                                        required
                                    />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <Label htmlFor="reservePrice" className="text-xs text-muted-foreground">
                                        Reserve price (optional)
                                    </Label>
                                    <Input
                                        id="reservePrice"
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        placeholder="Hidden floor"
                                        value={reservePrice}
                                        onChange={(e) => setReservePrice(e.target.value)}
                                        className="tabular-price"
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label htmlFor="buyNowPrice" className="text-xs text-muted-foreground">
                                        Buy now price (optional)
                                    </Label>
                                    <Input
                                        id="buyNowPrice"
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        placeholder="Instant close"
                                        value={buyNowPrice}
                                        onChange={(e) => setBuyNowPrice(e.target.value)}
                                        className="tabular-price"
                                    />
                                </div>
                            </div>

                            <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={autoExtend}
                                    onChange={(e) => setAutoExtend(e.target.checked)}
                                    className="mt-0.5 rounded border-border"
                                />
                                <span className="text-xs text-muted-foreground leading-relaxed">
                                    <span className="font-medium text-foreground inline-flex items-center gap-1">
                                        <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                                        Anti-sniping auto-extend:
                                    </span>{' '}
                                    extend closing time by 2 minutes when bids arrive in the final 2 minutes.
                                </span>
                            </label>
                        </CardContent>
                    </Card>

                    <Card className="border-border">
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2 text-base">
                                <Clock className="w-4 h-4 text-primary" />
                                Schedule
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <DateTimeRow
                                label="Starts"
                                prefix="start"
                                values={schedule}
                                onDateChange={handleDateChange}
                                years={years}
                            />
                            <DateTimeRow
                                label="Ends"
                                prefix="end"
                                values={schedule}
                                onDateChange={handleDateChange}
                                years={years}
                            />
                        </CardContent>
                    </Card>
                </div>

                <div className="flex justify-end gap-3 pt-2">
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => router.back()}
                        disabled={isLoading}
                    >
                        Cancel
                    </Button>
                    <Button type="submit" disabled={isLoading} className="min-w-[140px]">
                        {isLoading ? (
                            <>
                                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                {uploadProgress || 'Publishing...'}
                            </>
                        ) : (
                            'Publish auction'
                        )}
                    </Button>
                </div>
            </form>
        </div>
    );
}
