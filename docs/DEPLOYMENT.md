# EduSphere Deployment, Networking & Disaster Recovery Guide (Assessment 14)

## 1. Environment Configurations

| Environment | Topology | Database & Redis | TLS & Ingress |
| :--- | :--- | :--- | :--- |
| **Local Dev** | Next.js (`3000`), Express (`4000`), Worker, FastAPI (`8000`) | Isolated PostgreSQL 18 (`5435`) + Memurai/Redis (`6379`) via `dev-infra-start.ps1` | Local HTTP |
| **Test / CI** | Supertest + pytest + Vitest + Playwright | Isolated `edusphere_test` database | Local test runner |
| **Staging / Production** | Docker Compose / Container orchestrator behind Nginx reverse proxy | Private internal network (`edusphere_internal`) — PostgreSQL & Redis NOT exposed publicly | HTTPS/TLS terminated at Nginx/Load Balancer with HSTS & security headers |

---

## 2. Production Security & Networking Checklist

1. **Private Database Networking**: In [docker-compose.yml](file:///C:/Users/chinn/Downloads/Edusphere/docker-compose.yml), `postgres`, `redis`, `worker`, and `analytics` sit strictly on `edusphere_internal` (`internal: true`). PostgreSQL port `5432` is never mapped to host interfaces.
2. **Reverse Proxy & Rate Limiting**: [nginx.conf](file:///C:/Users/chinn/Downloads/Edusphere/infrastructure/nginx/nginx.conf) terminates client traffic, applies `auth_limit` (10 req/min) on `/api/v1/auth/`, `api_limit` (30 req/s) on `/api/v1/`, enforces `HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and routes `/api/v1/*` to Express (`4000`) and `/` to Next.js (`3000`).
3. **DNS & HTTPS**: Configure A/AAAA/CNAME DNS records pointing `app.edusphere.example.com` and `api.edusphere.example.com` (or single domain with `/api/v1` proxy) to the TLS-terminating ingress with ACM/Let's Encrypt certificates.
4. **Secrets Management**: Provide `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CSRF_SECRET`, `STORAGE_SIGNING_SECRET`, `VIDEO_SIGNING_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `ANALYTICS_INTERNAL_TOKEN`, and `DATABASE_URL` via GitHub Secrets / cloud Secret Manager — never in source control.
5. **Monitoring**:
   - Liveness: `GET /api/v1/health` (Backend), `GET /api/health` (Frontend), `GET /health` (FastAPI)
   - Readiness: `GET /api/v1/ready` (verifies PostgreSQL, Redis, and FastAPI)
   - Metrics: Prometheus scrape targets configured in [prometheus.yml](file:///C:/Users/chinn/Downloads/Edusphere/infrastructure/monitoring/prometheus.yml) (`/api/v1/metrics` & `/metrics`).

---

## 3. Backup & Restore Verification Procedure

- **Windows Local / Staging**:
  - Backup: `powershell -ExecutionPolicy Bypass -File .\infrastructure\scripts\backup-db.ps1`
  - Restore drill: `powershell -ExecutionPolicy Bypass -File .\infrastructure\scripts\restore-db.ps1 -BackupFile <path>`
- **Linux / Production**:
  - Backup: `./infrastructure/scripts/backup-db.sh`
  - Restore drill: `./infrastructure/scripts/restore-db.sh <backup.dump> edusphere_restore_verify`
