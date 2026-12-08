# Demo Accounts

BriefReady provides pre-configured demo accounts for instant testing without registration.

## Quick Access

Navigate to the sign-in page and click the demo login buttons:

🔵 **Client Demo** | 🟢 **Freelancer Demo**

Or use these credentials manually:

## Client Account
```
Email:    client@demo.briefready.ai
Password: demo1234
Role:     CLIENT
```

**What you can do:**
- Create new project briefs
- Start clarification sessions
- Assign freelancers to projects
- Review and approve briefs
- Send project invitations
- Manage project deliverables

## Freelancer Account
```
Email:    freelancer@demo.briefready.ai
Password: demo1234
Role:     FREELANCER
```

**What you can do:**
- View assigned projects
- Review clarification sessions
- Access feasibility reports
- Manage availability status
- Accept/decline project invitations
- Update freelancer profile

## Setup Demo Accounts

If demo accounts don't exist in your database, run:

```powershell
cd backend
.venv\Scripts\Activate.ps1
python scripts/seed_demo_accounts.py
```

This script will:
- Create both demo accounts if they don't exist
- Update passwords if accounts already exist
- Create default freelancer profile
- Confirm successful creation

## Resetting Demo Data

To reset demo accounts to their default state:

```powershell
# Delete existing accounts and re-seed
python scripts/seed_demo_accounts.py
```

## Security Note

**Demo accounts are for development/testing only.**

In production:
1. Delete or disable demo accounts
2. Enforce strong password policies
3. Require email verification
4. Implement rate limiting on authentication endpoints
5. Use production-grade secrets in environment variables

## Testing Workflow

**Recommended testing flow:**

1. **Sign in as Client:**
   - Create a new project brief
   - Review AI-generated requirements
   - Start a clarification session
   - Invite the demo freelancer

2. **Sign out and sign in as Freelancer:**
   - View invitation notification
   - Accept the invitation
   - Review assigned project
   - Check feasibility reports

3. **Switch back to Client:**
   - Review freelancer's profile
   - Approve the brief
   - Export deliverables

This demonstrates the full client-freelancer workflow in BriefReady.
