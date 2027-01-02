import { createServer, IncomingMessage, ServerResponse } from 'http';
import crypto from 'crypto';
import { Server } from 'socket.io';
import connectDB from '@/lib/db/database';
import { updateAuctionStatuses } from '@/lib/services/auction-updater';
import { signBroadcastPayload } from '@/lib/services/socketBroadcast';
import { isValidObjectId } from '@/lib/utils/security';

function verifyBroadcastSignature(rawBody: string, signature: string | undefined): boolean {
    if (!signature) return false;
    const expected = signBroadcastPayload(rawBody);
    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
}

const allowedOrigins = Array.from(
    new Set(
        [
            process.env.CLIENT_URL,
            process.env.NEXT_PUBLIC_APP_URL,
            'http://localhost:3000',
        ].filter(Boolean) as string[]
    )
);

let ioRef: Server | null = null;

const httpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.url === '/health' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', service: 'bidstrike-socket' }));
        return;
    }

    if (req.url === '/internal/broadcast' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        let size = 0;

        req.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > 32 * 1024) {
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });

        req.on('end', () => {
            const rawBody = Buffer.concat(chunks).toString('utf8');
            const signature = req.headers['x-bidstrike-signature'];
            const sigStr = Array.isArray(signature) ? signature[0] : signature;

            if (!verifyBroadcastSignature(rawBody, sigStr)) {
                res.writeHead(401, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Invalid broadcast signature' }));
                return;
            }

            try {
                const payload = JSON.parse(rawBody) as {
                    auctionId?: string;
                    bid?: {
                        amount: number;
                        bidder: string;
                        timestamp: string;
                        totalBids?: number;
                        endTime?: string;
                        status?: string;
                    };
                };

                if (!payload.auctionId || !payload.bid || !isValidObjectId(payload.auctionId)) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Invalid broadcast payload' }));
                    return;
                }

                ioRef?.to(`auction:${payload.auctionId}`).emit('bid-update', payload.bid);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ delivered: true }));
            } catch {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Malformed JSON' }));
            }
        });
        return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('BidStrike Socket.io server running');
});

const io = new Server(httpServer, {
    cors: {
        origin: allowedOrigins,
        methods: ['GET', 'POST'],
        credentials: true,
    },
});
ioRef = io;

// Initialize DB connection and background auction lifecycle sync
connectDB()
    .then(() => {
        console.log('Connected to MongoDB in socket server');
        updateAuctionStatuses({ force: true });

        setInterval(() => {
            updateAuctionStatuses({ force: true });
        }, 60 * 1000);
    })
    .catch((err) => {
        console.error('Failed to connect to MongoDB in socket server:', err);
    });

io.on('connection', (socket) => {
    socket.on('join-auction', (auctionId: unknown) => {
        if (typeof auctionId !== 'string' || !isValidObjectId(auctionId)) return;
        socket.join(`auction:${auctionId}`);
    });

    socket.on('leave-auction', (auctionId: unknown) => {
        if (typeof auctionId !== 'string' || !isValidObjectId(auctionId)) return;
        socket.leave(`auction:${auctionId}`);
    });

    // Note: Client-originated 'new-bid' events are intentionally ignored.
    // All bid-update broadcasts originate from the authenticated /api/bids server route
    // via HMAC-signed POST /internal/broadcast to prevent spoofed bids.
});

const PORT = Number(process.env.SOCKET_PORT || process.env.PORT || 3001);
const HOST = '0.0.0.0';

httpServer.listen(PORT, HOST, () => {
    console.log(`WebSocket server running on ${HOST}:${PORT}`);
    console.log(`Allowed origins: ${allowedOrigins.join(', ')}`);
});

export { io };
