CREATE TABLE quotes (
 id TEXT PRIMARY KEY,
 pickup TEXT NOT NULL CHECK(length(pickup) BETWEEN 1 AND 200),
 destination TEXT NOT NULL CHECK(length(destination) BETWEEN 1 AND 200),
 pickup_time TEXT NOT NULL,
 passengers INTEGER NOT NULL CHECK(passengers BETWEEN 1 AND 4),
 distance_miles REAL NOT NULL CHECK(distance_miles > 0 AND distance_miles <= 300),
 duration_minutes REAL NOT NULL CHECK(duration_minutes > 0 AND duration_minutes <= 720),
 fare_cents INTEGER NOT NULL CHECK(fare_cents >= 0),
 expires_at INTEGER NOT NULL,
 idempotency_hash TEXT NOT NULL UNIQUE,
 request_hash TEXT NOT NULL
);
CREATE TABLE bookings (
 id TEXT PRIMARY KEY,
 quote_id TEXT NOT NULL UNIQUE REFERENCES quotes(id),
 customer_name TEXT NOT NULL CHECK(length(customer_name) BETWEEN 1 AND 100),
 contact TEXT NOT NULL CHECK(length(contact) BETWEEN 1 AND 150),
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','accepted','declined','completed','cancelled')),
 created_at INTEGER NOT NULL,
 idempotency_hash TEXT NOT NULL UNIQUE,
 request_hash TEXT NOT NULL
);
CREATE INDEX bookings_status ON bookings(status, created_at);
CREATE INDEX quotes_expiry ON quotes(expires_at);

-- Per-minute counters are atomic D1 upserts. Addresses are hashed before storage.
CREATE TABLE rate_limits (
 key_hash TEXT PRIMARY KEY,
 window_start INTEGER NOT NULL,
 request_count INTEGER NOT NULL CHECK(request_count > 0)
);
CREATE INDEX rate_limits_window ON rate_limits(window_start);
