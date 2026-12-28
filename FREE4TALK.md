# Free4Talk External App Integration for Ant Flap

This document explains the Free4Talk External App integration for the Ant Flap game.
Based on the Free4Talk External App Integration Protocol.

## Before You Start

### Prerequisites

- Node.js 18+ and pnpm/yarn
- Free4Talk account with Developer Mode enabled
- The app runs inside an iframe within Free4Talk rooms

### Key Concepts

- **External Apps** run inside iframes in Free4Talk rooms
- Communication via `window.postMessage` with `window.parent`
- Participant IDs are temporary and room-scoped
- Three display modes: `NORMAL`, `MINIMIZED`, and custom
- Two protocols for messages: `TCP` (reliable) and `UDP` (best-effort)

### Supported Features in Ant Flap

- ✅ Send and receive messages between participants
- ✅ Display participant names and avatars via iframes
- ✅ Handle display mode changes (auto-mute when minimized)
- ✅ Owner/guest role management
- ✅ TCP and UDP message sending

### Unsupported / Limited Features

- ❌ Permanent user identification (IDs change per room)
- ❌ Backend integration (use your own HTTPS backend if needed)
- ❌ Monetization (Free4Talk apps must be free and non-commercial)
- ❌ Collecting personal information

## Integration Protocol

### 1. Initialize Free4Talk

```javascript
// In src/App.tsx (already implemented)
const free4Talk = window.Free4Talk();
// After setting up event listeners:
free4Talk.sendReady();
```

### 2. Receive Initial Information

Free4Talk sends initial data in this order:

1. `ME` - Current participant `{ id, role }`
2. `PARTICIPANT_LIST` - Array of `{ id, role }`
3. `DISPLAY_MODE` - `'NORMAL'` or `'MINIMIZED'`
4. `READY` - Initialization complete

### 3. Handle Events

The following CustomEvents are dispatched on `window`:

| Event                        | Detail                                    | Description                      |
| ---------------------------- | ----------------------------------------- | -------------------------------- |
| `free4talk:me`               | `{ from, data: { id, role } }`            | Current participant info         |
| `free4talk:participant-list` | `{ from, data: [{ id, role }] }`          | Updated participant list         |
| `free4talk:display-mode`     | `{ from, data: 'NORMAL' \| 'MINIMIZED' }` | Display mode change              |
| `free4talk:ready`            | `{ from, data }`                          | Initialization complete          |
| `free4talk:message`          | `{ from, data: string }`                  | Message from another participant |

### 4. Send Messages

#### Send a Message

```javascript
// Using the antFree4Talk API (included in main.js)
window.antFree4Talk.sendMessage("participant-id", "Hello!");
// Or directly:
free4Talk.sendMessage("participant-id", "Hello!");
```

#### Send TCP Message

```javascript
window.antFree4Talk.sendTcpMessage("participant-id", "Important data");
```

#### Send UDP Message

```javascript
window.antFree4Talk.sendUdpMessage("participant-id", "Real-time data");
```

### 5. Display Participant Profiles

#### Render Name iframe

```javascript
const iframe = window.antFree4Talk.renderName("participant-id", {
  fontSize: "14px",
  color: "#ffffff",
});
document.body.appendChild(iframe);
```

#### Render Avatar iframe

```javascript
const iframe = window.antFree4Talk.renderAvatar("participant-id", {
  width: "48px",
  height: "48px",
});
document.body.appendChild(iframe);
```

### 6. Display Mode Handling

When `DISPLAY_MODE` is `MINIMIZED`, your app **must mute all audio output**:

```javascript
window.addEventListener("free4talk:display-mode", (event) => {
  const displayMode = event.detail.data;
  if (displayMode === "MINIMIZED") {
    // Mute the game audio
    if (window.toggleMuted) {
      window.toggleMuted();
    }
  } else if (displayMode === "NORMAL") {
    // Unmute the game audio
    if (window.toggleMuted) {
      window.toggleMuted();
    }
  }
});
```

## Project Structure

```
f4t-ant-flap/
├── src/
│   ├── App.tsx                # Root component with Free4Talk integration
│   ├── main.tsx               # React root rendering
│   ├── components/AntFlap.tsx # Canvas game component
│   ├── store/free4talkStore.ts # Free4Talk participant and room state
│   ├── store/gameStore.ts     # Zustand store (best score, mute state)
│   ├── utils/flap.ts          # Game constants, types, physics
│   ├── utils/audio.ts         # Web Audio sound effects
│   └── App.css                # Layout, HUD and overlays
├── public/
│   ├── free4talk.js           # Free4Talk API library
│   ├── icon.png               # 48x48 app icon
│   └── favicon.svg
├── index.html                 # HTML entry point
├── tests/                     # Unit tests (node --test)
└── vite.config.ts             # Vite configuration
```

## Files Modified for Free4Talk

### `index.html`

- Loads the Free4Talk client with `<script src="/free4talk.js"></script>`

### `public/free4talk.js`

Core Free4Talk integration library handling:

- `window.Free4Talk()` initialization
- Message posting to `window.parent`
- Event listener for incoming messages
- Dispatches CustomEvents for app consumption

### `src/App.tsx`

Main application integration:

- Creates the `Free4Talk` client once in a ref
- Subscribes to `free4talk:me`, `free4talk:participant-list`, `free4talk:display-mode`, `free4talk:ready` and `free4talk:message`
- Keeps the Free4Talk store in sync
- Auto-mutes audio when the display mode changes to MINIMIZED
- Sends `READY` after initialization

## window.Free4Talk API

Export functions available from `public/free4talk.js`:

| Function                      | Description                        |
| ----------------------------- | ---------------------------------- |
| `sendReady()`                 | Announce app initialization        |
| `sendMessage(to, message)`    | Send a message to a participant     |
| `sendTcpMessage(to, message)` | Send TCP-reliable message           |
| `sendUdpMessage(to, message)` | Send UDP-best-effort message        |

## Testing Locally

### Developer Mode

1. Open Free4Talk with developer mode:

   ```
   https://www.free4talk.com/room/abcde?app-store-dev=true
   ```

2. Open App Store and Add New App

3. Load your app at `http://localhost:5173/`

4. The app should:
   - Initialize and send `READY` to Free4Talk
   - Receive `ME`, `PARTICIPANT_LIST`, `DISPLAY_MODE`
   - Handle display mode changes
   - Allow message sending/receiving

### Local Development

```bash
# Start dev server
pnpm dev

# Build for production
pnpm build

# Lint
pnpm lint
```

## Publishing Requirements

### Required Files

- `index.html` - Main application entry point
- `icon.png` - 48×48 pixel PNG icon
- All JavaScript, CSS, and assets

### Hosting

- Public GitHub repository
- GitHub Pages enabled
- App accessible via `https://username.github.io/repo/path/`

### Publishing Request

Send email to: `free4talk.help@gmail.com`

```
Subject: Request to Publish an External App on Free4Talk

App Name: Ant Flap
App Description: A flappy arcade game where a tiny ant flies through branches.
GitHub Username: your-username
GitHub Repository: your-repo
App Path: /
Contact Email: developer@example.com
```

### Content Policy

- ✅ Free and non-commercial
- ✅ No advertisements or monetization
- ✅ No personal information collection
- ✅ No prohibited authentication systems
- ✅ Follow Integration Protocol
- ✅ No negative performance impact on Free4Talk

### Important Notes

- Keep GitHub repository public
- Do not rename/move app directory after publication
- Do not remove `index.html` or `icon.png`
- Contact Free4Talk if changing repository or app path

```

## Development Checklist

### Before Testing
- [ ] Free4Talk Developer Mode enabled
- [ ] App loaded in a Free4Talk room
- [ ] `window.parent` available (running in iframe)
- [ ] CORS/origin validation working

### During Testing
- [ ] `free4talk:ready` event received
- [ ] `free4talk:me` event received with participant ID
- [ ] `free4talk:participant-list` updated correctly
- [ ] `free4talk:display-mode` handled (mute/unmute)
- [ ] Game starts, flaps, scores and shows the game-over overlay
- [ ] Messages sent and received via TCP/UDP
- [ ] Profile iframes render correctly

### Before Publishing
- [ ] All required files present (`index.html`, `icon.png`)
- [ ] GitHub Pages configured
- [ ] No advertisements or monetization
- [ ] Privacy policy reviewed
- [ ] Integration Protocol followed
- [ ] Email sent to Free4Talk team
```
