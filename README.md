# JobMutt

A desktop starter using Tauri 2, React, TypeScript, Vite, Tailwind CSS 4, and shadcn/ui.

## Development

```powershell
npm install
npm run tauri dev
```

The native app requires Rust, Microsoft C++ Build Tools, and WebView2 on Windows.
See [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

For the frontend alone, run `npm run dev`. The Rust greeting example requires the native app.

## Build

```powershell
npm run build
npm run tauri build
```

`npm run build` checks TypeScript and creates the frontend in `dist`.
`npm run tauri build` compiles the desktop app and creates platform installers.
Use `npm run tauri build -- --debug --no-bundle` to compile a debug executable without installers.

## UI components

shadcn/ui is initialized in `components.json`. Button, Card, Input, and Label are included.
Add components with:

```powershell
npx shadcn@latest add dialog
```

Import components using the `@/` alias. Tailwind and theme variables live in `src/index.css`.
The starter screen is `src/App.tsx`; the Rust greeting command is `src-tauri/src/lib.rs`.
