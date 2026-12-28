# Ant Flap - Agents Documentation

This document provides guidelines and instructions for agents working on the Ant Flap Free4Talk External App project.

## Project Overview

Ant Flap is a React + TypeScript + Vite-based arcade game that runs as an External App within Free4Talk rooms. The player taps or presses Space to flap a small ant through the gaps in branching tree trunks; every branch passed is one point, and gaps narrow / speed rises as the run goes on.

## Development Commands

| Command        | Description                                       |
| -------------- | ------------------------------------------------- |
| `pnpm dev`     | Start development server at http://localhost:5173 |
| `pnpm build`   | Build production bundle (`tsc -b && vite build`)  |
| `pnpm preview` | Preview production build                          |
| `pnpm lint`    | Run ESLint                                       |
| `pnpm test`    | Run unit tests (`node --test`)                    |

## Code Style Guidelines

### TypeScript

- Use TypeScript with strict mode enabled
- `tsconfig.json` includes `noUnusedLocals`, `noUnusedParameters`, `erasableSyntaxOnly`
- Import extensions are allowed (`allowImportingTsExtensions: true`)
- Use `global.d.ts` for global type declarations

### React Components

- Functional components with hooks
- Use `useEffect` for side effects
- Use `useRef` for DOM references and mutable values
- Game state lives in refs; React state only drives the HUD/overlays
- Components should be pure where possible
- Export default for component usage

### Game Logic (`src/utils/flap.ts`)

- Pure logic only: no DOM, no rendering, no audio
- Exports: `W`, `H`, `GROUND_H`, `GROUND_Y`, `PIPE_W`, `GAP_INIT`, `GAP_MIN`, `SPAWN_MARGIN`, `GRAVITY`, `FLAP_V`, `MAX_V`, `SPEED_START`, `SPEED_MAX`, `SPAWN_INTERVAL`, `ANT_R`
- Exports types: `FlapPhase`, `FlapAnt`, `Pipe`, `Particle`, `Cloud`, `FlapWorld`, `FlapResult`
- Exports functions: `clamp`, `currentGap`, `medalForScore`, `shareText`, `circleRectHit`, `createFlapWorld`, `startFlapRun`, `flapAnt`, `updateFlap`
- `updateFlap(world, dt, phase)` takes a normalized dt (one frame ≈ 1) and returns `{ gained, died, gameOver }`

### Audio (`src/utils/audio.ts`)

- Web Audio synth only, no audio files
- `sfx.flap()`, `sfx.score()`, `sfx.hit()`, `sfx.setMuted(boolean)`
- Audio is optional: never let a missing `AudioContext` break the loop

### Game Store (Zustand)

- Store located at `src/store/gameStore.ts`
- Uses `persist` middleware with name `antflap-store`
- State: `best` (number, score), `muted` (boolean)
- Actions: `setBest`, `toggleMuted`

### Free4Talk Store (Zustand)

- Store located at `src/store/free4talkStore.ts`
- In-memory shared state: `me`, `participantList`, `participantScores`, `displayMode`, `isReady`, `myBestScore`
- Actions: `setMe`, `setParticipantList`, `setParticipantScore`, `setMyBestScore`, `setDisplayMode`, `setReady`
- The Free4Talk client stays outside the store and is cached in `App.tsx` with a ref

## Project Structure

```
f4t-ant-flap/
├── src/
│   ├── App.tsx               # Root with Free4Talk integration
│   ├── main.tsx              # React root
│   ├── components/
│   │   └── AntFlap.tsx       # Canvas game component (loop, input, HUD, overlays)
│   ├── store/
│   │   ├── free4talkStore.ts # Free4Talk shared state
│   │   └── gameStore.ts      # Game state
│   ├── utils/
│   │   ├── flap.ts           # Pure game logic
│   │   └── audio.ts          # Web Audio sound effects
│   └── App.css               # Layout, HUD, overlays, responsive scaling
├── public/
│   ├── free4talk.js          # Free4Talk API (window.Free4Talk)
│   ├── icon.png              # 48x48 app icon
│   └── favicon.svg
├── tests/
│   ├── flap.test.mjs         # Pure logic tests (node --test)
│   ├── free4talkStore.test.mjs
│   └── responsive-layout.test.mjs
├── index.html                # Entry point
├── vite.config.ts
├── eslint.config.js
├── tsconfig*.json
└── package.json
```

## Free4Talk Integration Guidelines

### Initialization

```typescript
const free4Talk = window.Free4Talk();
// After setting up event listeners:
free4Talk.sendReady();
```

### Event Handling

Listen for these CustomEvents on `window`:

| Event                        | Detail                                    | Description                      |
| ---------------------------- | ----------------------------------------- | -------------------------------- |
| `free4talk:me`               | `{ from, data: { id, role } }`            | Current participant info         |
| `free4talk:participant-list` | `{ from, data: [{ id, role }] }`           | Updated participant list         |
| `free4talk:display-mode`     | `{ from, data: 'NORMAL' \| 'MINIMIZED' }` | Display mode change              |
| `free4talk:ready`            | `{ from, data }`                          | Initialization complete          |
| `free4talk:message`          | `{ from, data: string }`                  | Message from another participant |

### Display Mode Handling

When display mode is `MINIMIZED`, mute all audio:

```typescript
window.addEventListener("free4talk:display-mode", (event) => {
  const displayMode = event.detail.data;
  if (displayMode === "MINIMIZED") {
    if (window.toggleMuted) {
      window.toggleMuted();
    }
  } else if (displayMode === "NORMAL") {
    if (window.toggleMuted) {
      window.toggleMuted();
    }
  }
});
```

### API via `window.Free4Talk`

Functions available from `public/free4talk.js`:

| Function                      | Description                  |
| ----------------------------- | ---------------------------- |
| `sendReady()`                 | Announce app initialization  |
| `sendMessage(to, message)`    | Send a message to a participant |
| `sendTcpMessage(to, message)` | Send TCP-reliable message    |
| `sendUdpMessage(to, message)` | Send UDP-best-effort message |

## Testing

### Local Testing

1. Open Free4Talk with developer mode:
   ```
   https://www.free4talk.com/room/abcde?app-store-dev=true
   ```
2. Load app at `http://localhost:5173/`
3. Verify all Free4Talk events fire correctly

### Manual Checklist

- [ ] `free4talk:ready` event received
- [ ] `free4talk:me` event received with participant ID
- [ ] `free4talk:participant-list` updated correctly
- [ ] `free4talk:display-mode` handled (mute/unmute)
- [ ] Game starts, flaps, scores and shows the game-over overlay
- [ ] Best score persists after reload (`antflap-store`)
- [ ] Messages sent and received via TCP/UDP

### Automated Checks

- `pnpm test` — pure logic tests for `src/utils/flap.ts` plus store/layout regressions
- `pnpm lint` — ESLint (react-hooks, react-refresh)
- `pnpm build` — `tsc -b && vite build`

## Publishing

### Required Files

- `index.html` must exist at the app path
- `icon.png` (48×48px) must exist in `public/`

### Hosting

- Public GitHub repository
- GitHub Pages enabled
- App accessible via `https://username.github.io/repo/path/`

### Publish Request

Send email to `free4talk.help@gmail.com` with:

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
- ✅ Follow Integration Protocol
- ✅ No negative performance impact

## License

MIT License - feel free to use this code for your own Free4Talk External App.