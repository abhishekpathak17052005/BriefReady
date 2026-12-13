# Freelancer Pricing & Rate Card System

## Overview

The Freelancer Pricing System allows freelancers to configure detailed hourly rates for different types of work (workstreams), select their preferred currency, and have these rates automatically used in project cost estimates for clients.

## Features

### 1. **Currency Selection**
Freelancers can choose their preferred currency from 20+ supported options:
- **Major Currencies**: USD, EUR, GBP, JPY, CNY, CHF
- **Regional**: INR, CAD, AUD, SGD, AED, BRL, MXN, ZAR
- **European**: SEK, NOK, DKK, PLN
- **Others**: NZD, RUB

### 2. **General Hourly Rate**
- Optional fallback rate for general work
- Can be applied to all workstream-specific rates with one click
- Acts as a default when specific rates aren't configured

### 3. **Workstream-Specific Rates**
Freelancers can set different rates for each type of work:

| Workstream | Description | Use Case |
|-----------|-------------|----------|
| **UI/UX Design** | User interface and experience design | Design systems, prototypes, user research |
| **Frontend Development** | Client-side application development | React, Vue, Angular implementations |
| **Backend Development** | Server-side logic and APIs | REST APIs, GraphQL, business logic |
| **Database Implementation** | Data modeling and persistence | Schema design, migrations, queries |
| **Authentication & Security** | User auth, role permissions, CSRF | OAuth, JWT, access control |
| **AI Integration** | Machine learning and AI features | LLM integration, model deployment |
| **Third-Party Integrations** | External API integrations | Payment gateways, cloud services |
| **Cloud Infrastructure** | Deployment and DevOps | AWS, Azure, Docker, Kubernetes |
| **QA & Deployment** | Testing and delivery validation | Test automation, CI/CD |

### 4. **Monthly Maintenance Rate**
- Optional recurring rate for post-launch support
- Used for ongoing maintenance, updates, and bug fixes
- Displayed separately in project estimates

## Implementation

### Backend Changes

#### Schema Updates (`backend/app/schemas/profile_schema.py`)

```python
class FreelancerProfileUpdateRequest(BaseModel):
    # ... existing fields ...
    
    # Pricing & Rate Card
    preferred_currency: str | None = Field(default="USD", max_length=3)
    hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    ui_ux_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    frontend_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    backend_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    database_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    security_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    ai_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    integration_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    infra_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    qa_devops_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    maintenance_monthly_rate: float | None = Field(default=None, ge=0.0, le=100000.0)
```

#### Service Updates (`backend/app/services/profile_service.py`)
- `_build_freelancer_response()` includes all rate card fields
- Automatic `rate_card_configured` flag detection
- All fields saved through existing `update_my_profile()` function

### Frontend Changes

#### New Component (`frontend/components/app/rate-card-editor.tsx`)
- Currency dropdown with symbols (€, $, £, ₹, etc.)
- General rate input with "Apply to All" button
- Grid of workstream-specific rate inputs
- Monthly maintenance rate field
- Real-time validation (1-10,000 range)
- Save button with loading state

#### Profile Page Integration (`frontend/components/app/profile-pages.tsx`)
- Added "Rate Card & Pricing" section to freelancer profile editor
- Integrated `RateCardEditor` component
- Form state management for all rate fields
- Synchronization with backend response

#### TypeScript Types (`frontend/lib/clarification-api.ts`)
```typescript
export interface FreelancerProfile {
  // ... existing fields ...
  
  // Rate card fields
  preferred_currency: string
  hourly_rate: number | null
  ui_ux_hourly_rate: number | null
  frontend_hourly_rate: number | null
  backend_hourly_rate: number | null
  database_hourly_rate: number | null
  security_hourly_rate: number | null
  ai_hourly_rate: number | null
  integration_hourly_rate: number | null
  infra_hourly_rate: number | null
  qa_devops_hourly_rate: number | null
  maintenance_monthly_rate: number | null
  rate_card_configured: boolean
}
```

### Demo Data

#### Demo Freelancer Rates (`backend/app/data/demo_seed.py`)
The demo freelancer account comes with pre-configured rates:

```python
"preferred_currency": "USD"
"hourly_rate": 75.0           # General fallback rate
"ui_ux_hourly_rate": 70.0     # Design work
"frontend_hourly_rate": 80.0  # React, Vue, Angular
"backend_hourly_rate": 85.0   # API, server logic
"database_hourly_rate": 75.0  # Data modeling
"security_hourly_rate": 90.0  # Auth, permissions
"ai_hourly_rate": 95.0        # ML, AI integration
"integration_hourly_rate": 80.0  # External APIs
"infra_hourly_rate": 70.0     # DevOps, cloud
"qa_devops_hourly_rate": 65.0 # Testing, deployment
"maintenance_monthly_rate": 1200.0  # Monthly support
```

## User Workflow

### For Freelancers

1. **Navigate to Profile Settings**
   - Click "My Profile" in sidebar
   - Click "Edit Profile" button

2. **Scroll to "Rate Card & Pricing" Section**
   - Located after Portfolio Projects
   - Above the Save button

3. **Configure Currency**
   - Select preferred currency from dropdown
   - All rates will display in this currency

4. **Set Rates (Optional)**
   - Enter general hourly rate OR
   - Set specific rates per workstream
   - Click "Apply to All" to populate empty fields with general rate

5. **Configure Maintenance Rate (Optional)**
   - Set monthly rate for ongoing support

6. **Save Profile**
   - Click "Save Freelancer Profile"
   - Rates are now active for all projects

### For Clients

When viewing feasibility reports or project estimates:
- **If freelancer has rate card configured**: Actual costs displayed in freelancer's currency
- **If rate card not configured**: Shows "Rate card not configured" message
- **Workstream breakdown**: Each task shows hours + cost based on specific rate
- **Total estimates**: Min/max ranges calculated from workstream rates

## Database Schema

### MongoDB Collection: `freelancer_profiles`

```javascript
{
  "user_id": "uuid",
  "preferred_currency": "USD",  // ISO 4217 currency code
  "hourly_rate": 75.0,
  "ui_ux_hourly_rate": 70.0,
  "frontend_hourly_rate": 80.0,
  "backend_hourly_rate": 85.0,
  "database_hourly_rate": 75.0,
  "security_hourly_rate": 90.0,
  "ai_hourly_rate": 95.0,
  "integration_hourly_rate": 80.0,
  "infra_hourly_rate": 70.0,
  "qa_devops_hourly_rate": 65.0,
  "maintenance_monthly_rate": 1200.0,
  // ... other profile fields ...
}
```

## Validation Rules

- **Currency**: Must be one of 20 supported ISO codes (uppercase)
- **Hourly rates**: 1.0 - 10,000.0 (inclusive)
- **Maintenance rate**: 0.0 - 100,000.0 (inclusive)
- **All fields**: Optional (can be null)

## Rate Priority Logic

When calculating project costs:

1. **Use workstream-specific rate** if configured
2. **Fall back to general hourly_rate** if workstream rate is null
3. **Show "Not priced"** if both are null

## Future Enhancements

### Planned Features
- [ ] Multi-currency cost display for clients
- [ ] Rate history and versioning
- [ ] Project-specific rate overrides
- [ ] Discount/premium percentage modifiers
- [ ] Public rate card visibility toggle
- [ ] Rate recommendation based on experience/location
- [ ] Currency conversion for international clients

### Integration Points
- **Feasibility Reports**: Use rates for automatic cost calculation
- **Project Proposals**: Include rate card in proposals
- **Invoicing**: Generate invoices based on tracked hours × rates
- **Analytics**: Track rate effectiveness and project profitability

## Testing

### Manual Testing Checklist
- [ ] Currency selection works for all 20+ currencies
- [ ] General rate "Apply to All" button populates fields correctly
- [ ] Rate validation enforces min/max limits
- [ ] Save persists all rate fields to database
- [ ] Profile loads with correct rates on refresh
- [ ] Demo freelancer shows pre-configured rates
- [ ] Rate card section appears only for freelancers
- [ ] Form submits without errors

### Development Testing
Use the development demo freelancer button or a development freelancer account configured for your environment to test editing and saving rates. The button is unavailable in production builds.

## API Endpoints

### Update Profile
```
POST /api/v1/profile/me
Content-Type: application/json

{
  "preferred_currency": "USD",
  "hourly_rate": 75.0,
  "frontend_hourly_rate": 80.0,
  // ... other fields ...
}
```

### Get Profile
```
GET /api/v1/profile/me

Response:
{
  "role": "FREELANCER",
  "freelancer_profile": {
    "preferred_currency": "USD",
    "hourly_rate": 75.0,
    "rate_card_configured": true,
    // ... other fields ...
  }
}
```

## Troubleshooting

### Rates not saving
- Check browser console for validation errors
- Verify rates are within 1-10,000 range
- Ensure currency is valid ISO code

### Rates not showing in estimates
- Confirm `rate_card_configured` is true
- Check if workstream-specific rate OR general rate is set
- Verify backend is returning rate fields

### Currency not displaying correctly
- Check if currency symbol mapping exists in `CURRENCIES` array
- Verify backend sends valid ISO currency code

## Documentation
- **Backend Schema**: `backend/app/schemas/profile_schema.py`
- **Backend Service**: `backend/app/services/profile_service.py`
- **Frontend Component**: `frontend/components/app/rate-card-editor.tsx`
- **Frontend Integration**: `frontend/components/app/profile-pages.tsx`
- **API Types**: `frontend/lib/clarification-api.ts`
- **Demo Data**: `backend/app/data/demo_seed.py`
