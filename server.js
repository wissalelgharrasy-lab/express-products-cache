import { MongoClient } from 'mongodb';
import { createClient } from 'redis';
import { createApp } from './app.js';

const mongo = new MongoClient(process.env.MONGO_URI || 'mongodb://localhost:27017');
const redis = createClient({ url: process.env.REDIS_URL || 'redis://localhost:6379' });
redis.on('error', err => console.error('Redis:', err.message));
let server;

async function start() {
  await mongo.connect();
  const products = mongo.db(process.env.MONGO_DB || 'products_db').collection('products');
  await products.createIndex({ id: 1 }, { unique: true });
  await redis.connect();
  const app = createApp({ products, redis, ttl: 60 });
  const port = Number(process.env.PORT || 3000);
  server = app.listen(port, () => console.log('API disponible sur http://localhost:' + port));
}

async function shutdown() {
  if (server) await new Promise(resolve => server.close(resolve));
  if (redis.isOpen) await redis.quit();
  await mongo.close();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
start().catch(async err => {
  console.error(err);
  await shutdown();
  process.exitCode = 1;
});
