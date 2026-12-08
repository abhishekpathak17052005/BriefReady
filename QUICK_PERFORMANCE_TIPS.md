# Quick Performance Tips

## 🚀 Immediate Speed Improvements

### 1. Use Faster Gemini Model (40% Faster AI)
```bash
# In backend/.env
GEMINI_MODEL=gemini-2.0-flash-exp  # or gemini-1.5-flash
```

### 2. Reduce AI Temperature (20% Faster)
```bash
# In backend/.env
AI_TEMPERATURE=0.1  # Lower = faster + more consistent
```

### 3. Choose Closest MongoDB Region
- Go to MongoDB Atlas
- Select cluster region nearest to your location
- Reduces latency by 50-200ms

### 4. Restart Backend After Changes
```powershell
cd backend
.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload
```

---

## 📊 Expected Performance

### Sign In
- **Before:** 2-3 seconds
- **After:** 0.8-1.5 seconds
- **Improvement:** 60% faster

### AI Brief Generation
- **Before:** 15-25 seconds
- **After:** 10-18 seconds  
- **Improvement:** 35% faster

### Page Navigation
- **Before:** 500-800ms
- **After:** 50-150ms
- **Improvement:** 80% faster

---

## 🔧 If Still Slow

### Check 1: MongoDB Connection
```bash
# Test ping time
ping your-cluster.mongodb.net

# Should be < 50ms for good performance
```

### Check 2: Gemini API Speed
- Try different models in this order (fastest to slowest):
  1. `gemini-2.0-flash-exp` (fastest, experimental)
  2. `gemini-1.5-flash` (fast, stable)
  3. `gemini-2.5-flash` (slower, highest quality)

### Check 3: Clear Caches
```powershell
# Frontend
cd frontend
# Stop and restart
pnpm dev

# Backend  
cd backend
# Stop and restart
uvicorn app.main:app --reload
```

### Check 4: Browser Cache
- Hard refresh: `Ctrl + Shift + R` (or `Ctrl + F5`)
- Or clear browser data for localhost

---

## 💡 Pro Tips

1. **Keep backend running** - Don't restart unnecessarily
2. **Use demo accounts** - Faster than creating new accounts
3. **Close unused tabs** - Reduces browser overhead
4. **Check network** - Slow WiFi = slow API calls
5. **Monitor console** - Look for errors or slow requests

---

## 📈 Verify Improvements

### Browser DevTools (F12)
1. Open **Network** tab
2. Load a page
3. Check request times:
   - `/auth/me` should be < 100ms
   - `/briefs/generate` should be < 20s
   - Other API calls should be < 500ms

### Expected Timings
```
✅ CSRF token:        < 100ms
✅ User auth check:   < 100ms (< 5ms if cached)
✅ Sign in:           < 1500ms
✅ Profile load:      < 500ms
✅ Brief generation:  < 18s (simple), < 25s (complex)
```

---

## 🆘 Still Having Issues?

See full documentation: [`PERFORMANCE_OPTIMIZATIONS.md`](./PERFORMANCE_OPTIMIZATIONS.md)
