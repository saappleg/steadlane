CREATE TABLE quotes (
 id TEXT PRIMARY KEY, pickup TEXT NOT NULL, destination TEXT NOT NULL,
 pickup_time TEXT NOT NULL, passengers INTEGER NOT NULL CHECK(passengers BETWEEN 1 AND 4),
 distance_miles REAL NOT NULL, duration_minutes REAL NOT NULL,
 fare_cents INTEGER NOT NULL CHECK(fare_cents >= 0), expires_at INTEGER NOT NULL
);
CREATE TABLE bookings (
 id TEXT PRIMARY KEY, quote_id TEXT NOT NULL UNIQUE REFERENCES quotes(id),
 customer_name TEXT NOT NULL, contact TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','accepted','declined','completed','cancelled')),
 created_at INTEGER NOT NULL
);
CREATE INDEX bookings_status ON bookings(status, created_at);
