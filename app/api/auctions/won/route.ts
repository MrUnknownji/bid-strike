import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db/database';
import Auction from '@/lib/db/Auction';
import Transaction from '@/lib/db/Transaction';
import { getAuthenticatedUser } from '@/lib/middleware/auth';
import { updateAuctionStatuses } from '@/lib/services/auction-updater';

export async function GET(request: NextRequest) {
    try {
        const auth = await getAuthenticatedUser(request);
        if ('error' in auth) return auth.error;

        await connectDB();
        await updateAuctionStatuses();

        const wonAuctions = await Auction.find({
            winner: auth.user._id,
            status: 'sold',
        })
            .select('-reservePrice')
            .populate('seller', 'username avatar rating')
            .sort('-endTime')
            .limit(50)
            .lean();

        const auctionIds = wonAuctions.map((a) => a._id);
        const transactions = await Transaction.find({
            auction: { $in: auctionIds },
            buyer: auth.user._id,
        })
            .select('auction paymentStatus paymentMethod createdAt')
            .lean();

        const txByAuction = new Map(
            transactions.map((tx) => [tx.auction.toString(), tx])
        );

        const auctions = wonAuctions.map((auction) => {
            const tx = txByAuction.get(auction._id.toString());
            return {
                ...auction,
                paymentStatus: tx?.paymentStatus || 'unpaid',
                paymentMethod: tx?.paymentMethod,
            };
        });

        return NextResponse.json({ auctions });
    } catch (error) {
        console.error('Get won auctions error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
