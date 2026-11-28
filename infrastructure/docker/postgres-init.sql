-- Ensure test database exists alongside primary edusphere database
SELECT 'CREATE DATABASE edusphere_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'edusphere_test')\gexec

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
