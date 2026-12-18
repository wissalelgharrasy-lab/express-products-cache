# API de produits — Express, MongoDB et Redis

API REST permettant d'importer les produits de DummyJSON dans MongoDB, de les consulter avec pagination et d'accélérer les lectures grâce à Redis.

## Installation

Prérequis : Node.js 20 ou supérieur, MongoDB et Redis. Pour démarrer les deux services avec Docker Compose :

```bash
docker compose up -d
npm install
npm start
```

Sans Docker, démarrer MongoDB et Redis localement avant de lancer l'application.

Configuration facultative par variables d'environnement :

| Variable | Valeur par défaut |
|---|---|
| PORT | 3000 |
| MONGO_URI | mongodb://localhost:27017 |
| MONGO_DB | products_db |
| REDIS_URL | redis://localhost:6379 |

## Endpoints

### GET /seed/products

Importe tous les produits depuis `https://dummyjson.com/products?limit=0`.
Un index unique sur `id` et une opération upsert assurent que les produits déjà présents ne sont pas dupliqués ni modifiés.

```bash
curl http://localhost:3000/seed/products
```

Réponse : `total`, `inserted`, `alreadyExists`.

### GET /products?limit=5&skip=0

- `limit` : nombre maximal de produits (par défaut 10, entre 1 et 1000).
- `skip` : nombre de produits à ignorer (par défaut 0).
- Les produits sont triés par identifiant.
- `cache` : MISS si la réponse vient de MongoDB, HIT si elle vient de Redis.
- `duration` : durée de traitement de la requête, en millisecondes, mesurée côté serveur.

```bash
curl "http://localhost:3000/products?limit=5&skip=0"
curl "http://localhost:3000/products?limit=5&skip=0"
curl "http://localhost:3000/products?limit=5&skip=5"
```

La première requête renvoie MISS, la deuxième HIT (avant expiration), la troisième MISS si cette URL n'est pas encore en cache.

Exemple de structure de réponse (données illustratives) :

```json
{
  "products": [{"id": 1, "title": "Exemple"}],
  "total": 1,
  "limit": 5,
  "skip": 0,
  "cache": "MISS",
  "duration": 4.521
}
```

## Fonctionnement du cache

La clé Redis comprend l'URL complète de la requête (y compris les paramètres) et une version du cache. Une réponse absente est chargée depuis MongoDB puis stockée dans Redis pendant 60 secondes. Lors de l'insertion de nouveaux produits, la version est incrémentée pour invalider les anciennes réponses, qui expirent naturellement. La durée et l'état du cache ne sont jamais mis en cache : ils sont recalculés à chaque requête.

## Tests

```bash
npm test
```

Les tests utilisent des substituts en mémoire pour MongoDB, Redis et DummyJSON, et effectuent de vraies requêtes HTTP vers Express.
