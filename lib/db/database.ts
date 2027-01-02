import mongoose from 'mongoose';

export type TransactionSupportResult =
    | { status: 'supported'; topology: 'replica_set' | 'mongos' }
    | { status: 'unsupported'; reason: 'standalone' }
    | { status: 'unavailable'; reason: string };

interface GlobalMongoose {
    conn: typeof mongoose | null;
    promise: Promise<typeof mongoose> | null;
    txSupportKey?: string;
    txSupport?: Extract<TransactionSupportResult, { status: 'supported' | 'unsupported' }>;
}

declare global {
    var mongoose: GlobalMongoose | undefined;
}

export class TransactionsUnavailableError extends Error {
    code: 'TRANSACTIONS_UNSUPPORTED' | 'TRANSACTIONS_UNAVAILABLE';
    httpStatus = 503;

    constructor(code: 'TRANSACTIONS_UNSUPPORTED' | 'TRANSACTIONS_UNAVAILABLE', message: string) {
        super(message);
        this.name = 'TransactionsUnavailableError';
        this.code = code;
    }
}

const connectionOptions = {
    bufferCommands: false,
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    connectTimeoutMS: 10000,
};

async function registerModels() {
    await import('@/lib/db/User');
    await import('@/lib/db/Auction');
    await import('@/lib/db/Category');
    await import('@/lib/db/Bid');
    await import('@/lib/db/Settings');
    await import('@/lib/db/Feedback');
    await import('@/lib/db/Notification');
    await import('@/lib/db/Review');
    await import('@/lib/db/Transaction');
}

export async function connectDB() {
    if (!global.mongoose) {
        global.mongoose = { conn: null, promise: null };
    }
    const cached = global.mongoose;

    if (cached.conn && mongoose.connection.readyState === 1) {
        return cached.conn;
    }

    if (mongoose.connection.readyState === 1) {
        cached.conn = mongoose;
        await registerModels();
        return mongoose;
    }

    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/bidstrike';

    if (!cached.promise) {
        cached.promise = mongoose.connect(mongoUri, connectionOptions).catch((err) => {
            cached.promise = null;
            throw err;
        });
    }

    try {
        cached.conn = await cached.promise;
        await registerModels();
        return cached.conn;
    } catch (error) {
        cached.promise = null;
        throw error;
    }
}

export function resetTransactionSupportCache() {
    if (global.mongoose) {
        global.mongoose.txSupportKey = undefined;
        global.mongoose.txSupport = undefined;
    }
}

/**
 * Checks whether the active MongoDB connection supports multi-document ACID transactions.
 * - Caches confirmed 'supported' (replica set / mongos) or confirmed 'unsupported' (standalone) per connection key.
 * - NEVER caches transient 'unavailable' errors (e.g. network blip, disconnected state, hello timeout) so callers retry safely.
 */
export async function checkMongoTransactionSupport(options?: {
    helloRunner?: () => Promise<Record<string, unknown>>;
}): Promise<TransactionSupportResult> {
    if (!options?.helloRunner && (mongoose.connection.readyState !== 1 || !mongoose.connection.db)) {
        return { status: 'unavailable', reason: 'Database connection is not ready' };
    }

    const connKey = `${mongoose.connection.host}:${mongoose.connection.port}/${mongoose.connection.name}`;
    if (!global.mongoose) {
        global.mongoose = { conn: null, promise: null };
    }

    if (!options?.helloRunner && global.mongoose.txSupportKey === connKey && global.mongoose.txSupport) {
        return global.mongoose.txSupport;
    }

    try {
        const hello = options?.helloRunner
            ? await options.helloRunner()
            : await mongoose.connection.db!.admin().command({ hello: 1 });

        if (!hello || hello.ok !== 1) {
            // Ambiguous / unhealthy probe response -> do NOT cache as unsupported
            return { status: 'unavailable', reason: 'Database topology probe did not return ok=1' };
        }

        const isReplicaSet = Boolean(hello.setName);
        const isMongos = hello.msg === 'isdbgrid';

        const result: Extract<TransactionSupportResult, { status: 'supported' | 'unsupported' }> =
            isReplicaSet
                ? { status: 'supported', topology: 'replica_set' }
                : isMongos
                  ? { status: 'supported', topology: 'mongos' }
                  : { status: 'unsupported', reason: 'standalone' };

        if (!options?.helloRunner) {
            global.mongoose.txSupportKey = connKey;
            global.mongoose.txSupport = result;
        }
        return result;
    } catch (err) {
        // Transient probe failure -> NEVER cache as unsupported
        return {
            status: 'unavailable',
            reason: err instanceof Error ? err.message : 'Database topology probe failed',
        };
    }
}

/**
 * Requires confirmed MongoDB multi-document ACID transaction support for integrity-critical writes.
 * Fails closed with TransactionsUnavailableError (HTTP 503) on standalone or unreachable topology.
 */
export async function requireMongoTransactions(options?: {
    helloRunner?: () => Promise<Record<string, unknown>>;
}): Promise<{ topology: 'replica_set' | 'mongos' }> {
    const check = await checkMongoTransactionSupport(options);
    if (check.status === 'supported') {
        return { topology: check.topology };
    }
    if (check.status === 'unsupported') {
        throw new TransactionsUnavailableError(
            'TRANSACTIONS_UNSUPPORTED',
            'Atomic bidding and settlement require a MongoDB replica set (e.g., MongoDB Atlas or mongod --replSet). Standalone MongoDB is not supported for integrity-critical writes.'
        );
    }
    throw new TransactionsUnavailableError(
        'TRANSACTIONS_UNAVAILABLE',
        'Database transaction service is temporarily unavailable. Please retry in a moment.'
    );
}

export default connectDB;
