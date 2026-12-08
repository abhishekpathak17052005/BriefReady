# Demo Login Design

The updated sign-in page now includes prominent demo login buttons for instant testing.

## Visual Layout

```
┌─────────────────────────────────────────────────────┐
│                 Sign In Page                        │
├─────────────────────────────────────────────────────┤
│                                                     │
│  [Error message if login fails]                    │
│                                                     │
│  ┌────────────────────────────────────────────┐   │
│  │  🌟 Quick Demo Access                      │   │
│  │                                            │   │
│  │  ┌──────────┐  ┌──────────┐             │   │
│  │  │👤 Client │  │💼 Freelancer│            │   │
│  │  └──────────┘  └──────────┘             │   │
│  │                                            │   │
│  │  Demo accounts with pre-populated data     │   │
│  └────────────────────────────────────────────┘   │
│                                                     │
│  ───────── Or sign in with your account ─────────  │
│                                                     │
│  Email address                                      │
│  [____________________]                             │
│                                                     │
│  Password                                           │
│  [____________________]                             │
│                                                     │
│  [     Sign in to workspace     ]                  │
│                                                     │
│  New to BriefReady? Create an account              │
│                                                     │
└─────────────────────────────────────────────────────┘
```

## Color Scheme

- **Demo panel background:** Light green/mint (`bg-secondary/50`)
- **Demo panel border:** Brand green (`border-brand/20`)
- **Demo buttons:** White background, hover changes to primary green
- **Icons:** 
  - Client: User icon
  - Freelancer: Briefcase icon

## User Experience Flow

### One-Click Demo Login
1. User lands on sign-in page
2. Sees highlighted demo access panel at the top
3. Clicks either "Client" or "Freelancer" button
4. Automatically logs in and redirects to dashboard
5. Can immediately explore role-specific features

### Manual Sign-In
1. User scrolls past demo panel
2. Sees divider: "Or sign in with your account"
3. Enters credentials manually
4. Standard sign-in flow

## Accessibility

- **ARIA labels:** All demo buttons have clear labels
- **Keyboard navigation:** Tab through demo buttons and form fields
- **Screen readers:** "Quick Demo Access" heading announces purpose
- **Disabled state:** Buttons show disabled state during authentication
- **Loading state:** "Signing in…" text during async operation

## Mobile Responsive

- Demo buttons stack on small screens if needed
- Touch targets are at least 44x44px
- Clear visual hierarchy maintained

## Technical Implementation

**File:** `frontend/app/sign-in/page.tsx`

**Key features:**
- Reusable `handleSignIn()` function for both demo and manual login
- Demo credentials stored in `DEMO_ACCOUNTS` constant
- Icons from `lucide-react`: `User`, `Briefcase`
- Consistent styling with existing design system
- Error handling for failed demo logins

**Backend script:** `backend/scripts/seed_demo_accounts.py`

**Database:** MongoDB collections
- `users` - User accounts
- `freelancer_profiles` - Freelancer-specific data
