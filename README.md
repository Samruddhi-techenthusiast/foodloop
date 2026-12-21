# FoodLoop

FoodLoop is a MERN-stack surplus food redistribution platform that helps donors publish food donations and approved recipients submit requests for available food. Administrators verify recipients and manage platform users and records.

## Problem Statement

Surplus food is often available but difficult to connect with people or organizations that need it. FoodLoop provides a structured workflow for publishing donations, requesting food, approving recipients, tracking allocation, and coordinating collection.

## Project Objective

The application connects three roles:

- **DONOR**: publishes and manages food donations.
- **RECIPIENT**: browses donations and submits and tracks food requests after verification.
- **ADMIN**: reviews recipient verification requests and manages users and platform donations.

## Key Features

- Cookie-based JWT authentication.
- Public donor and recipient registration.
- Role-based protected frontend routes and backend API routes.
- Recipient verification by administrators.
- Donation creation, editing, browsing, and cancellation.
- Search and category filtering for available donations.
- Recipient food requests and request history.
- Donor acceptance, rejection, cancellation, and collection workflows.
- Atomic quantity allocation and transaction-based request updates.
- Centralized JSON error responses.
- Responsive React dashboards.

## User Roles

| Role | Access |
|---|---|
| `DONOR` | Create and manage owned donations; view incoming requests; accept, reject, or collect requests. |
| `RECIPIENT` | Browse available donations; submit requests only when verified; view and cancel owned requests. |
| `ADMIN` | View platform statistics; review pending recipients; approve or reject verification; manage users and donations. |

Public registration accepts only `DONOR` and `RECIPIENT`. `ADMIN` accounts must be created through the local one-time script.

## Technology Stack

### Frontend

- React 19
- React Router 7
- Vite 8
- Axios
- Tailwind CSS 4
- Lucide React
- Oxlint

### Backend

- Node.js
- Express 4
- MongoDB
- Mongoose
- JSON Web Tokens
- bcryptjs
- cookie-parser
- cors
- Helmet
- express-rate-limit
- express-mongo-sanitize
- express-validator
- dotenv

## Architecture

```mermaid
flowchart LR
    UI[React frontend] --> API[Express REST APIs]
    API --> MW[Authentication and role middleware]
    MW --> CTRL[Controllers and validation]
    CTRL --> MODELS[Mongoose models]
    MODELS --> DB[(MongoDB)]
```

## Project Structure

```text
foodloop/
├── client/
│   ├── src/
│   │   ├── api/axios.js
│   │   ├── components/
│   │   ├── context/AuthContext.jsx
│   │   ├── pages/
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   ├── package.json
│   └── vite.config.js
├── server/
│   ├── config/db.js
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── scripts/
│   ├── test/
│   ├── utils/
│   ├── validators/
│   ├── app.js
│   ├── server.js
│   └── package.json
├── .gitignore
└── README.md
```

## Main Application Workflows

### Registration and Authentication

1. A donor or recipient registers through `/api/auth/register`.
2. Login sets an HTTP-only `foodloop_token` cookie.
3. `/api/auth/me` restores the current authenticated user.
4. Logout clears the authentication cookie.
5. Protected frontend routes and backend role middleware restrict access.

### Recipient Verification

1. A recipient registers with `isVerified: false` and `verificationStatus: PENDING`.
2. The admin retrieves pending recipients through `/api/admin/recipients/pending`.
3. The admin approves or rejects the recipient through `/api/admin/recipients/:id/verification`.
4. An approved recipient has `isVerified: true` and `verificationStatus: APPROVED`.
5. Unverified recipients receive HTTP 403 when attempting to create requests.

### Donation Lifecycle

1. A donor creates a donation with a future expiry date and valid quantity.
2. The recipient browses available, unexpired donations.
3. An approved recipient submits a quantity-specific request.
4. The request starts in `PENDING` without reserving quantity.
5. The donor accepts or rejects the request.
6. Acceptance reserves the requested quantity and updates the donation status.
7. Accepted cancellation releases the reservation.
8. The donor can mark an accepted request collected.

Existing donation statuses:

- `AVAILABLE`
- `PARTIALLY_RESERVED`
- `FULLY_RESERVED`
- `COMPLETED`
- `EXPIRED`
- `CANCELLED`

Existing request statuses:

- `PENDING`
- `ACCEPTED`
- `REJECTED`
- `CANCELLED`
- `COLLECTED`

## Authentication and Security

- Passwords are hashed with bcrypt at 12 rounds through the `User` model pre-save hook.
- JWTs are signed with `JWT_SECRET` and contain the user ID as `sub`.
- The JWT cookie is HTTP-only and uses `sameSite: lax`.
- The cookie sets `secure: true` when `NODE_ENV=production`.
- Authentication middleware verifies the cookie, JWT signature, user ID, account existence, and active status.
- Role middleware restricts routes to `DONOR`, `RECIPIENT`, or `ADMIN`.
- Request and update ownership is checked in backend controllers.
- Helmet, CORS, JSON size limits, Mongo sanitization, and API rate limiting are enabled.
- Password fields are excluded from normal safe user responses.
- Production error responses do not include stack traces.

## API Overview

The backend prefix is `/api`.

### Authentication

| Method | Endpoint | Access | Payload |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | `name`, `email`, `password`, `phone`, `role` (`DONOR` or `RECIPIENT`) |
| `POST` | `/api/auth/login` | Public | `email`, `password` |
| `POST` | `/api/auth/logout` | Public | None |
| `GET` | `/api/auth/me` | Authenticated | None |

### Donations

| Method | Endpoint | Access | Payload |
|---|---|---|---|
| `GET` | `/api/donations` | Public | Optional `q`, `foodCategory`, `status`, `expiresBefore`, `expiresAfter`, `page`, `limit` |
| `GET` | `/api/donations/mine` | `DONOR` | Optional browse query parameters |
| `POST` | `/api/donations` | `DONOR` | `title`, `description`, `foodCategory`, `quantity`, `unit`, `expiryDate`, `pickupAddress`, optional `imageUrl` |
| `PATCH` | `/api/donations/:id` | Donation owner | At least one editable field |
| `DELETE` | `/api/donations/:id` | Donation owner | None |

### Requests

| Method | Endpoint | Access | Payload |
|---|---|---|---|
| `POST` | `/api/requests` | Verified `RECIPIENT` | `donationId`, `requestedQuantity` |
| `GET` | `/api/requests/my` | `RECIPIENT` | None |
| `GET` | `/api/requests/donation/:donationId` | `DONOR` | None |
| `PATCH` | `/api/requests/:id/accept` | Donation owner | None |
| `PATCH` | `/api/requests/:id/reject` | Donation owner | None |
| `PATCH` | `/api/requests/:id/cancel` | Request recipient | None |
| `PATCH` | `/api/requests/:id/collect` | Donation owner | None |

### Admin

| Method | Endpoint | Access | Payload |
|---|---|---|---|
| `GET` | `/api/admin/dashboard` | `ADMIN` | None |
| `GET` | `/api/admin/recipients/pending` | `ADMIN` | None |
| `PATCH` | `/api/admin/recipients/:id/verification` | `ADMIN` | `status`: `APPROVED` or `REJECTED` |
| `GET` | `/api/admin/users` | `ADMIN` | Optional `q`, `role`, `isVerified`, `isActive`, `page`, `limit` |
| `PATCH` | `/api/admin/users/:id/status` | `ADMIN` | `isActive` |
| `GET` | `/api/admin/donations` | `ADMIN` | Optional `q`, `foodCategory`, `status`, `page`, `limit` |
| `PATCH` | `/api/admin/donations/:id/cancel` | `ADMIN` | None |

### Health

```http
GET /api/health
```

It returns HTTP 200 when MongoDB is connected and HTTP 503 when it is disconnected.

## Database Models

### User

- Name, normalized email, hashed password, and phone.
- Role: `DONOR`, `RECIPIENT`, or `ADMIN`.
- `isVerified` and `verificationStatus`.
- `isActive`.
- Password hashing uses bcrypt through a Mongoose pre-save hook.

### Donation

- Owner reference to `User`.
- Title, description, category, quantity, unit, expiry date, pickup address, and optional image URL.
- Allocated and collected quantities.
- One of the existing donation status values.

### DonationRequest

- Recipient reference to `User`.
- Donation reference to `Donation`.
- Requested quantity.
- `PENDING`, `ACCEPTED`, `REJECTED`, `CANCELLED`, or `COLLECTED` status.
- `allocationHeld` indicates whether an accepted quantity remains reserved.

Relationships:

```text
User 1 ─── N Donation
User 1 ─── N DonationRequest
Donation 1 ─── N DonationRequest
```

## Installation

### Prerequisites

- Node.js
- npm
- A MongoDB database
- A modern browser

### 1. Clone the repository

```bash
git clone https://github.com/Samruddhi-techenthusiast/foodloop.git
cd foodloop
```

### 2. Install backend dependencies

```bash
cd server
npm install
```

### 3. Install frontend dependencies

```bash
cd ../client
npm install
```

## Environment Configuration

Copy the example file and replace placeholders:

```bash
cd server
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Configure:

```env
PORT=5000
MONGO_URI=<your-mongodb-connection-string>
CLIENT_URL=http://localhost:5173
JWT_SECRET=<your-long-random-secret>
NODE_ENV=development
```

For the frontend, optional configuration can use:

```env
VITE_API_URL=http://localhost:5000/api
```

Do not commit real credentials. `.env` is ignored by Git.

## Running the Application

Start the backend:

```bash
cd server
npm run dev
```

The API runs at `http://localhost:5000` by default.

Start the frontend in a separate terminal:

```bash
cd client
npm run dev
```

The Vite frontend normally runs at `http://localhost:5173`.

## Admin Account Setup

Public registration does not accept the `ADMIN` role.

Create the first admin locally:

```bash
cd server
npm run create-admin
```

The interactive script asks for the admin name, email, phone, and hidden password.

Reset an existing admin password:

```bash
cd server
npm run reset-admin-password
```

These scripts are local administrative tools and do not create public API endpoints.

## Testing

Backend tests use Node's built-in test runner:

```bash
cd server
node --test test/*.test.js
```

Frontend lint:

```bash
cd client
npm run lint
```

Frontend production build:

```bash
cd client
npm run build
```

Current verified automated results:

- Backend: 63 tests passed with 0 failures.
- Frontend production build: passed.
- Frontend lint: no errors; existing React hook and Fast Refresh warnings remain.
- Backend and frontend production dependency audits: 0 vulnerabilities.

The backend tests primarily use controlled model stubs and HTTP test servers. They do not replace real MongoDB or browser testing.

## Screenshots

The following screenshots can be added as development evidence.


## Screenshots

### 1. Landing Page
![FoodLoop Landing Page](screenshots/landing-page.png)

### 2. Registration and Login
![Registration and Login](screenshots/login.png)

### 3. Donor Dashboard
![Donor Dashboard](screenshots/donor-dashboard.png)

### 4. Recipient Dashboard
![Recipient Dashboard](screenshots/recipient-dashboard.png)


### 5. Admin Dashboard
![Admin Dashboard](screenshots/admin-dashboard.png)


## Known Limitations

- No production deployment configuration is included.
- No frontend automated test framework is currently configured.
- Real MongoDB/browser testing must be performed for data persisted through the complete UI flow.
- Logout clears the HTTP-only cookie but does not maintain a server-side JWT denylist.
- JWT and MongoDB environment variables must be configured before server startup.
- The admin creation and password reset scripts are interactive command-line tools.

## Future Improvements

- Add frontend automated tests.
- Add email notifications or in-app notifications.
- Add pagination controls to every dashboard list.
- Add stronger password-complexity rules if required.
- Add server-side refresh or session revocation if stronger logout guarantees are needed.
- Add deployment configuration and production monitoring.
- Add geolocation or pickup routing if added to the product scope.

## Code0 Development Experience

Code0 was used as a coding assistant during implementation and audit activities. The following activities are based on actual development work.

### 1. Backend Foundation and Error Handling

**What was requested:** Establish the backend foundation, security middleware, centralized error handling, health endpoint, and MongoDB connection behavior.

**How Code0 helped:** Code0 inspected the existing server structure and implemented foundation utilities, middleware, environment examples, and Express integration.

**Independent verification:** The developer ran syntax checks and backend tests, including health and malformed-JSON cases.

**Outcome:** The server gained consistent JSON errors, 404 handling, health status checks, security middleware, and a preserved MongoDB transaction-support check.

### 2. Frontend Architecture and Role-Based Routing

**What was requested:** Replace the initial landing component with role-aware authentication and dashboard routing.

**How Code0 helped:** Code0 added the auth context, protected routes, application layout, login and registration pages, and role dashboard surfaces.

**Independent verification:** The developer ran frontend builds and inspected role and protected-route behavior in the browser.

**Outcome:** The React application now has role-specific navigation and authenticated session restoration through `/api/auth/me`.

### 3. Recipient Verification API Contract Audit

**What was requested:** Complete recipient verification and ensure the frontend understands verification state.

**How Code0 helped:** Code0 traced models, controllers, routes, validators, and dashboards, then exposed existing `isVerified` and `verificationStatus` fields through safe authentication responses.

**Independent verification:** Authentication, admin verification, and request tests were run against the backend.

**Outcome:** The frontend distinguishes pending, approved, and rejected recipient states while the backend continues to enforce verification server-side.

### 4. Donor-Recipient Lifecycle and Refresh Improvement

**What was requested:** Audit and complete the donation request lifecycle.

**How Code0 helped:** Code0 traced existing endpoints and lifecycle tests and added explicit refresh controls to recipient browsing and request history.

**Independent verification:** The developer manually tested the real donor-to-recipient workflow and ran the complete backend suite.

**Outcome:** Existing lifecycle behavior was preserved and recipient users can manually refresh donation and request status data.

### 5. Security and Dependency Audit

**What was requested:** Audit authentication, authorization, validation, error handling, environment setup, and dependencies.

**How Code0 helped:** Code0 reviewed routes and middleware, added startup environment validation, tightened registration field and phone validation, and identified the affected development dependency.

**Independent verification:** The developer ran the complete backend suite, frontend build and lint, and both package audits.

**Outcome:** The audit found no remaining npm vulnerabilities. Backend tests passed with 63 tests and 0 failures.

## Repository

GitHub: https://github.com/Samruddhi-techenthusiast/foodloop

This project should be run locally for development. It does not claim a production deployment unless a deployment is independently configured and verified.
