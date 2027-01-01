import mongoose from 'mongoose';

interface GlobalMongoose {
    conn: typeof mongoose | null;
    promise: Promise<typeof mongoose> | null;
}

declare global {
    var mongoose: GlobalMongoose | undefined;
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

export default connectDB;
