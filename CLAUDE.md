# Smart Home — web frontend (v1)

React SPA that controls ESP32 bedroom clocks through the Laravel backend in `../smartHome`. The browser talks
**only** to the backend, never to a device. The backend's `../smartHome/CLAUDE.md` is the source of truth for the
API, broadcasts, error codes and device behaviour. Read it before changing anything that calls the API.

```
Browser ──▶ web (nginx :5173) ──/api, /sanctum, /up──▶ backend nginx (nginx:80) ──▶ Laravel
                              └──/app/* (WebSocket)──▶ reverb:8080
```

- Design sources: the "Smart Home App — Frontend Design Brief (v1)" PDF and the Claude Design canvas
  https://claude.ai/artifact/Jv3qv67Kv3AA3QLBSxWka7 (boards: Sign in/up, Dashboard, Device detail, Add device,
  Alarm editor, Settings, States, Components, 390 px checks).
- Language: **JavaScript (JSX), not TypeScript**. Tests: Vitest + React Testing Library (jsdom). No linter yet.

## Running it

Everything runs in Docker (Colima on this machine). The backend stack must be up first. This stack joins its
external network `smarthome_default`.

```bash
cp .env.example .env                    # REVERB_APP_KEY = backend's REVERB_APP_KEY (public value)
docker compose up -d --build            # production build behind nginx → http://localhost:5173
docker compose stop web && docker compose --profile dev up dev   # Vite + HMR on the same port
```

| Command | Purpose |
| --- | --- |
| `docker compose up -d --build` | Rebuild and restart `web` after code changes (prod image) |
| `docker compose logs -f web` | nginx access/error log (proxy problems show here) |
| `make test` | Run the test suite once (`make test-file F=src/pages` for one file/folder, `make test-watch` to watch) |
| `make build` | Compile check without the stack (`npx vite build` in Docker) |
| `make check` | Tests + build |
| `docker run --rm -v "$PWD":/app -w /app node:22-alpine npm install <pkg>` | Add a dependency (keeps `package-lock.json` in sync; the image uses `npm ci`) |

Fake clock for testing without hardware: see `../smartHome/CLAUDE.md` ("Fake clock"). Add it by IP in the
Add device flow; its pairing code is printed in `docker logs fake-clock`.

### Docker / proxy details

- `Dockerfile` stages: `deps` (npm ci) → `dev` (Vite) | `build` → `runtime` (nginx:1.27-alpine).
- `docker/nginx/default.conf.template` is rendered by envsubst (`BACKEND_UPSTREAM`, `REVERB_UPSTREAM`). Upstreams
  are variables with `resolver 127.0.0.11`, so nginx starts even when the backend is down. Keep it that way.
  Use `$http_host` for `Host` so Laravel sees the browser's origin.
- `docker/nginx/40-runtime-env.sh` writes `/env.js` (`window.__ENV__.REVERB_APP_KEY`) at container start, so one
  image works with any key. `public/env.js` is the dev stub. In dev the key comes from `VITE_REVERB_APP_KEY`.
- The Vite dev proxy (`vite.config.js`) mirrors the nginx routes. Targets come from `BACKEND_URL` / `REVERB_URL`
  (defaults: `localhost:8080` / `localhost:8081` for running Vite on the host).
- Ports bind to `127.0.0.1` unless `.env` sets `BIND_ADDR=0.0.0.0` (to test on a phone at
  `http://<mac-ip>:5173`). That origin must also be in the backend's `SANCTUM_STATEFUL_DOMAINS`.

## Auth and same-origin rules (easy to break)

- Sanctum SPA cookie session. Call `GET /sanctum/csrf-cookie` before login/register (done in `api.login` /
  `api.register`). axios sends `X-XSRF-TOKEN` (`withCredentials` + `withXSRFToken`). A 419 refreshes the cookie and
  retries once.
- The app's origin **must** be in the backend's `SANCTUM_STATEFUL_DOMAINS`. Port 5173 already is. A new port →
  add `localhost:<port>` there. Otherwise login answers 400 ("only available from the web UI") or 401.
- Login body is `{login, password, remember}`: `login` is an email **or** username. Register sends `email`,
  `password`, `password_confirmation`.
- `GET /api/auth/status` → `{has_users, has_owner, registration_open}`. `registration_open` (no owner yet) → `/login`
  redirects to `/register` (owner sign-up); otherwise `/register` redirects to `/login`. Members join only through
  `/invite/:token` (`GET /api/auth/invitations/{token}`, then register with `invitation`; 404 `invitation_invalid` or
  422 on `invitation` → the "can't be used" screen).
- Any 401 (except calls marked `skipAuthRedirect`) clears `['user']`, and `RequireAuth` sends the user to `/login`.

## Code map (`src/`)

| Path | What |
| --- | --- |
| `api/client.js` | axios instance, `ApiError {status, code, errors, data, retryAfter}`, `ERR` (error codes), `describeError(err, fallback, noun)` (maps backend `code`s to user text; `noun` names the device, default "clock"), `noResponseText(noun)`, connection reporting |
| `api/endpoints.js` | One function per backend route. Unwraps Laravel `{data: …}` |
| `hooks/keys.js` | `qk`: every query key. Never write a key literal elsewhere |
| `hooks/useAuth.js` | `useUser` (`['user']`, null when signed out), `useAuthStatus`, `useLogin`, `useRegister`, `useLogout` |
| `hooks/useDevices.js` | `useDevices`, `useDevice`, rename/settings/remove mutations, `patchDeviceCache`, `storeDevice` |
| `hooks/useAlarms.js` | `useAlarms` → `{alarms, stale}`, optimistic create/update/delete with rollback, `MAX_ALARMS` |
| `hooks/useReadings.js` | `useReadings(id, RANGE.DAY \| RANGE.WEEK)` (`RANGE` = `'24h'`/`'7d'`) → `[{t, temperature, humidity}]` |
| `hooks/useLights.js` | `useLights({enabled})`, `useBoardLights(devices)` → `{boards, lights, query}` (lights joined with their boards, fetched only while there is a board), `useUpdateLight` (`{id, name?, room?}`, optimistic, rolls back only that light), `usePressLight` (`mutate(id)`: queues the press, stays pending until `.light.pressed` or a poll says it ended → final press with the board's `on`; `failed` rejects with `error.code`; not cached), `waitForPress`, `patchLights` |
| `hooks/useDrivers.js` | Hardware drivers: `useDrivers(id)` → `{drivers, stale, query}`, `useDriverWatch` (renews `/watch` while Data is open), `useUpdateDriverSettings`, `useSetDriverRunning` (optimistic), `useDriverRuns`, `useRunDriverTest`, `useStopDriverTest`, `applyDriverData` / `applyDriverTest` (Echo) |
| `hooks/useHome.js` | Owner only: `useInvitations`, `useCreateInvitation` (url shown once), `useRevokeInvitation`, `useMembers`, `useSetMemberPermissions` (optimistic per device row), `useRemoveMember`, `memberPermissions` |
| `hooks/usePairing.js` | Add device: `useScan` (start + poll fallback, `SCAN_TIMEOUT`), `useProbe`, `usePairStart`, `usePairConfirm` |
| `hooks/useRealtime.js` | Echo `private-users.{id}` → writes into the query cache |
| `lib/connection.js` | Store for server reachability (+ `/up` probe while down) and socket state (`useConnection`) |
| `lib/echo.js` | Laravel Echo (Reverb) on the page's own host/port. Private-channel auth via axios to `/api/broadcasting/auth` |
| `lib/format.js` | Clock/date in device tz, `describeDays`, `rssiToBars`, `timeAgo`, countdowns, `describeNextAlarm` |
| `lib/lightPresses.js` | Results of queued light presses: `settlePress(press)` (from `.light.pressed` or a poll), `onPressFinal(id, fn)`, `PRESS_STATUS`. Keeps a result that beats the POST's answer for 60 s |
| `lib/useNow.js` | One shared 1 s ticker for every clock and countdown |
| `lib/useDismiss.js` | Close a menu/popover on outside press or Escape |
| `lib/lights.js` | `isSwitchBoard`, `withBoards` (light online = its board's), `lightsOf(lights, deviceId)`, `groupByRoom`, `ROOMS`, `roomOptions`, `isDefaultLightName`, `describePress(on)`, `describeSwitchError` |
| `lib/drivers.js` | Driver manifest helpers: `keyLabel` (labels from keys: manifests have none), `sampleTiles`, `controlFor`/`stepFor`, `changedSettings`, `testInput`, `runLog`, `mergeRunUpdate`, `RUN_STATUS`, `FIELD_TYPE` |
| `lib/permissions.js` | `ROLE`, `PERM`, `isOwner(user)`, `can(device, perm)`, `lockHint`, `togglePermission` (View rule) |
| `lib/deviceTypes.js` | `DEVICE_TYPE` (`device.type` values), `CAP` (`capabilities` values), `deviceNoun(device)` ("switch" / "clock" for user text) |
| `lib/deviceName.js` | `DEVICE_NAME_MAX`, `deviceNameError()`: the device-name rule |
| `components/ui.jsx` | Button (variants + `loading`), IconButton, Toggle (`role="switch"`), TextField, SelectField, StatusBadge, WifiIndicator, FadeValue, Skeleton, Spinner, Banner (`tone` error/warn/info), EmptyState (`icon`/`media`, title, text, action, `card`), ErrorState (title + `describeError` + Try again), BrandName, AuthLogo |
| `components/Modal.jsx` | Modal (bottom sheet < 768 px), SidePanel, ConfirmDialog. Escape, focus trap, focus restore |
| `components/Toast.jsx` | `useToast()` → `success/error/info(msg, {retry})`. Success hides after 3 s. `useToastMutate()` → `run(mutation, vars, {action, success, onSuccess, onError, describe})`: error toast "Couldn't {action} — …" with Retry (`describe` defaults to `describeError`) |
| `components/device.jsx` | ClockDisplay, SensorTile, DeviceCard (+ skeleton, DeviceGridSkeleton), `sensorsOf`, `sensorValue`, `hasCap` |
| `components/HistoryChart.jsx` | Recharts, two Y axes, 24 h / 7 d tabs, empty + skeleton states |
| `components/alarms.jsx` | AlarmRow (+ row menu, swipe to delete), DayPicker (ISO days + presets), TimePicker (24 h, arrows/wheel/typing), SnoozeSelect, `DEFAULT_SNOOZE` |
| `components/lights.jsx` | LightsCard (dashboard) + skeleton, LightTile (press = press the board button and show its answer for 4 s, pencil or long-press = rename + room), BoardRow |
| `components/PairingCodeInput.jsx` | 6 boxes: auto-advance, backspace, arrows, paste/autofill |
| `components/AppShell.jsx` | TopBar, UserMenu, ConnectionBanner. Mounts `useRealtime` |
| `components/drivers.jsx` | `DriverList` (Drivers tab of Device settings): one card per driver with Data / Settings / Test, stop confirm, run log |
| `components/home.jsx` | `InvitationList` (rows + inline revoke confirm) |
| `pages/` | `Auth` (SignIn/SignUp/InviteSignUp), `Home` (members + invitations tabs), `InviteMember`, `DeviceAccess` (per-member permission grid), `Dashboard`, `AddDevice` (nested route modal), `DeviceDetail`, `AlarmEditor`, `DeviceSettings` (fields by capability; also the switch-board panel), `Lights` |
| `styles/global.css` | Design tokens as CSS variables on `:root` + all component classes + breakpoints |

Routes: `/login`, `/register`, `/invite/:token`, `/` (dashboard), `/devices/add` (modal over the dashboard, owner),
`/devices/:id`, `/lights` (a switch board's `/devices/:id` redirects there), `/home` (owner; `?tab=invitations`).
Owner-only routes sit under `RequireOwner` in `App.jsx`.
Settings and the alarm editor are local state inside Device detail, not routes. Device settings has two tabs: Device
(needs Settings) and Drivers (View is enough, so the gear is open to every viewer).

## Conventions

- **Data flow:** every API call goes through TanStack Query hooks in `hooks/`. Components stay presentational
  and get data from hooks. The v2 mobile app is meant to reuse the hooks, so keep UI concerns (toasts,
  navigation) out of them: pass `onSuccess`/`onError` at the `mutate()` call site.
- **Query keys:** `['user']`, `['auth-status']`, `['devices']`, `['device', id]`, `['alarms', id]`,
  `['readings', id, range]`, `['discovery']`, `['lights']`, `['drivers', id]` (`{data, meta}`), `['driver-runs', id, driverId]`. Change a device through `patchDeviceCache`/`storeDevice` so the list
  and detail stay in sync.
- **Live data:** Echo events update the cache (`setQueryData`). Don't refetch on each push. Polling (15 s) only
  runs while the socket isn't `connected`. Event names have a leading dot: `.device.state`, `.device.status`,
  `.discovery.finished`, `.alarm.ringing`, `.light.updated`, `.light.pressed`, `.driver.data`, `.driver.test`
  (appended to its run), `.drivers.updated` (refetch).
- **Generic devices:** render from `type` + `capabilities` (`sensorsOf`, `sensorValue`, `hasCap`), never hard-code "clock"
  or a state field name. Compare types and capabilities against `DEVICE_TYPE` / `CAP`, never a string literal.
- **Mutations with toasts:** use `useToastMutate()` from a component that stays mounted until the request
  settles (TanStack drops `mutate()` callbacks of an unmounted component). That's why the alarm editor hands
  delete to the alarms card via `onDelete`.
- **Errors:** branch on `err.code` against `ERR.*` (`device_unreachable`, `device_unauthorized`, `device_rejected`,
  `invalid_pairing_code` + `data.attempts_left`, `pairing_locked` + `retryAfter`, `unsupported_device_type`,
  `press_expired`) and on
  422 `err.errors` (`fieldErrors(err)` → `{field: first message}`). Show user text via `describeError()`.
- **Alarms:** offline-first. The backend DB is the source of truth for user changes. A write to an unreachable
  clock answers 202 and stays `sync_status: pending` until the clock is back. Writes are optimistic and roll back
  on error with an error toast + Retry. Alarms stay editable when the device is offline or `meta.stale`. Max 5 alarms in the UI (`MAX_ALARMS`; the backend allows 10). `days` are ISO weekdays
  (1 = Mon), `[]` = one-shot. Time is `"HH:MM"` 24 h.
- **Removing a device:** a 503 `device_unreachable` offers "Remove anyway" (`?force=1`).
- **Device time** is rendered client-side from `useNow()` in the device tz (`state.tz` → `settings.tz`), not
  from `state.time`.

## Design rules (from the brief)

- Dark only. Use the tokens in `global.css` (`--bg #0E1013`, `--surface #171A1F`, `--surface-raised #20242B`,
  `--border #2A2F37`, `--text #E8EAED`, `--text-2 #9AA0A6`, `--accent #4C8DFF`, `--temp #FF9F43`, `--hum #3EC7E0`,
  `--ok`, `--warn`, `--err`). Don't use raw hex in components.
- Inter (bundled via `@fontsource/inter`, works offline on the LAN). Tabular figures (`.num`, `.clock`) for
  every changing number. Clock 40 px on cards, 96 px hero (64 px < 768 px).
- 16 px card radius, 12 px controls, 1 px borders, no heavy shadows. Motion 150–200 ms ease-out. Values fade
  on change (`FadeValue`) with no layout shift. Honour `prefers-reduced-motion`.
- Breakpoints: ≥ 1200 px 3-col grid / detail split; 768–1199 px 2 cols / single column; < 768 px 1 col, modals
  become bottom sheets.
- Icons: lucide-react outline only. Icon-only buttons need `aria-label`.
- Every screen needs its loading (skeleton, no full-page spinners), empty, offline and error states. Use `EmptyState` / `ErrorState` from `ui.jsx` for them.
- Accessibility: 44 × 44 px targets, WCAG AA contrast, visible focus ring, real `<button>`/`<a>`/`<label>`.

## Known gaps / decisions

- Brief vs backend: pairing is `/api/pairing/start|confirm` (not `/api/devices/pair/*`), and settings go to
  `PUT /devices/{id}/settings`. The backend creates the device on confirm, so Add device step 2 pairs and step 3
  renames (`PATCH /devices/{id}`).
- The room picker from the brief is built for lights only (`room` on a light); clocks still have no room field.
- `next_alarm` may be `"HH:MM"`, an ISO datetime (what `/api/devices` sends today) or an object. `describeNextAlarm` handles all three. Days are shown
  only when the object carries them.
- The bundle is split into `react`, `charts`, `realtime` chunks (`vite.config.js`). Recharts is the bulk of it.

## Smart switches (Lights)

Design: canvas row "Smart switches — one Lights group" (S1 dashboard card, S2 add switch, S3 Lights, S4 390 px).
The backend implements the contract below (`LightController`). Test without hardware with the fake switch board
(`make fake-switch` in `../smartHome`, see its CLAUDE.md).

Contract (the backend's `../smartHome/CLAUDE.md` is the reference):
- A switch board is a device: `type: "switch"`, `type_label`, `capabilities: ["switch"]`, `state.wifi_rssi`, plus
  the usual `online`, `last_seen_at`, `last_ip`, `fw_version` (no button count on the device). Rename/settings/remove
  go through the existing device routes. Discovery items carry `type` and `buttons` (count). Pairing is unchanged.
- A light is one button of a board: `{id, device_id, button, name, room}`. **No on/off state**: the board owns it.
  Pairing creates one per button, named by the board or `Button {n}`, `room: null`. Its online state is its board's.
- `GET /api/lights` → `{data: [light]}`. `PATCH /api/lights/{id}` `{name?, room?}` → `{data: light}` (DB only, works
  offline; needs Settings). `POST /api/lights/{id}/press` (needs Control) **queues** the press → 202
  `{data: press}`, press = `{id, light_id, device_id, button, status, attempts, on, error, queued_at, finished_at}`,
  `status` `queued` → `running` → `done` (`on` = the board's answer: `true`/`false`, `null` if it didn't say) or
  `failed` (`error {code, message}`: a device code, or `press_expired` when the board stayed busy too long). Offline
  board → 503 `device_unreachable` at once. `GET /api/lights/{id}/presses/{pressId}` (needs View) → the press's
  current state (kept 10 min; 404 when unknown): the polling fallback. Nothing goes in the DB.
- Broadcast `.light.updated {light}` after a rename/move, `.light.pressed {press}` when a queued press ends
  (`done`/`failed`, to everyone who can view the board). `useRealtime` hands it to `settlePress`; `usePressLight`
  waits for it, polls every 1 s while the socket is down (5 s as a safety net while it's up) and gives up after
  90 s with `device_unreachable`.

UI rules: switch boards get no dashboard card; one Lights card lists the lights. `useLights` only runs while the
user has a switch board (pages use `useBoardLights`, which does this). Use `describeSwitchError` for light errors ("Switch didn't respond").
Never show a light as on/off from stored data: the UI has a Press action and shows the board's answer ("Turned on" /
"Turned off" / "Pressed") for a few seconds as local component state, never in the query cache. No "All off".

## Roles and permissions

- `user.role` is `owner` or `member` (`useIsOwner()`). Owner only: Add device, Remove device (settings danger zone),
  `/home` (members, invitations), the top-bar nav and the menu's Home section.
- Each device carries `permissions` (`view`, `control`, `alarms`, `settings`); check with `can(device, PERM.X)`. A
  light's permissions are its board's (`light.board` from `withBoards`). Whole sections a member can't use are
  hidden; single actions inside a visible section are shown locked with `<Locked hint={lockHint(perm)}>` (and
  `Toggle locked`). Pressing a light needs Control; renaming it needs Settings.
- `.device.permissions {device_id, permissions}` patches the device; `[]` calls `forgetDevice` (device, alarms,
  readings, lights) and `onAccessLost` (AppShell leaves that device's page and toasts). An unknown device refetches.
- Tests: `renderWithProviders(ui, {user: makeOwner()})` seeds the signed-in user; `makeMember()`, `makeMemberRow()`.

## Tests

- Config is the `test` block in `vite.config.js`; setup in `src/test/setup.js`. Tests sit next to the code as
  `*.test.js(x)`.
- `src/test/utils.jsx`: `renderWithProviders(ui, {route, path, queryClient})` (QueryClient + MemoryRouter + Toast,
  plus a `data-testid="location"` probe for navigation), `createTestQueryClient()` (no retries, `staleTime:
  Infinity`, so seeded cache data is never refetched), `queryWrapper(qc)` for `renderHook`, `deferred()` for
  optimistic states. `src/test/fixtures.js`: `makeDevice`, `makeAlarm`, `alarmsResponse`, `unreachableError`,
  `validationError`.
- Mock the API with `vi.mock('../api/endpoints')` (automock) and set per-test results with
  `api.x.mockResolvedValue(...)`. Mocks reset between tests (`mockReset`). Set mocks **before** rendering when the
  call happens on mount. Mock `../lib/echo` in anything that mounts `useRealtime`.
- TanStack v5 passes `mutationFn` a second argument: assert hook-bound API calls with `mock.calls[0][0]`, not
  `toHaveBeenCalledWith`.
- `it.fails(...)` marks a known bug. When you fix it, the test starts failing: change it to `it(...)`.

## Before you finish a change

1. `make check` passes: tests are green and `vite build` compiles with no errors.
2. `docker compose up -d --build` and check the screen in a browser at 1440, 768 and 390 px, including its
   loading, empty, offline and error states. Check that the console has no errors.
3. New backend route → add it to `api/endpoints.js` and wrap it in a hook. Don't call axios from components.
4. Backend contract changed → update this file and the hooks, and keep `../smartHome/CLAUDE.md` as the reference.

## Hardware drivers

Design: canvas page "Device drivers" (D1–D7, DM1–DM3). Backend routes are in `../smartHome/CLAUDE.md`
(`/api/devices/{id}/drivers…`). Everything renders from the manifest (`data_fields`, `settings_schema`,
`tests[].inputs`); never hard-code a driver id or field. Permissions: View → Data, Control → start/stop and tests,
Settings → driver settings (shown locked otherwise). Settings save inline ("Sent to device" / the device's reason),
not with a toast. One test runs per device (409 `driver_test_running`). The design's `stop_effect` and per-field
labels aren't in the API: the card quotes `description` and labels come from `keyLabel`.
