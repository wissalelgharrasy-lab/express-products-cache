import express from 'express';
import { performance } from 'node:perf_hooks';

export function createApp({ products, redis, fetchProducts = fetch, ttl = 60 }) {
  const app = express();
  const prefix = 'products:';
  const versionKey = prefix + 'version';

  // Les clés contiennent l'URL complète, paramètres de pagination inclus.
  app.use('/products', (req, res, next) => {
    req.startTime = performance.now();
    next();
  });

  const sendProducts = (req, res, data, cache) => res.json({
    ...data, cache, duration: Number((performance.now() - req.startTime).toFixed(3))
  });

  app.get('/seed/products', async (req, res) => {
    const response = await fetchProducts('https://dummyjson.com/products?limit=0');
    if (!response.ok) return res.status(502).json({ error: 'DummyJSON indisponible' });
    const data = await response.json();
    // Un index unique sur id, combiné à upsert, empêche les doublons.
    const result = data.products.length ? await products.bulkWrite(
      data.products.map(product => ({
        updateOne: {
          filter: { id: product.id },
          update: { $setOnInsert: product },
          upsert: true
        }
      })), { ordered: false }
    ) : { upsertedCount: 0 };
    if (result.upsertedCount > 0) await redis.incr(versionKey);
    res.json({
      total: data.products.length,
      inserted: result.upsertedCount,
      alreadyExists: data.products.length - result.upsertedCount
    });
  });

  app.get('/products', async (req, res) => {
    const parse = (value, fallback) => {
      if (value === undefined) return fallback;
      if (typeof value !== 'string' || !/^\d+$/.test(value)) return NaN;
      return Number(value);
    };
    const limit = parse(req.query.limit, 10);
    const skip = parse(req.query.skip, 0);
    if (!Number.isSafeInteger(limit) || !Number.isSafeInteger(skip)
      || limit < 1 || limit > 1000 || skip < 0) {
      return res.status(400).json({ error: 'limit doit être compris entre 1 et 1000 et skip doit être positif ou nul.' });
    }

    const version = await redis.get(versionKey) || '0';
    const key = prefix + version + ':' + req.originalUrl;
    const cached = await redis.get(key);
    if (cached !== null) return sendProducts(req, res, JSON.parse(cached), 'HIT');

    const [items, total] = await Promise.all([
      products.find({}, { projection: { _id: 0 } }).sort({ id: 1 }).skip(skip).limit(limit).toArray(),
      products.countDocuments()
    ]);
    const data = { products: items, total, limit, skip };
    await redis.set(key, JSON.stringify(data), { EX: ttl });
    return sendProducts(req, res, data, 'MISS');
  });

  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  });
  return app;
}
