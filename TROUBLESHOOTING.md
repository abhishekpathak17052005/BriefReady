# BriefReady Troubleshooting Guide

## Demo Accounts

BriefReady includes demo accounts for quick testing without registration:

**Demo Credentials:**
- **Client:** `client@demo.briefready.ai` / `demo1234`
- **Freelancer:** `freelancer@demo.briefready.ai` / `demo1234`

**To create/reset demo accounts:**
```powershell
cd backend
.venv\Scripts\Activate.ps1
python scripts/seed_demo_accounts.py
```

The sign-in page includes quick demo login buttons for one-click access to either role.

---

## "Not Found" Error on Profile and Availability Pages

### Problem
When navigating to "My Profile" (`/dashboard/profile`) or "Availability" (`/dashboard/availability`) as a Freelancer, you see a "Not Found" error with a "Retry" button.

### Root Cause
The frontend was configured to connect to the wrong API port. The `.env.local` file had `VITE_API_BASE_URL=http://localhost:8001`, but the FastAPI backend runs on port **8000** by default.

### Solution
✅ **Fixed in this commit:**
- Updated `frontend/.env.local` to use `http://localhost:8000`
- Updated `frontend/.env.example` for future reference
- Updated default fallback ports in `auth-api.ts` and `clarification-api.ts`

### How to Verify the Fix
1. **Ensure the backend is running:**
   ```powershell
   cd backend
   .venv\Scripts\Activate.ps1
   uvicorn app.main:app --reload
   ```
   You should see: `INFO: Uvicorn running on http://127.0.0.1:8000`

2. **Restart the frontend dev server:**
   ```powershell
   cd frontend
   pnpm dev
   ```
   Vite must restart to pick up the `.env.local` changes.

3. **Test the API connection:**
   Open your browser console and run:
   ```javascript
   fetch('http://localhost:8000/health')
     .then(r => r.json())
     .then(console.log)
   ```
   Expected response: `{status: "ok", message: "BriefReady backend is running"}`

4. **Test the profile endpoint:**
   After signing in, navigate to `/dashboard/profile` and check the Network tab:
   - Look for a request to `http://localhost:8000/api/v1/profiles/me`
   - Status should be `200 OK` (or `401 Unauthorized` if not logged in)

### Additional Backend Check
If the backend is running but `/api/v1/profiles/me` returns 404:
1. Check that `profile_routes` is imported in `backend/app/main.py`
2. Verify the route is included with:
   ```python
   app.include_router(profile_router, prefix=settings.api_v1_prefix)
   ```
3. Visit http://localhost:8000/docs to see all registered endpoints

---

## MongoDB Connection Issues

### Problem
Backend starts but profile endpoints return 503 errors.

### Solution
1. Check `.env` has valid `MONGODB_URI` (MongoDB Atlas connection string)
2. Check MongoDB Atlas network access allows your IP
3. Verify credentials in the connection string
4. Check backend logs for connection errors

---

## CORS Errors

### Problem
Browser console shows CORS policy errors when calling the API.

### Solution
1. Ensure `FRONTEND_URL` in `backend/.env` matches your frontend URL
2. Default for dev: `FRONTEND_URL=http://localhost:5173`
3. Backend automatically adds this to CORS allowed origins
4. For custom ports, update both backend `.env` and frontend `.env.local`

---

## "Authentication storage is unavailable" Error

### Problem
Login/register endpoints return 503 error.

### Solution
This means MongoDB connection failed. See "MongoDB Connection Issues" above.

---

## Port Already in Use

### Backend Port 8000 in Use
```powershell
# Find process using port 8000
netstat -ano | findstr :8000
# Kill process (replace PID)
taskkill /PID <PID> /F
```

### Frontend Port 5173 in Use
Vite will automatically try the next available port (5174, 5175, etc.). Update `FRONTEND_URL` in `backend/.env` if it changes.

---

## Environment Variables Not Loading

### Frontend
- File must be named exactly `.env.local` (or `.env`)
- Vite only loads env vars starting with `VITE_`
- Restart dev server after changing `.env.local`

### Backend
- File must be named exactly `.env`
- Use `pydantic-settings` environment variable names (all caps, underscores)
- Restart Uvicorn after changing `.env`

---

## Fresh Start Checklist

If you encounter persistent issues:

1. **Backend:**
   ```powershell
   cd backend
   Remove-Item -Recurse -Force .venv
   python -m venv .venv
   .venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   Copy-Item .env.example .env
   # Edit .env with your GEMINI_API_KEY and MONGODB_URI
   uvicorn app.main:app --reload
   ```

2. **Frontend:**
   ```powershell
   cd frontend
   Remove-Item -Recurse -Force node_modules
   Remove-Item pnpm-lock.yaml
   pnpm install
   # Verify .env.local has VITE_API_BASE_URL=http://localhost:8000
   pnpm dev
   ```

3. **Clear browser cache and cookies** for localhost

---

## Getting Help

- Check backend logs in the terminal running `uvicorn`
- Check browser console for frontend errors
- Check Network tab for failed API requests
- Visit http://localhost:8000/docs for API documentation
- Check http://localhost:8000/api/v1/health/services for service status
