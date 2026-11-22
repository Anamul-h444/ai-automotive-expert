# AI Automotive Expert

An AI assistant that answers vehicle maintenance and troubleshooting questions using your vehicle manuals and parts catalogues as its primary knowledge source.

## Stack
- Frontend: Next.js (App Router) + TypeScript
- Backend: Node.js + Express
- Database: MongoDB (Mongoose)

## Requirements
- Node.js 20.9 or newer
- npm
- MongoDB Atlas account (we will configure this in a later step)

## Setup

From this project directory:

```bash
npm run install:all
```

Copy `backend/.env.example` to `backend/.env` and set `MONGODB_URI` to your MongoDB connection string. `FRONTEND_URL` configures the allowed browser origin for the API. Copy `frontend/.env.example` to `frontend/.env.local`; `NEXT_PUBLIC_API_URL` points the browser to the Express API and is read by Next.js at build time.

Start both applications:

```bash
npm run dev
```

Frontend: http://localhost:3000  
Backend health check: http://localhost:5000/api/health

## Vehicle management (Milestone 1)

The home page manages vehicles using the Express API and MongoDB. The backend must have a reachable MongoDB connection before vehicle endpoints can be used; without it they return `503` instead of sample data.

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/vehicles` | List vehicles |
| GET | `/api/vehicles/:id` | Get one vehicle |
| POST | `/api/vehicles` | Create a vehicle |
| PUT | `/api/vehicles/:id` | Update provided vehicle fields |
| DELETE | `/api/vehicles/:id` | Delete a vehicle |

Vehicle creation requires `name`, `manufacturer`, `model`, and integer `year`. `variant` and `description` are optional. Years must be between 1886 and next year; text fields have length limits. API responses use `{ success, message?, data? }`. Invalid input and IDs return `400`, missing records return `404`, and unavailable MongoDB returns `503`.

The Mongoose Vehicle schema uses `timestamps`, so `createdAt` and `updatedAt` are maintained automatically. Its vehicle identity fields and metadata can be referenced by future manual and chunk records without introducing unused models in this milestone.

Start the backend and frontend with MongoDB configured:

```bash
npm run dev
```

## Development roadmap
1. Project foundation and API connection (complete)
2. MongoDB connection and Vehicle data model (complete)
3. Vehicle management (complete); document management pending
4. PDF text extraction and OCR pipeline
5. Manual-grounded retrieval (RAG) with vehicle-level filtering
6. AI chat with page-level citations
7. Optional web research with clearly separated sources
8. Usage limits, admin controls and subscription-ready architecture

The AI must not mix manuals between vehicle models. Every indexed document chunk will carry vehicle/model and document metadata.
