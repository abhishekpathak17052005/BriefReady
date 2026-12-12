# AI Workflow Generation Feature

## Overview
Enhanced the AI brief generation to produce **detailed step-by-step user workflows** instead of simple role names in the "User Workflows & Roles" section (Section 08).

## Problem Solved
**Before**: Section 08 showed minimal content like:
- "Resident"
- "Admin"
- "User"

**After**: Section 08 now shows complete workflow narratives like:
- "Guest User Registration Workflow: 1) User visits landing page and clicks 'Sign Up' 2) System displays registration form with email, password, and profile fields 3) User fills form and submits 4) System validates data and sends verification email 5) User clicks verification link 6) System activates account and redirects to dashboard"

## Implementation Details

### File Modified
`backend/ai_engine/app/nodes/analysis.py` - Lines 400-430 (approximate)

### Changes Made
Enhanced the AI prompt for the `user_roles_and_permissions` field:

```python
- For user_roles_and_permissions: THIS FIELD MUST CONTAIN DETAILED USER WORKFLOWS, NOT JUST ROLE NAMES
  * Generate step-by-step workflow descriptions showing how users interact with the system
  * Each workflow should describe a complete user journey from start to finish
  * Include specific actions and system responses in sequence
  * Example format: "Guest User Registration Workflow: 1) User visits landing page..."
  * Always include workflows for: registration, login, main feature usage, payment/checkout, admin operations
  * Infer logical workflows from the project domain and confirmed features
  * Each entry should be a complete narrative workflow, not just a role name
```

### Workflow Types Generated
The AI now automatically generates workflows for common patterns:

1. **User Registration Workflow**
   - Landing page → Sign up form → Validation → Email verification → Account activation

2. **Login/Authentication Workflow**
   - Login page → Credentials entry → Authentication → Dashboard redirect → Session management

3. **Payment Processing Workflow**
   - Product/service selection → Checkout → Payment details → Payment gateway → Confirmation → Receipt

4. **Maintenance Subscription Workflow**
   - Subscription settings → Plan selection → Recurring payment setup → Invoice generation → Maintenance reports

5. **Admin Operations Workflow**
   - Admin dashboard → User management → System configuration → Reports → Monitoring

6. **Feature-Specific Workflows**
   - Based on confirmed requirements and project domain
   - Examples: Booking workflow, Task creation workflow, Order tracking workflow

### Format Structure
Each workflow follows this pattern:
```
[Workflow Name]: 
1) [User Action] 
2) [System Response] 
3) [Next User Action] 
4) [System Processing]
5) [Final State/Confirmation]
```

## Example Output

### E-Commerce Project
**Section 08: User Workflows & Roles** might contain:

1. **Product Purchase Workflow**: 
   1) User browses product catalog and filters by category
   2) System displays matching products with images and prices
   3) User clicks product to view details
   4) System shows product details, reviews, and 'Add to Cart' button
   5) User adds product to cart and continues shopping or proceeds to checkout
   6) System displays cart summary with quantities and total
   7) User clicks 'Checkout' and enters shipping address
   8) System calculates shipping costs and displays payment options
   9) User enters payment details (card/UPI/wallet)
   10) System processes payment securely through payment gateway
   11) Payment gateway returns success status
   12) System creates order record, reduces inventory, and sends confirmation email
   13) User receives order number and estimated delivery date

2. **Monthly Maintenance Subscription Workflow**:
   1) User navigates to 'Maintenance & Support' page after purchase
   2) System displays available maintenance plans (Basic, Premium, Enterprise)
   3) User selects desired plan and billing frequency (monthly/quarterly)
   4) System shows recurring payment details and terms
   5) User confirms subscription with saved payment method
   6) System sets up recurring billing schedule
   7) System sends subscription confirmation email
   8) System automatically generates invoices on billing dates
   9) System processes recurring payments automatically
   10) User receives monthly maintenance reports and system updates

### Booking System Project
**Section 08: User Workflows & Roles** might contain:

1. **Property Booking Workflow**:
   1) Guest user searches for properties by location and dates
   2) System displays available properties with photos and pricing
   3) User selects property and views availability calendar
   4) System shows real-time availability and pricing
   5) User selects dates and clicks 'Book Now'
   6) System prompts guest to create account or sign in
   7) User registers with email and creates account
   8) System activates account and returns to booking flow
   9) User reviews booking details and enters payment information
   10) System processes payment securely
   11) System confirms booking, sends confirmation to user and property owner
   12) User receives booking reference and instructions

## Technical Details

### AI Prompt Enhancement
The AI is instructed to:
- Analyze the project domain and confirmed requirements
- Infer logical workflows based on industry standards
- Generate complete user journeys with system interactions
- Include workflows for all critical features mentioned
- Use numbered step format for clarity
- Balance detail with readability (aim for 5-15 steps per workflow)

### Context Sources
The AI uses:
- Original project request
- Confirmed requirements
- Answered clarification questions
- Project domain/industry type
- Standard best practices for the domain

### Field Schema
- Field name: `user_roles_and_permissions` (list of strings)
- Each string: One complete workflow narrative
- Maximum: 20 workflows per brief
- Each workflow: Up to 500 characters (approximate)

## Testing Instructions

### 1. Create Test Project
```
Project: "Restaurant Reservation System"
Description: "A web platform where customers can browse restaurants, check availability, make reservations, and pay deposits. Restaurants can manage tables, menus, and bookings."
```

### 2. Generate Brief
- Complete minimal clarification
- Generate brief document

### 3. Verify Section 08
Expected workflows should include:
- Customer Registration Workflow
- Restaurant Search and Browse Workflow
- Table Reservation Workflow  
- Deposit Payment Workflow
- Restaurant Admin Dashboard Workflow
- Booking Management Workflow

### 4. Success Criteria
✅ Each workflow has 5-15 numbered steps
✅ Workflows describe complete user journeys
✅ System responses are included
✅ Payment and security steps are detailed
✅ No simple role names like "Customer" or "Admin" alone

### 5. Failure Indicators
❌ Section shows only: "Customer", "Restaurant Owner", "Admin"
❌ Workflows are too vague: "User logs in and uses the system"
❌ Missing critical workflows like payment processing
❌ No numbered steps or sequence

## Benefits

1. **Stakeholder Clarity**: Non-technical clients can visualize system operation
2. **Developer Guidance**: Clear implementation roadmap for user flows
3. **Requirement Validation**: Workflows reveal missing requirements early
4. **Testing Preparation**: QA teams can design test cases from workflows
5. **Documentation Quality**: Professional, detailed specifications

## Maintenance

### To Adjust Workflow Detail Level
Edit `backend/ai_engine/app/nodes/analysis.py` around line 410:
- Increase step count: "aim for 10-20 steps"
- Decrease detail: "aim for 5-8 steps"
- Add domain-specific examples

### To Add New Workflow Types
Add to the prompt examples:
```python
* Example format: "Your New Workflow Type: 1) Step one 2) Step two..."
```

### To Modify Workflow Coverage
Edit the "Always include workflows for:" list:
```python
* Always include workflows for: registration, login, main feature usage, 
  payment/checkout, admin operations, [your new type]
```

## Related Files
- `backend/ai_engine/app/nodes/analysis.py` - AI prompt and generation logic
- `backend/ai_engine/app/schemas.py` - `ClarificationProjectPlan` schema definition
- `frontend/components/app/brief-document-view.tsx` - Frontend display of workflows

## Notes
- Workflows are AI-generated based on project context
- Quality depends on clarity of original project description
- More detailed clarification answers = better workflows
- Technical sections (APIs, data model) remain strict (not inferred)
- This feature only affects stakeholder-facing sections
