# Ant Flap - Free4Talk External App

**Ant Flap** is a React + TypeScript + Vite arcade game where a tiny ant flaps through the gaps in tree branches, built as an External App for [Free4Talk](https://free4talk.com). The game runs inside an iframe within Free4Talk rooms and talks to the host through the Free4Talk Integration Protocol.

## Overview

Ant Flap is a flappy-style game: tap or press Space to flap, and glide through the gaps in branching tree trunks. Every branch passed is one point, and the gaps get narrower while the trunks move faster the longer you survive.

- **One-button gameplay** — tap/click or <kbd>Space</kbd>/<kbd>ArrowUp</kbd> to flap
- **Procedurally spawned branches** with a gap that narrows as the score rises
- **Score + best score** persisted per browser (`antflap-store`)
- **Medals** at 5, 10, 20 and 30+ points
- **Web Audio sound effects** with a mute toggle (auto-muted in MINIMIZED display mode)
- **Share score** via the clipboard, with a fallback for permissions

The app follows the [Free4Talk External App Integration Protocol](https://github.com/daoquangphuong/app-store), communicating with Free4Talk via `window.postMessage` and rendering participant profiles with iframes.

## Development

### Prerequisites

- Node.js 18+ and pnpm
- Free4Talk account with Developer Mode enabled
- The app runs inside an iframe within Free4Talk rooms

### Local Development

```bash
# Start development server
pnpm dev

# Build for production
pnpm build

# Lint code
pnpm lint

# Run tests
pnpm test

# Preview production build
pnpm preview
```

### Project Structure

```
f4t-ant-flap/
├── src/
│   ├── App.tsx                 # Root: Free4Talk event wiring + <AntFlap />
│   ├── main.tsx                # React root rendering
│   ├── components/AntFlap.tsx  # Canvas, game loop, input, HUD and overlays
│   ├── store/free4talkStore.ts # Free4Talk participant and room state
│   ├── store/gameStore.ts      # Zustand store (best score, mute state)
│   ├── utils/flap.ts           # Pure game logic: world, physics, pipes, scoring
│   ├── utils/audio.ts          # Web Audio blips and mute state
│   └── App.css                 # Layout, HUD, overlays and responsive scaling
├── public/
│   ├── free4talk.js            # Free4Talk client (window.Free4Talk)
│   ├── icon.png                # 48x48 app icon
│   └── favicon.svg
├── index.html                  # HTML entry point
├── vite.config.ts              # Vite configuration (relative base)
├── eslint.config.js            # ESLint configuration
├── tsconfig*.json              # TypeScript configuration
└── package.json                # Dependencies and scripts
```

### Free4Talk Integration

The app integrates with Free4Talk using the official protocol:

1. **Initialization**: `window.Free4Talk()` is called in `App.tsx` to initialize the Free4Talk context.
2. **Ready state**: `free4Talk.sendReady()` sends the initialization-complete signal after a short delay.
3. **Participant info**: Receives `ME`, `PARTICIPANT_LIST` and `DISPLAY_MODE` events.
4. **Message handling**: Listens for `free4talk:message` (the game itself does not exchange moves yet).
5. **Display mode**: Auto-mutes audio when the display mode becomes `MINIMIZED`.

Key event listeners in `App.tsx`:

| Event                        | Detail                                    | Description                      |
| ---------------------------- | ----------------------------------------- | -------------------------------- |
| `free4talk:me`               | `{ from, data: { id, role } }`            | Current participant info         |
| `free4talk:participant-list` | `{ from, data: [{ id, role }] }`           | Updated participant list         |
| `free4talk:display-mode`     | `{ from, data: 'NORMAL' \| 'MINIMIZED' }` | Display mode change              |
| `free4talk:ready`            | `{ from, data }`                          | Initialization complete          |
| `free4talk:message`          | `{ from, data: string }`                  | Message from another participant |

`public/free4talk.js` provides `window.Free4Talk()` with `sendReady`, `sendMessage`, `sendTcpMessage` and `sendUdpMessage`. The app keeps its own room state in `src/store/free4talkStore.ts` (`me`, `participantList`, `displayMode`, `isReady`, `myBestScore`) and mirrors the local best score into it.

### Testing Locally

1. Open Free4Talk with developer mode:
   ```
   https://www.free4talk.com/room/abcde?app-store-dev=true
   ```
2. Open App Store and Add New App.
3. Load your app at `http://localhost:5173/`.
4. Verify:
   - `free4talk:ready` event received
   - `free4talk:me` event received with participant ID
   - `free4talk:participant-list` updated correctly
   - `free4talk:display-mode` handled (mute/unmute)
   - The game starts, flaps, scores and shows the game-over overlay

### Publishing Requirements

#### Required Files

- `index.html` - Main application entry point
- `icon.png` - 48×48 pixel PNG icon (must exist in `public/`)

#### Hosting

- Public GitHub repository with GitHub Pages enabled
- App accessible via `https://username.github.io/repo/path/`

#### Publishing Request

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

#### Content Policy

- ✅ Free and non-commercial
- ✅ No advertisements or monetization
- ✅ No personal information collection
- ✅ Follow Integration Protocol
- ✅ No negative performance impact on Free4Talk

#### Important Notes

- Keep the GitHub repository public.
- Do not rename/move the app directory after publication.
- Do not remove `index.html` or `icon.png`.
- Contact Free4Talk if changing repository or app path.

## Available Scripts

| Script         | Description                                       |
| -------------- | ------------------------------------------------- |
| `pnpm dev`     | Start development server at http://localhost:5173 |
| `pnpm build`   | Build production bundle (`tsc -b && vite build`)  |
| `pnpm lint`    | Run ESLint                                       |
| `pnpm test`    | Run unit tests (`node --test`)                    |
| `pnpm preview` | Preview production build                          |

## License

MIT License - feel free to use this code for your own Free4Talk External App.