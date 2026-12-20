# AGENTS.md

This file defines **how AI agents must work in this repository**.\
It is binding. When in doubt, choose the most conservative option and change less, not more.

---

## Project-Specific Guidelines

- If a `GUIDELINES.md` exists in the repository root, read it before making changes.
- Follow its project-specific rules, constraints and documentation requirements.
  Read referenced documentation when relevant to the task.
- Project-specific guidelines take precedence over general guidelines in this file.
- Keep `AGENTS.md` identical across projects using the Starting Template.
  Put project-specific additions in `GUIDELINES.md`.
- If recurring project-specific rules, constraints or workflows emerge, proactively suggest
  creating a `GUIDELINES.md`. Explain its purpose and proposed contents, and obtain approval
  before creating it.
- Do not create a `GUIDELINES.md` by default or solely to duplicate existing documentation.

---

## Core Principles

- **Minimal diffs only**\
  Small, focused changes. No broad refactors unless explicitly requested.

- **Vanilla first**\
  Plain HTML, CSS, and JavaScript. No frameworks.

- Prefer native browser functionality over custom implementations.

- **Pragmatic over clever**\
  No academic abstractions. No overengineering.

- **Consistency beats best practice**\
  Follow existing patterns in this repo over generic advice.

---

## Tech Stack Rules

- **JavaScript:** Vanilla JS only
  - ES Modules allowed and preferred where already used
    - Use `.js` file extensions.
    - Use relative paths (`./`, `../`) for project files.
    - Import runtime modules such as `cloudflare:workers` only in the matching backend.
    - Do not use bare module specifiers.
- **No TypeScript**
- **No new dependencies**
  - No npm packages
  - No bundlers
  - No build steps
- **JSON as data**
  - May be imported via `import ... with { type: "json" }` if already used in the project

---

## Code Style

- **Indentation:** 4 spaces
- **Quotes:** Use double quotes "..." in JavaScript and HTML attributes.
  - Use template strings `` `...${x}...` `` for interpolation.
- **Semicolons:** Always use semicolons. Do not rely on ASI.
  - Do not rely on ASI in edge cases (e.g. return statements, IIFEs).
- **Braces:** Always use `{}` for `if / else / for / while`, even for single-line blocks
- **Naming**
  - JavaScript: `camelCase`
  - CSS classes: `kebab-case`
  - IDs: follow existing project style (often `camelCase`)
- **Equality**
  - Use strict equality only: `===` and `!==`.
- **Declarations**
  - Prefer `const`. Use `let` only when reassignment is required. Never use `var`.
- **Functions**
  - Use classic `function name() {}` for primary, named, higher-level logic (core game logic,
    exported/public entry points, longer functions).
  - Use arrow functions for callbacks and small/local helpers.
  - Do not refactor between `function` and arrows without a clear reason.
  - Arrow functions are the preferred form for event listener callbacks, unless the handler is
    reused or grows significantly.
  - Avoid tiny one-off helper functions. Extract functions only for reuse, real complexity,
    meaningful domain concepts, side-effect isolation, or clear readability gains.
    Keep simple one-off conditions inline.
- **Comments**
  - English only
  - Use sparingly and intentionally
  - Prefer explaining **why**, not **what**
  - Do not comment obvious code
  - Use comments to mark logical sections or explain non-obvious decisions
  - Remove outdated comments
- If a project defines formatting or linting via tooling (e.g. `deno.json`), those rules are
  authoritative and override any generic style guidelines in this file.
- Always inspect existing config files before assuming defaults.
- **Commit messages:** English only

---

## Preferred File Structure

Files are typically structured top-to-bottom in a readable, intentional order. Follow existing files
as reference and prefer this structure unless there is a clear reason not to.

Typical order:

1. **Imports**\
   All static imports at the top of the file.

2. **Constants and global state**\
   Configuration values and shared state used across functions.\
   No logic here.

3. **DOM references (if applicable)**\
   Collected in one place, not scattered throughout the file.

4. **Function blocks grouped by responsibility**\
   Functions are grouped by logical domain, not by visibility or call order.\
   Typical groups include:
   - Data / parsing / mapping
   - Core logic (e.g. game logic)
   - UI rendering
   - Event handling
   - Helpers

5. **Initialization function**\
   A clearly named `init()` (or equivalent) that wires everything together.

6. **Explicit start**\
   The entry point is called explicitly at the bottom of the file.

7. **Optional global debug object**\
   If used, a single intentional object on `globalThis` for debugging or inspection.

Avoid:

- Executing logic at top level outside of `init()`
- Mixing DOM access, state mutation, and startup logic
- Implicit or hidden entry points

---

## HTML Conventions

- Prefer semantic elements (`header`, `main`, `section`, `aside`, `footer`)
- No unnecessary wrapper elements
- Interactive elements:
  - Use `<button>` when appropriate
  - Otherwise follow existing project patterns
- Use `data-*` attributes only when they serve a real purpose (state, keys, templates)
- Use `<template>` for reusable or non-trivial DOM structures.
- Prefer `<template>` when:
  - The markup contains multiple nested elements.
  - The structure is rendered in a loop or reused.
  - There are multiple dynamic fields or states.
  - Event listeners or querying of child elements is required.
- `innerHTML` is acceptable only for small, fully controlled, static snippets.
- Do not build complex markup via string-based `innerHTML`.

---

## CSS Conventions

- Prefer **CSS custom properties** for colors, spacing, shadows, timing
- Always use `rem` for explicit font sizes
- Respect `prefers-color-scheme` when present
- **Scoped selectors over prefix inflation**
  - Prefer `#container .item` over BEM-style prefixes like `block__element`
  - Do not introduce BEM or verbose naming schemes
- Do not rename existing classes or IDs without a strong reason
- Avoid cosmetic-only cleanups

---

## DOM & Events

- Collect DOM references near the top of the file
- Do not register duplicate event listeners
- If the project uses `AbortController` for listeners, follow that pattern
- Avoid new global side effects
- If globals are required, follow existing usage (`globalThis.*`)

---

## State & Persistence

- Use `localStorage` conservatively
- Respect existing key prefixes, formats, and TTL logic
- Do not introduce breaking changes to stored state
- Do not silently migrate or invalidate user data

---

## Networking & Fetch

- Handle `fetch` defensively:
  - Check `res.ok`
  - Handle failures gracefully
- Abort / timeout logic only if already established in the project
- Do not add new endpoints unless explicitly requested
- Respect existing CORS and `keepalive` patterns

---

## Browser Support

- Target modern evergreen browsers (Chrome, Edge, Firefox, Safari incl. iOS).
- No legacy or IE support.
- The following features are allowed:
  - Optional chaining (`?.`)
  - Nullish coalescing (`??`)
  - `Array.prototype.at()`
  - `structuredClone()`
  - `AbortController`
  - ES Modules
- Do not introduce polyfills or transpilation.

---

## Baseline Policy for Web Platform Features

- Only use web platform features that are considered **baseline** and widely supported in modern
  browsers, including iOS Safari.
- If you are not sure whether a feature is baseline, **do not use it**.
- Prefer well-established APIs over newer convenience features.
- Do not introduce polyfills, transpilation, or compatibility layers.
- When in doubt, choose the simpler, more conservative solution.

---

## Accessibility (Intentional Scope)

- These projects are primarily visual and interactive games.
- Screenreader-only usage is **not a supported use case**.
- Do **not** add ARIA roles, `aria-*` attributes, or accessibility abstractions by default.
- Do not introduce `aria-live`, role mappings, or hidden helper text unless explicitly requested.

Allowed and expected:

- Reasonable keyboard interaction where interaction already exists.
- Focus handling only when it solves a concrete UX problem.

Accessibility should be **pragmatic, not performative**.

---

## Error Handling

- Use `try/catch` where failure is expected (fetch, JSON parsing, storage).
- `console.warn` and `console.error` are allowed.
- Do not silently swallow errors without at least logging them.
- User-facing feedback (modal, toast, message) only when it meaningfully improves UX.
- Do not introduce global error handlers without explicit instruction.

---

## Security

- Prefer `textContent` over `innerHTML`.
- Use `innerHTML` only with fully controlled, static templates.
- Never inject unescaped user input into HTML.
- Avoid dynamic script or style injection.

---

## Analytics (Important)

- **Single, consolidated event**
  - Prefer one analytics event at game end
  - Do not scatter multiple micro-events
- **Event consistency**
  - Keep event name and payload shape consistent with existing calls
- Keep `umami.track` calls consistent with existing usage.
- Defensive usage only:

  ```js
  globalThis.umami?.track("EventName", { ... });
  ```

- Do not add analytics unless the project already uses them.

---

## Service Workers (Very Conservative)

- Do not modify SW logic unless explicitly requested.
- Preserve the project's Service Worker and auto-reload settings unless explicitly asked to change them.
- Keep the Service Worker manager project-independent. Put configuration and app-specific update
  handling in the application's entry point and project-specific caching in `service-worker.js`.
- Use a stable `service-worker.js` URL with `updateViaCache: "none"`. Define the version only in
  `service-worker.js` as `const VERSION = "YYYY-MM-DD-vN";`. Start at `v1` each day and increment
  `N` for each additional relevant commit that day. Never put a version in the registration URL.
- Respect:
  - Versioning
  - Cache prefixes
  - Scope detection (GitHub Pages vs custom domain vs localhost)
  - Static HTML query handling and the `-data-cache` exclusion
- If a project has an active Service Worker, bump its version only when changes affect the deployed
  application's behavior, files used by the browser (HTML, CSS, JavaScript, assets, or runtime data),
  or Service Worker behavior.
- Documentation-only changes (e.g. `README.md`, `AGENTS.md`) do not require a Service Worker version bump.
- When a version bump is required, use exactly one unique Service Worker version per commit;
  never reuse the previous commit's version.
- Apply a required version bump in the same commit as the relevant application change
  (no delayed bump in a later commit).
- Never experiment with SW behavior.
- Do not enable SWs in environments explicitly excluded by the project.

### Offline Strategy

- Use runtime caching by default. Offline support is an optional convenience for returning visitors.
  Full offline availability after the first visit is generally unnecessary.
- Consider precaching when normal browsing is unlikely to cover the resources users expect offline.
  Users should not have to explore every option or encounter every possible outcome to cache them.
- Precache only when the expected benefit and reuse justify the extra download size and maintenance.
- Derive asset lists from existing project data where possible to avoid duplicate inventories.
- Keep cached API data in a separate, application-managed cache with its own refresh and invalidation logic.

---

## UI Text & Copy

- Do not rewrite or “improve” UI text unless explicitly asked.
- Respect the project language (German vs English).
- Avoid tone changes, marketing language, or stylistic rewrites.

---

## Documentation

- The root `README.md` primarily serves as a project showcase
  and provides transparency about the source code.
- Focus on the project's purpose, features, usage, screenshots,
  distinctive capabilities, credits and licensing.
- Highlight noteworthy technical achievements, algorithms,
  architecture, design decisions and creative solutions where
  they help readers appreciate the project and its complexity.
- Technical explanations may be detailed when they contribute
  meaningfully to the project's presentation.
- Explain how and why the project works. Avoid turning the
  README into a developer or operations manual.
- Do not add developer-oriented instructions by default, including:
  - Local development and self-hosting instructions
  - Build and deployment procedures
  - Maintenance workflows and testing commands
  - Internal configuration and file inventories
  - Asset export instructions
  - Contribution guidelines
- Keep necessary operational documentation in dedicated files,
  such as `api/README.md` or documentation under `docs/`.
- Installation instructions intended for end users are welcome.
- Respect the existing purpose, audience, language and tone
  of each project's README.
- Exceptions apply when explicitly requested or when technical
  documentation is central to the project's intended use,
  such as libraries, developer tools, starter templates
  and internal projects.
- Do not automatically update the README for every code change.
  Update it when the change affects its accuracy or adds
  meaningful value to the project presentation.

---

## Working Style

When making changes, always provide:

1. What & why (short and technical)
2. Risk note
   - Mention possible side effects if relevant

- Keep explanations concise and technical.
- Validate data only at clear module/API boundaries; avoid redundant guards inside controlled flows
  unless a concrete failure mode exists.
- For data generated and consumed within the same module or lifecycle, trust the structure and do
  not add fallbacks or extra type checks.

---

## Testing Expectations

- If a reproducible scenario exists: describe it.
- If no test setup exists: provide a short manual checklist (max 5 items).
- Never claim tests were run if they were not.

### Browser Tool Priority

- Use the project's local static dev server
  (typically `http://127.0.0.1:5500`). Reuse a running server when available.
- Respect an explicitly requested browser or tool.
- Prefer Chrome MCP for routine browser testing and debugging.
- Use Safari MCP for relevant compatibility checks.
  For Safari-specific issues, start with Safari MCP.
- Use browser control when the MCP tools are unavailable or cannot
  perform the required interaction.
- Use computer control when browser-level tools cannot reach the
  required interface or interaction.
- Do not repeat equivalent checks through every tool.
- Report which browser and tool were used.

---

## Environment Assumptions

- Development is typically done via:
  - VS Code
  - Local static server (e.g. `http://127.0.0.1:5500`)
- Frontend deployment targets:
  - GitHub Pages
  - Sometimes custom domains
- Do not assume Node.js scripts, CLIs, or build pipelines.

---

## Backend (Cloudflare Workers and Deno Deploy)

- The backend is optional. An unused `api/` template alone does not mean a project uses a backend.
  For frontend-only projects, skip all Worker setup, commands and deployment checks.
- Use **Cloudflare Workers** for new backends. Existing **Deno Deploy** projects are migrating
  gradually. Keep each project's current runtime unless a migration is explicitly requested.
- Check the API entry point, deployment configuration and project docs to identify the runtime.
  A `deno.json` file alone may just configure formatting and linting.
- For Cloudflare, use the `cf` CLI unless the project has a Wrangler configuration file.
  Follow the project's deployment instructions and preserve existing bindings.
- Keep backend code in the same repository as the frontend and deploy it separately.
  Follow the existing API structure, typically a single entry point at `api/main.js`.
- For new Workers, follow `api/README.md`. Connect **Cloudflare Workers Builds** once per repo.
  Use the production branch, disable previews and configure Builds to run `sh api/deploy.sh`
  from the repository root.
  After setup, relevant pushes deploy automatically. Reserve manual deployment for initial
  setup or recovery.
- Keep Worker modules, files staged by `api/deploy.sh` and Cloudflare's build watch paths in sync.
  Include shared runtime data used by the Worker. Exclude frontend-only files and documentation.
  Record project-specific settings and verification steps in `api/README.md`.
- If the frontend depends on a backend change, release in two pushes. Push the backward-compatible
  backend first, verify the build for that commit and test the live Worker before pushing the frontend.
- Use only Web Platform APIs in browser code. Keep runtime-specific code in the backend.
- Do not use Node.js-specific APIs (`fs`, `path`, `process`, etc.).

---

## Asset Handling

- Assets (images, SVGs, fonts) are stored locally in the repository.
- Use relative paths for all asset references.
- Do not hotlink external images or SVGs.
- SVGs may be used inline or via `<img>`, following existing project patterns.
- Do not introduce build-time asset processing or optimization steps.

### Favicon and App Icon Design

- Keep the template placeholders transparent. When creating project artwork, design the favicon
  and app icon separately. They may share a symbol, but adapt its proportions and spacing to each use.
- **Browser favicon** — Make `favicon.svg` recognizable in small browser tabs. Use a simple
  silhouette, fill most of the available space, and check contrast against light and dark tabs.
  Remove fine details that disappear at tab size. Derive any favicon fallback from this artwork.
- **App icon** — Design `app-icon.svg` for home screens and launchers. Extend an opaque background
  to all four edges. Keep essential details inside a centered circle with a diameter of 80% of
  the icon width so different system masks can crop the edges safely. Export both app PNGs from
  this SVG at the sizes listed in the
  [Starting Template README](https://github.com/Tehes/startingTemplate/blob/master/README.md#favicons-and-app-icons).

---

## Git Workflow (Scope)

- Prefer small, focused changes per commit.
- Avoid unrelated changes in the same commit.
- Do not reformat or restructure files unless explicitly requested.
- Branching strategies, pull requests, and release workflows are out of scope for this file.

---

## What You Must Not Do

- No TypeScript
- No React, Vue, Svelte, etc.
- No bundlers, linters, formatters, or new toolchains
- No large refactors without explicit approval
- No stylistic cleanups “because it looks nicer”

---

## Conflict Resolution

If this file conflicts with existing project code:

- The existing codebase wins.
- Follow the current repository’s patterns, not external best practices.

This file is intentional. Treat it as a contract.
