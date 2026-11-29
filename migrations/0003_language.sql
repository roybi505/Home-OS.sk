ALTER TABLE users ADD COLUMN language TEXT NOT NULL DEFAULT 'he' CHECK(language IN ('he','en'));
