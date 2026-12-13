# 🎮 Gamif.AI - AI Powered Gamified Personal Development

A **React TypeScript web application** inspired by the "Solo Leveling" anime/manhwa theme. Transform your personal development journey into an RPG-like experience where you level up real-life skills and achieve goals through gamification.

## 🌟 Features

### 🤖 **AI-Powered Goal Analysis**
- **Azure OpenAI Integration** - Advanced AI agent for goal processing
- **Personalized Task Generation** - AI creates custom daily tasks from user goals
- **Daily Activity Analysis** - AI analyzes your daily accomplishments and matches them with tasks
- **Intelligent Rewards System** - Earn XP and shards based on completed activities
- **Smart Categorization** - Automatic goal classification and prioritization

### 🎁 **Reward Management System**
- **Unclaimed Rewards Portal** - Dedicated interface to view and claim pending rewards
- **Activity Breakdown** - Detailed view of each completed activity with rewards
- **Category Indicators** - Visual badges showing which attribute (Strength/Intelligence/Charisma) each activity develops
- **Persistent Rewards** - Rewards are saved until you're ready to claim them
- **Batch Claiming** - Claim all pending rewards at once with a single click

### 🔗 **Linked Wishlist Products**
- **Retailer Links & Share Text** - Paste a URL or the full text copied from Amazon, Flipkart, Meesho, or another shopping app
- **Automatic Metadata** - Read title, image, current currency price, and retailer from JSON-LD/Open Graph metadata
- **Shard Conversion** - Convert retailer price to shards with a visible server-controlled rate (default INR rate: ₹10 = 1 shard)
- **Price Refresh** - Recheck a linked product and update its current price and shard cost
- **Safe Fallback** - Keep manual wishlist entry when a retailer blocks automated access or omits structured pricing

Shard conversion rates can be overridden with `SHOP_SHARD_RATES`, using
comma-separated `CURRENCY:RATE` pairs such as `INR:0.1,USD:8.5`. Linked products
refresh their retailer price before purchase; the stored server price is authoritative.
Amazon short links are expanded and parsed directly. Flipkart/Meesho share messages
that include a title and price work even when the retailer blocks server access.
Link-only blocked or sold-out pages preserve the URL and offer manual completion
instead of inventing a price.

### 🛡️ **Guilds, Followers & Parties**
- **Private Player Network** - Search identity-only results, send follow requests, and reveal limited progress profiles only after the recipient accepts
- **Follow Notifications** - Accept or decline incoming requests, cancel outgoing requests, and request to follow accepted followers back
- **Connected Profiles** - Open accepted connections in a profile view with level, attributes, XP momentum, streaks, active days, and a recent XP timeline
- **Party System** - Create a named party, invite allies, accept invitations, leave, or disband as leader
- **Public Progress** - Party rosters share only player name, username, level, and XP contribution
- **Cross-Device Persistence** - Social and party state works with file, Cosmos, and migration storage modes

### 💬 **User Feedback**
- **Bug Reports** - Capture severity, category, reproduction steps, expected behavior, and actual behavior
- **Feature Requests** - Capture the user problem, expected benefit, and an optional proposed solution
- **Automatic Context** - Attach authenticated account context and non-sensitive browser diagnostics
- **Reliable Delivery** - Send structured reports to the project owner through Azure Communication Services
- **Abuse Protection** - Validate all fields server-side and limit submissions per user

### 🏆 **Seasonal Progression**
- **Seasonal Boss Campaigns** - Claimed XP deals damage to a quarterly themed boss
- **Personal Analytics** - Track 30-day XP, active days, current streak, best day, and attribute balance
- **Achievement Badges** - Automatically unlock milestones for activity, levels, balanced growth, followers, and parties
- **Built-In Guidance** - Journey and Guild guides complement the expanded first-time onboarding tour

### 🔥 **Streak System & Multipliers**
- **Category-Based Streaks** - Track separate streaks for Strength, Intelligence, and Charisma
- **Daily Streak Requirements** - Earn 10+ XP in a category to maintain/increase its streak
- **Soft Decay Mechanism** - Missed days apply gentle decay: `floor(oldStreak * 0.65)` instead of full reset
- **Progressive Multipliers** - Streak bonuses apply to shard rewards: `1 + (streak ** 0.6) * 0.05`
- **Visual Streak Display** - Dashboard cards show current streaks and active multipliers for each category
- **Reward Breakdown** - Claim messages show base rewards, streak bonuses, and final totals
- **Precision Tracking** - All shard values displayed with 2 decimal places for accurate streak impact

### 🔐 **Authentication & Profile System**
- Secure user registration and login system
- Personalized player profile creation
- Session-based authentication with persistent data

### 🎯 **RPG Character System**
- **Dynamic Level Calculation** - Experience-based leveling with scaling formula
- **Attribute System** - Strength, Intelligence, and Charisma attributes, plus Discipline (kept commitments) in the opt-in Today revamp
- **Experience Distribution** - Visual breakdown of skill development
- **Progress Tracking** - Real-time level progression with experience bars

### 📊 **Advanced Dashboard**
- **Tabbed Interface** - Profile, Tasks, Inventory, Shop, Journey, and Guild sections
- **Ring Chart Visualization** - Interactive SVG charts showing attribute distribution
- **Level Progress Display** - Dynamic calculation using `xp_for_level(n) = 100 + Math.floor((n - 1) / 10) * 50`
- **Responsive Design** - Optimized for desktop, tablet, and mobile devices
- **PWA Support** - Installable as a native-like app on Android and iOS devices

### 📱 **Mobile-First Enhancements**
- **Progressive Web App (PWA)** - Install as an app on your mobile device
- **Offline Support** - Service worker caches for offline functionality
- **Touch-Optimized Interface** - Minimum 44x44px touch targets for accessibility
- **Mobile-Friendly Navigation** - Icon-centric tab navigation optimized for small screens
- **Responsive Breakpoints** - Optimized for 320px, 360px, 375px, 480px, 768px, 1024px viewports
- **iOS Zoom Prevention** - 16px minimum font size on form inputs
- **Safe Area Support** - Works seamlessly with notched devices (iPhone X+)
- **Sticky Header & Navigation** - Always accessible while scrolling
- **Bottom Sheet Modals** - Mobile-optimized modal dialogs
- **Touch Feedback** - Active states for better touch interaction feedback
- **Landscape Mode Support** - Optimized layouts for landscape orientation
- **Reduced Motion Support** - Respects user accessibility preferences

### 🎨 **Modern UI/UX**
- Clean light theme with blue gradient accents (#3b82f6, #06b6d4)
- Interactive hover effects and smooth animations
- Professional glass-morphism design elements
- High contrast typography for excellent readability

### 💾 **Robust Data Architecture**
- **Shared Type System** - Centralized TypeScript interfaces for frontend/backend consistency
- **Experience-Only Storage** - Single source of truth for level calculations
- **Pluggable Storage** - Repository pattern supporting file-based JSON or Azure Cosmos DB
- **Azure Cosmos DB** - NoSQL split sub-document schema with lazy migration support
- **Configurable Storage Mode** - Switch between `file`, `cosmos`, and `migration` modes via environment variable

## 🛠️ Tech Stack

### Frontend
- **React 19** - Modern React with latest features
- **TypeScript** - Type-safe development
- **Vite** - Fast build tool with HMR
- **React Router** - Client-side routing
- **Context API** - State management

### Backend
- **Node.js** - Runtime environment
- **Express.js** - Web application framework
- **TypeScript** - Type-safe server development
- **Azure OpenAI** - AI agent for goal analysis and task generation
- **Azure Cosmos DB** - NoSQL database with split sub-document schema (serverless)
- **File-based Storage** - JSON data persistence (legacy, used as fallback during migration)

### Development Tools
- **ESLint** - Code linting
- **Concurrently** - Run multiple commands simultaneously
- **TSX** - TypeScript execution

## 🏗️ API Service Layer Architecture

### **Organized Service Structure**
The application uses a clean, modular API service layer to handle all backend communication:

#### **Base API Client** (`apiClient.ts`)
- Centralized HTTP client with unified error handling
- Automatic JSON serialization/deserialization
- Environment-based URL configuration via `VITE_API_BASE_URL`
- Comprehensive logging for debugging
- Type-safe request/response handling

```typescript
// Example usage
import { apiClient } from '@/client/services'

const response = await apiClient.post('/endpoint', data)
```

#### **AI Service** (`aiService.ts`)
- AI task generation from user goals
- Daily activity analysis and matching
- Reward calculation based on activity matches
- AI health checks

```typescript
// Generate AI tasks
import { aiService } from '@/client/services'

const result = await aiService.generateTasks(sessionId, goals, profile)

// Analyze daily activity
const analysis = await aiService.analyzeDailyActivity({
  sessionId,
  dailyActivity,
  currentTasks
})
```

#### **Task Service** (`taskService.ts`)
- Create, update, and delete tasks
- Fetch user tasks
- Task category management
- XP and shards assignment

```typescript
// Task operations
import { taskService } from '@/client/services'

await taskService.addTask(sessionId, {
  title: "Complete workout",
  description: "30 min cardio",
  category: "Strength",
  xp: 50,
  shards: 10
})

await taskService.updateTask(sessionId, taskId, category, updates)
await taskService.deleteTask(sessionId, taskId, category)
```

#### **User Service** (`userService.ts`)
- Update user experience points (XP) across attributes
- Update user shards (currency)
- Claim rewards with combined XP and shards updates
- Automatic validation and error handling

```typescript
// User stats operations
import { userService } from '@/client/services'

// Update experience points
await userService.updateExperience({
  sessionId,
  strengthDelta: 50,
  intelligenceDelta: 30,
  charismaDelta: 20
})

// Update shards
await userService.updateShards({
  sessionId,
  shardsDelta: 100,
  reason: 'Task completion'
})

// Claim all rewards at once
await userService.claimRewards({
  sessionId,
  totalXP: 100,
  totalShards: 50,
  strengthXP: 40,
  intelligenceXP: 30,
  charismaXP: 30
})
```

#### **Authentication Service** (`fileUserDatabase.ts`)
- User registration and login
- Session management
- Profile and goals updates
- User data persistence

### **Benefits of Service Layer**
✅ **Single Source of Truth** - All API endpoints defined in one place  
✅ **Consistent Error Handling** - Unified error handling across all requests  
✅ **Type Safety** - Full TypeScript support with shared types  
✅ **Easy Testing** - Services can be easily mocked for unit tests  
✅ **Maintainability** - Changes to API structure affect only service files  
✅ **Environment Flexibility** - Easy switching between dev/prod environments  

## 🚀 Getting Started

### Prerequisites
- **Node.js** (v18 or higher)
- **npm** or **yarn**
- **Azure OpenAI API Key** - Required for AI-powered task generation

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/puneet-sha256/gamif.AI.git
   cd gamif.AI
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure Environment Variables**

   The project uses multiple environment files for different deployment scenarios:

   #### **Environment Files Overview**

   | File | Purpose | Committed to Git |
   |------|---------|------------------|
   | `.env.example` | Template with all variables and documentation | ✅ Yes |
   | `.env.development` | Development-specific configuration | ✅ Yes |
   | `.env.production` | Production-specific configuration | ✅ Yes |
   | `.env` | Your active environment (contains secrets) | ❌ No |

   #### **Setup Steps**

   **Windows (PowerShell):**
   ```powershell
   Copy-Item .env.example .env
   ```

   **Linux/Mac:**
   ```bash
   cp .env.example .env
   ```

   #### **Configure Your `.env` File**

   Open the newly created `.env` file and update the following variables:

   ```bash
   # Backend API URL
   # For local development:
   VITE_API_BASE_URL=http://localhost:3001/api
   
   # For GitHub Codespaces (replace with your actual URL):
   # VITE_API_BASE_URL=https://your-codespace-name-3001.app.github.dev/api
   
   # CORS allowed origins for backend
   # For local development:
   ALLOWED_ORIGINS=http://localhost:5173,http://localhost:5174
   
   # For GitHub Codespaces (replace with your actual URL):
   # ALLOWED_ORIGINS=https://your-codespace-name-5173.app.github.dev
   
   # Azure OpenAI API Key (Required)
   # Get this from Azure Portal > Your OpenAI Resource > Keys and Endpoint
   AZURE_OPENAI_API_KEY=your-actual-azure-openai-api-key-here
   ```

   #### **Getting Your Azure OpenAI API Key**

   1. Go to [Azure Portal](https://portal.azure.com/)
   2. Navigate to your **Azure OpenAI resource**
   3. Go to **Keys and Endpoint** in the left menu
   4. Copy **Key 1** or **Key 2**
   5. Paste it into your `.env` file as the value for `AZURE_OPENAI_API_KEY`

   #### **Environment Variables Reference**

   | Variable | Description | Example |
   |----------|-------------|---------|
   | `VITE_API_BASE_URL` | Backend API base URL (used by frontend) | `http://localhost:3001/api` |
   | `ALLOWED_ORIGINS` | CORS allowed origins for backend security | `http://localhost:5173,http://localhost:5174` |
   | `AZURE_OPENAI_API_KEY` | Your Azure OpenAI API key for AI features | `abc123...xyz` |
   | `COSMOS_ENDPOINT` | Azure Cosmos DB endpoint URI | `https://account.documents.azure.com:443/` |
   | `COSMOS_KEY` | Azure Cosmos DB primary key | `your-cosmos-key` |
   | `COSMOS_DATABASE` | Azure Cosmos DB database name | `gamifai-db` |
   | `STORAGE_MODE` | Data backend: `file`, `cosmos`, or `migration` | `file` |
   | `VITE_ENABLE_REVAMP` | Shows the **Today** revamp (routines, growth/quit/courage goals, coach, reminders, teaching bubbles, feedback button, Discipline attribute) in place of the Tasks tab and AI task generation; Journey and Guild tabs appear at Levels 5 and 10. Set in `.env.production` (live in production); for local dev put it in the gitignored `.env.development.local`. | `true` |
   | `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_JWK` | Optional Web Push keys for Today reminders; generated into `data/vapid.json` when not set | `BC9x...` / `{"kty":"EC",...}` |

   #### **Important Security Notes**

   - **Never commit `.env` to Git** - It contains sensitive API keys
   - **`.env.example` is safe to commit** - It only contains placeholder values
   - **Verify `.env` is in `.gitignore`** - Should already be listed
   - **Rotate API keys immediately** if they are accidentally exposed
   - **Restart the dev server** after modifying `.env` for changes to take effect

4. **Start the application**
   ```bash
   npm run dev:full
   ```

   This command runs both the backend server and frontend client concurrently:
   - **Frontend**: http://localhost:5173/
   - **Backend API**: http://localhost:3001/

### Azure OpenAI Configuration

The application uses Azure OpenAI with the following configuration:
- **Endpoint**: `https://gamifai-resource.cognitiveservices.azure.com/`
- **Model**: `gpt-4o-mini`
- **Deployment**: `daily-task-agent`
- **API Version**: `2024-04-01-preview`

The AI agent receives user goals in the format: `"User Goals: <longTermGoals>"` and generates personalized task recommendations.

### Alternative Start Methods

```bash
# Start only the frontend (development server)
npm run dev

# Start only the backend server
npm run server

# Build for production
npm run build

# Preview production build
npm run preview

# Run linter
npm run lint
```

## 🎯 Application Flow

### User Journey
```
Registration → Profile Setup → Goals Setup → Dashboard (4 Tabs)
```

1. **🔐 Authentication Screen**
   - Register new account or login
   - Secure password validation
   - Clean, professional interface

2. **👤 Profile Setup**
   - Enter Player name and age
   - Set monthly expenditure limit
   - Choose preferred currency
   - Progress: Step 1 of 2

3. **🎯 Goals Setup**
   - Define comprehensive long-term development objectives
   - Cover areas like fitness, learning, career, social skills, hobbies, finances, and well-being
   - Detailed goal descriptions for motivation
   - **AI Analysis** - Azure OpenAI agent automatically analyzes goals and generates personalized tasks
   - Progress: Step 2 of 2

4. **📊 Main Dashboard - 4 Sections**

   ### **Profile Tab**
   - Personal information display
   - **Dynamic Level Calculation** (based on total experience)
   - **Experience Progress Bar** (shows progress to next level)
   - **Shards Balance** (in-game currency)
   - **Ring Chart Visualization** - Interactive SVG chart showing experience distribution:
     - 🔴 **Strength** - Physical and action-based activities
     - 🔵 **Intelligence** - Learning and problem-solving tasks  
     - 🟣 **Charisma** - Social and communication skills
   - **Interactive Legends** with hover effects and percentage breakdowns

   ### **Tasks & Challenges Tab**
   - Active task tracking with progress bars
   - Weekly challenges with XP and Shard rewards
   - Task completion status and deadlines

   ### **Inventory Tab**
   - Achievement badges (locked/unlocked states)
   - Collectible items and power-ups
   - Progress tracking for accomplishments

   ### **Shop Tab**
   - **Rewards Section** - Real-world treats and experiences
   - **Power-ups Section** - XP boosters and gameplay enhancements
   - **Shard-based Economy** - Earn through task completion, spend on rewards

## 🎮 Leveling System

### **Experience Formula**
```javascript
xp_for_level(n) = 100 + Math.floor((n - 1) / 10) * 50
```

### **Level Progression**
- **Levels 1-10**: 100 XP per level (total: 1,000 XP)
- **Levels 11-20**: 150 XP per level (total: 2,500 XP)
- **Levels 21-30**: 200 XP per level (total: 4,500 XP)
- **Levels 31-40**: 250 XP per level (total: 7,000 XP)
- And so on... (+50 XP requirement every 10 levels)

### **Attribute System**
- **Total Experience** = Strength + Intelligence + Charisma
- **Ring Chart** displays percentage distribution across attributes
- **Dynamic Calculation** - Level determined entirely from total experience
- **Single Source of Truth** - No stored level field, calculated in real-time

## 📁 Project Structure

```
├── src/
│   ├── client/                 # Frontend services
│   │   └── services/          # Client-side API services
│   │       ├── apiClient.ts        # Base HTTP client with error handling
│   │       ├── aiService.ts        # AI task generation & analysis
│   │       ├── taskService.ts      # Task CRUD operations
│   │       ├── fileUserDatabase.ts # User authentication service
│   │       └── index.ts            # Service exports
│   ├── server/                # Backend code
│   │   ├── routes/            # Express route handlers
│   │   │   ├── authRoutes.ts  # Authentication endpoints
│   │   │   ├── userRoutes.ts  # User management endpoints
│   │   │   ├── healthRoutes.ts # Health check endpoints
│   │   │   └── aiRoutes.ts    # Azure AI integration endpoints
│   │   ├── db/                # Data storage layer (repository pattern)
│   │   │   ├── interfaces.ts           # IUserRepository, ISessionRepository
│   │   │   ├── types.ts               # Cosmos sub-document types + field mapping
│   │   │   ├── cosmosClient.ts        # Azure Cosmos DB client singleton
│   │   │   ├── cosmosUserRepository.ts # Cosmos DB user operations
│   │   │   ├── cosmosSessionRepository.ts # Cosmos DB session operations
│   │   │   ├── fileUserRepository.ts   # File-based user operations
│   │   │   ├── fileSessionRepository.ts # File-based session operations
│   │   │   ├── migrationRepository.ts  # Lazy file→Cosmos migration
│   │   │   └── index.ts               # Storage mode factory
│   │   ├── services/          # Server-side business logic
│   │   │   ├── azureAIService.ts # Azure OpenAI integration
│   │   │   └── promptManager.ts  # AI prompt management
│   │   ├── utils/             # Server utilities
│   │   │   ├── dataOperations.ts    # Thin facade over active repository
│   │   │   ├── rewardCalculation.ts # XP/shard calculation from activity analysis
│   │   │   ├── validation.ts        # Request validation
│   │   │   ├── authUtils.ts         # Authentication utilities
│   │   │   └── responseHelpers.ts   # API response helpers
│   │   └── config/            # Configuration files
│   │       └── aiConfigs.ts   # AI service configuration
│   ├── components/            # React components
│   │   ├── AuthScreen.tsx     # Login/Registration
│   │   ├── ProfileSetup.tsx   # Profile creation
│   │   ├── GoalsSetup.tsx     # Goal setting with AI integration
│   │   ├── Dashboard.tsx      # Main tabbed dashboard
│   │   ├── LoadingScreen.tsx  # Loading states
│   │   └── *.css             # Component styling
│   ├── contexts/             # React Context providers
│   │   └── AuthContext.tsx   # Authentication state management
│   ├── shared/               # Shared type definitions
│   │   └── types/            # TypeScript interfaces
│   │       ├── user.types.ts   # User and stats interfaces
│   │       ├── auth.types.ts   # Authentication types
│   │       ├── api.types.ts    # API response types
│   │       ├── context.types.ts # Context types
│   │       └── index.ts        # Unified exports
│   └── assets/               # Static resources
├── data/                     # JSON data storage (file mode / migration fallback)
│   ├── users.json           # User accounts and progress
│   └── sessions.json        # Active user sessions
├── server.ts                # Express backend server
├── public/                  # Static assets
└── package.json            # Dependencies and scripts
```

## 🔧 Available Scripts

| Command | Description |
|---------|-------------|
| `npm run start` | Start both frontend and backend |
| `npm run dev` | Start frontend development server |
| `npm run server` | Start backend API server |
| `npm run build` | Build for production |
| `npm run test:e2e` | Run the complete desktop and mobile E2E suite |
| `npm run test:release` | Build and run all E2E tests required before deployment |
| `npm run preview` | Preview production build |
| `npm run lint` | Run ESLint |
| `npm run dev:full` | Run frontend and backend concurrently |

The Azure deployment job depends on a successful `test:release` run. A failed
E2E case blocks production deployment and uploads Playwright traces/screenshots
as workflow artifacts for diagnosis.

## 🌐 API Documentation

### **Authentication Endpoints**

#### Login
```http
POST /api/auth/login
Content-Type: application/json

{
  "username": "string",
  "password": "string"
}
```

#### Register
```http
POST /api/auth/register
Content-Type: application/json

{
  "username": "string", 
  "password": "string"
}
```

#### Logout
```http
POST /api/auth/logout
Content-Type: application/json

{
  "sessionId": "string"
}
```

### **User Management Endpoints**

#### Update Profile
```http
PATCH /api/user/profile
Content-Type: application/json

{
  "sessionId": "string",
  "profile": {
    "name": "string",
    "age": number,
    "monthlyBudget": number,
    "currency": "string"
  }
}
```

#### Update Goals
```http
PATCH /api/user/goals
Content-Type: application/json

{
  "sessionId": "string", 
  "goals": ["string"]
}
```

### **Community Endpoints**

```http
GET    /api/community/:sessionId
POST   /api/community/follow
DELETE /api/community/follow
POST   /api/community/party/create
POST   /api/community/party/invite
POST   /api/community/party/accept
POST   /api/community/party/leave
```

Community mutations authenticate with `sessionId` in the request body. Follow and
invite actions also accept `username`; party creation accepts `name`; accepting an
invitation accepts `inviteId`.

### **Feedback Endpoint**

```http
POST /api/feedback
```

Authenticated bug and feature submissions include structured report details and
browser diagnostics. The destination address is stored as the
`FEEDBACK_RECIPIENT_EMAIL` deployment secret and is never accepted from clients.

### **Experience Management Endpoints**

#### Update Experience Points
```http
PATCH /api/user/experience
Content-Type: application/json

{
  "sessionId": "string",
  "strengthDelta": number,      // Can be positive or negative
  "intelligenceDelta": number,  // Can be positive or negative  
  "charismaDelta": number      // Can be positive or negative
}
```

**Response:**
```json
{
  "success": true,
  "message": "Experience updated successfully",
  "user": {
    "id": "string",
    "username": "string", 
    "profile": { ... },
    "stats": {
      "experience": number,    // Total: strength + intelligence + charisma
      "shards": number,
      "strength": number,
      "intelligence": number,
      "charisma": number
    }
  },
  "changes": {
    "strengthChange": number,
    "intelligenceChange": number, 
    "charismaChange": number,
    "totalExperienceChange": number
  }
}
```

**Usage Examples:**
```bash
# Add 10 XP to strength only
curl -X PATCH "http://localhost:3001/api/user/experience" \
  -H "Content-Type: application/json" \
  -d '{"sessionId":"...", "strengthDelta":10, "intelligenceDelta":0, "charismaDelta":0}'

# Add XP to all attributes
curl -X PATCH "http://localhost:3001/api/user/experience" \
  -H "Content-Type: application/json" \
  -d '{"sessionId":"...", "strengthDelta":5, "intelligenceDelta":3, "charismaDelta":2}'

# Subtract XP (penalties)
curl -X PATCH "http://localhost:3001/api/user/experience" \
  -H "Content-Type: application/json" \
  -d '{"sessionId":"...", "strengthDelta":-2, "intelligenceDelta":0, "charismaDelta":0}'
```

#### Update Shards (In-Game Currency)
```http
PATCH /api/user/shards
Content-Type: application/json

{
  "sessionId": "string",
  "shardsDelta": number,      // Positive to add, negative to subtract
  "reason": "string"          // Optional reason for the change
}
```

**Response:**
```json
{
  "success": true,
  "message": "Shards updated successfully: Task completion",
  "user": {
    "id": "string",
    "username": "string", 
    "profile": { ... },
    "stats": {
      "experience": number,
      "shards": number,        // Updated shards balance
      "strength": number,
      "intelligence": number,
      "charisma": number
    }
  },
  "changes": {
    "shardsChange": number,      // The delta applied
    "newShardsBalance": number,  // Current shards after update
    "reason": "string"           // Reason provided (if any)
  }
}
```

**Usage Examples:**
```bash
# Add 50 shards for task completion
curl -X PATCH "http://localhost:3001/api/user/shards" \
  -H "Content-Type: application/json" \
  -d '{"sessionId":"...", "shardsDelta":50, "reason":"Task completion"}'

# Subtract 25 shards for shop purchase
curl -X PATCH "http://localhost:3001/api/user/shards" \
  -H "Content-Type: application/json" \
  -d '{"sessionId":"...", "shardsDelta":-25, "reason":"Purchased power-up"}'

# Add shards without reason
curl -X PATCH "http://localhost:3001/api/user/shards" \
  -H "Content-Type: application/json" \
  -d '{"sessionId":"...", "shardsDelta":10}'
```

**Error Handling:**
- Returns 400 if insufficient shards for subtraction
- Prevents negative shard balances
- Validates session and user existence

### **Utility Endpoints**

#### Health Check
```http
GET /api/health
```

**Response:**
```json
{
  "success": true,
  "message": "Server is running",
  "timestamp": "2025-10-04T09:00:52.997Z"
}
```

#### AI Health Check
```http
GET /api/ai/health
```

**Response:**
```json
{
  "success": true,
  "message": "AI health check completed",
  "data": {
    "azureAI": {
      "success": true,
      "message": "Successfully connected to agent: DailyTaskAgent"
    },
    "timestamp": "2025-10-05T11:00:00.000Z"
  }
}
```

### **AI Integration Endpoints**

#### Analyze Goals with Azure AI
```http
POST /api/ai/analyze-goals
Content-Type: application/json

{
  "sessionId": "string",
  "goals": {
    "longTermGoals": "string"    // Multi-line goals description
  },
  "userProfile": {
    "name": "string",
    "age": number,
    "currency": "string"
  }
}
```

**Response:**
```json
{
  "success": true,
  "message": "Goals analyzed successfully",
  "data": {
    "tasks": [
      {
        "title": "Morning Workout Routine",
        "description": "Complete 30-minute strength training session",
        "category": "fitness",
        "difficulty": "medium",
        "estimatedTime": "30 minutes",
        "xpReward": 75
      }
    ],
    "insights": [
      "Your goals show a strong focus on physical and professional development",
      "Consider balancing skill development with relationship building"
    ],
    "recommendations": [
      "Start with 2-3 daily tasks to build momentum",
      "Track progress weekly to maintain motivation"
    ],
    "goalAnalysis": {
      "strengths": ["Clear fitness objectives", "Professional growth mindset"],
      "challenges": ["Time management", "Consistency"],
      "priorities": ["Health improvement", "Skill development"]
    }
  },
  "metadata": {
    "processingTime": 2340,
    "agentUsed": "azure-openai-foundry"
  }
}
```

**Usage Example:**
```bash
curl -X POST "http://localhost:3001/api/ai/analyze-goals" \
  -H "Content-Type: application/json" \
  -d '{
    "sessionId": "your-session-id",
    "goals": {
      "longTermGoals": "• Build muscle mass through consistent gym routine\n• Learn JavaScript and Python for career advancement\n• Develop better communication skills"
    },
    "userProfile": {
      "name": "John Doe",
      "age": 28,
      "currency": "USD"
    }
  }'
```

**Features:**
- Automatically called when users complete goals setup
- Generates 5-8 personalized daily tasks based on goals
- Provides AI insights about goal patterns and motivations
- Offers actionable recommendations for goal achievement
- Categorizes tasks by difficulty and estimated time
- Assigns appropriate XP rewards (easy: 25-50, medium: 75-100, hard: 125-150, expert: 175-200)

## 💾 Data Storage & Architecture

### **Pluggable Storage with Repository Pattern**
The backend uses a repository pattern (`IUserRepository` / `ISessionRepository`) with three storage modes controlled by the `STORAGE_MODE` environment variable:

| Mode | Description | Use Case |
|------|-------------|----------|
| `file` | File-based JSON storage (`data/users.json`, `data/sessions.json`) | Local development |
| `cosmos` | Azure Cosmos DB NoSQL (serverless) | Production |
| `migration` | Lazy migration: Cosmos first → file fallback → auto-migrate on access | Transitioning to Cosmos |

### **Azure Cosmos DB Schema**
Each user is stored as up to 5 sub-documents in a single Cosmos partition (partition key: `/userId`):

| Sub-document | Contents |
|---|---|
| `profile` | username, email, auth, stats, goals, profile data |
| `tasks` | AI-generated and user-created tasks |
| `shop` | shop items (wishlist) and inventory |
| `history` | activity history (heatmap) and task completion history |
| `rewards` | unclaimed rewards from daily activity analysis |

Sessions are stored in a separate container with TTL-based auto-expiry (24 hours).

### **File-Based Storage (Legacy)**
- **User data**: `data/users.json` - Player profiles, stats, and progress
- **Sessions**: `data/sessions.json` - Active authentication sessions
- Used as fallback during migration mode

### **Shared Type System**
Centralized TypeScript interfaces ensure consistency between frontend and backend:
```typescript
interface UserStats {
  experience: number      // Single source of truth for level calculation
  shards: number         // In-game currency
  strength: number       // Physical/action attribute XP
  intelligence: number   // Learning/mental attribute XP
  charisma: number      // Social/communication attribute XP
}
```

### **Experience-Based Leveling**
- **No stored level field** - Calculated dynamically from total experience
- **Prevents data inconsistency** - Level always matches experience
- **Future-proof** - Level formula changes apply to all users automatically

## 🎨 Theme & Design

### **Visual Identity**
- **Modern Light Theme** with professional blue gradients
- **Typography**: Orbitron (futuristic headers) + Rajdhani (clean body text)
- **Color Palette**: 
  - Primary Blue: #3b82f6
  - Secondary Cyan: #06b6d4
  - Accent Red: #ef4444 (Strength)
  - Accent Purple: #8b5cf6 (Charisma)

### **Interactive Elements**
- **Glass-morphism effects** with backdrop blur
- **Smooth hover animations** with transform and shadow effects
- **Progress indicators** with gradient fills
- **Ring chart visualizations** with SVG animations
- **Responsive grid layouts** adapting to all screen sizes

### **Accessibility Features**
- High contrast text ratios
- Keyboard navigation support
- Screen reader friendly structure
- Mobile-optimized touch targets (minimum 44x44px)
- Reduced motion support for users with motion sensitivity
- High contrast mode support

## 📱 Installing as a Mobile App (PWA)

### **Android Devices**
1. Open the website in **Chrome** or **Edge**
2. Tap the **menu (⋮)** in the top right
3. Select **"Add to Home screen"** or **"Install app"**
4. Tap **"Install"** in the confirmation dialog
5. The app icon will appear on your home screen

### **iOS Devices (iPhone/iPad)**
1. Open the website in **Safari**
2. Tap the **Share button** (square with arrow pointing up)
3. Scroll down and tap **"Add to Home Screen"**
4. Tap **"Add"** in the top right
5. The app icon will appear on your home screen

### **Benefits of Installing**
- ✅ **Instant Access** - Launch from your home screen like a native app
- ✅ **Offline Support** - Access cached content without internet
- ✅ **Full Screen** - No browser bars for immersive experience
- ✅ **Push Notifications** - (Future feature) Get notified about tasks and rewards
- ✅ **Faster Loading** - Cached resources load instantly

## 🔒 Security Features

- Password hashing and validation
- Session-based authentication
- Input validation and sanitization
- Error handling and user feedback

## 🐛 Troubleshooting

### Common Issues

1. **"Failed to save profile" error**
   - Fixed in latest version
   - Ensure both frontend and backend are running

2. **Dependencies not installed**
   ```bash
   rm -rf node_modules package-lock.json
   npm install
   ```

3. **Port conflicts**
   - Frontend: Change port in `vite.config.ts`
   - Backend: Change PORT in `server.ts`

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📝 License

This project is licensed under the MIT License.

## 🎯 Future Enhancements

### **Phase 1 - Core Features**
- [x] **Task Management System** - Create, assign, and complete attribute-specific tasks ✅ **IMPLEMENTED**
- [ ] **Achievement Engine** - Unlock badges and milestones
- [x] **Shop Functionality** - Purchase rewards with earned shards ✅ **IMPLEMENTED**
- [ ] **XP Multipliers** - Temporary boosts and power-ups

### **Phase 2 - Advanced Features**
- [x] **Azure Cosmos DB** - Cloud NoSQL storage with split sub-document schema ✅ **IMPLEMENTED**
- [ ] **Social Features** - Friend lists and progress sharing
- [ ] **Leaderboards** - Community rankings and competitions
- [ ] **Progress Analytics** - Detailed charts and insights

### **Phase 3 - Advanced AI Features**
- [x] **Smart Task Generation** - AI-powered personalized challenges ✅ **IMPLEMENTED**
- [x] **Goal Analysis** - AI insights and recommendations ✅ **IMPLEMENTED**
- [x] **Daily Activity Analysis** - AI-powered activity matching with reward calculation ✅ **IMPLEMENTED**
- [ ] **Progress Predictions** - ML-based goal achievement forecasting
- [ ] **Adaptive Difficulty** - Dynamic XP requirements based on user behavior
- [ ] **Advanced Recommendations** - Context-aware development suggestions

### **Phase 4 - Mobile & Extended Platforms**
- [ ] **React Native App** - Native mobile experience
- [ ] **PWA Support** - Offline functionality and push notifications
- [ ] **Desktop App** - Electron-based standalone application
- [ ] **API Integration** - Connect with fitness trackers and productivity tools

---

**Level up your life with Gamif.AI! 🚀**

*Transform your personal development journey into an engaging RPG experience where every skill learned and goal achieved contributes to your character's growth.*
