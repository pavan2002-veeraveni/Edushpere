# EduSphere – Enterprise Learning Management, Authoring & Assessment Platform

EduSphere is a modular full-stack Learning Management System built across three decoupled services:
- **Frontend (`apps/frontend`)**: Next.js 15 App Router, React 19, TypeScript (strict), Tailwind CSS, TanStack Query, React Hook Form, Zod, Lucide Icons, and Recharts across 5 role-based portals (**Learner**, **Instructor**, **Course Author**, **Assessor**, **Admin**).
- **Backend (`apps/backend`)**: Express.js, TypeScript (strict), Prisma ORM, PostgreSQL 18, Redis/BullMQ workers, JWT + refresh token rotation & reuse revocation, CSRF double-submit defense, RBAC + resource ownership, Zod validation, and Swagger/OpenAPI.
- **Analytics & Grading Service (`services/analytics`)**: Python 3.13, FastAPI, Pydantic v2, Pandas, and NumPy providing deterministic MCQ grading, weighted rubric aggregation, CSV validation, assignment metadata checks, certificate preparation, and cohort/at-risk learning analytics.

## Repository Layout

- [apps/frontend](file:///C:/Users/chinn/Downloads/Edusphere/apps/frontend) – Next.js application
- [apps/backend](file:///C:/Users/chinn/Downloads/Edusphere/apps/backend) – Express REST API (`/api/v1`), Prisma schema/migrations/seed, BullMQ worker
- [services/analytics](file:///C:/Users/chinn/Downloads/Edusphere/services/analytics) – FastAPI microservice
- [infrastructure](file:///C:/Users/chinn/Downloads/Edusphere/infrastructure) – Docker init SQL, Nginx proxy config, Prometheus scrape config, DB backup/restore & local infra scripts
- [docs](file:///C:/Users/chinn/Downloads/Edusphere/docs) – System design, ERD, data flow diagrams, API docs, Postman collection, security guide, incident reports, and 15-assessment tracker
- [tests](file:///C:/Users/chinn/Downloads/Edusphere/tests) – Playwright end-to-end verification suite

## Quick Local Startup

1. Configure environment: copy `.env.example` to `.env` and `apps/backend/.env`.
2. Start PostgreSQL & Redis (`dev-infra-start.ps1` on Windows or `docker compose up -d postgres redis`).
3. Apply migrations & seed data:
   - `npm --workspace=apps/backend run prisma:generate`
   - `npm --workspace=apps/backend run prisma:migrate`
   - `npm --workspace=apps/backend run prisma:seed`
4. Start services:
   - Python FastAPI: `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000` (from `services/analytics`)
   - Express API: `npm run dev:backend`
   - BullMQ Worker: `npm run dev:worker`
   - Next.js Frontend: `npm run dev:frontend`

## Seeded Demo Accounts (Password: `EduSphere@2026`)

| Role | Email | Portal |
| :--- | :--- | :--- |
| Learner | `learner@edusphere.local` | `/dashboard` |
| Instructor | `instructor@edusphere.local` | `/instructor` |
| Course Author | `author@edusphere.local` | `/author` |
| Assessor | `assessor@edusphere.local` | `/assessor` |
| Admin | `admin@edusphere.local` | `/admin` |

## Documentation & Governance

- [Codebase & Gap Report](file:///C:/Users/chinn/Downloads/Edusphere/docs/CODEBASE.md)
- [System Design](file:///C:/Users/chinn/Downloads/Edusphere/docs/SYSTEM_DESIGN.md)
- [Database Design](file:///C:/Users/chinn/Downloads/Edusphere/docs/DATABASE_DESIGN.md)
- [API Documentation](file:///C:/Users/chinn/Downloads/Edusphere/docs/API_DOCUMENTATION.md)
- [Security Controls](file:///C:/Users/chinn/Downloads/Edusphere/docs/SECURITY.md)
- [Integrations](file:///C:/Users/chinn/Downloads/Edusphere/docs/INTEGRATIONS.md)
- [Deployment & Recovery](file:///C:/Users/chinn/Downloads/Edusphere/docs/DEPLOYMENT.md)
- [Incident Reports (Assessment 15)](file:///C:/Users/chinn/Downloads/Edusphere/docs/INCIDENT_REPORTS.md)
- [Assessment Tracker](file:///C:/Users/chinn/Downloads/Edusphere/docs/ASSESSMENT_TRACKER.md)
