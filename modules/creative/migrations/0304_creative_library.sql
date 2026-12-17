-- One private, bounded snapshot per personal installation. Never published or scheduled.
CREATE TABLE creative_library (
  singleton boolean PRIMARY KEY CHECK (singleton),
  revision bigint NOT NULL CHECK (revision BETWEEN 0 AND 9007199254740991),
  cards jsonb NOT NULL CHECK (jsonb_typeof(cards) = 'array' AND jsonb_array_length(cards) <= 500)
);
