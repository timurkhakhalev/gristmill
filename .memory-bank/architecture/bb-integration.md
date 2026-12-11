# BB agent route

The optional **bb** route uses the installed BB app and the provider subscription of the user.
Gristmill does not restrict the BB CLI version. It validates command responses against the fields that it uses. Additional response fields are accepted.
Transcription and recording stay on their existing routes.

## Harness selection

- Settings → Providers → **Coding agents (bb)** lists the available harnesses with their bb logos.
- This screen sets the sequence in pickers, enables or disables each harness and marks the default harness.
- Gristmill also stores the default model and reasoning level of each harness. The initial value is the first model of the harness. This screen does not edit it.
- Gristmill copies these preferences one time from the bb `providerOrder` and `defaultProviderId`. After that, they belong to Gristmill. Gristmill never writes them back to bb.
- The chat composer (also the empty-chat bar) has a bb-style picker: harness tabs, model search in a virtual list and a reasoning row.
- The **API** tab of the picker sets the chat back to the configured Cloud, Local or Self-Hosted route.
- Chat and meeting summaries use the default harness and its default model, unless their task picker pins a different selection (Settings → Models → Tasks, **bb** tab).
- A disabled harness gives no selection, and Gristmill reports it. A different harness never replaces it.
- Main gets logos only from the bb loopback route `/api/v1/system/providers/*/logo`. It accepts only bounded SVG and sends it to the renderer as an image data URL. A provider can have no logo (`logoUrl` is `null`). Then the renderer shows a generic icon.

## Runtime contract

### CLI discovery

- Main runs the BB CLI script with the Node runtime of the app. The prompt text goes to stdin.
- Main looks for the CLI in this sequence:
  1. `BB_CLI`
  2. `~/.local/bin/bb`
  3. The BB app bundle: `/Applications/bb.app/Contents/Resources/app.asar.unpacked/node_modules/bb-app/host-daemon/dist/bb`
- Thus the discovery does not depend on the terminal `PATH` when the app starts from Finder.
- Main calls the required command directly. CLI failures and invalid responses are errors.

### Server connection

- The BB CLI gets its server only from `BB_SERVER_URL`. If this variable is not set, the CLI uses the local BB server.
- BB can move its server to a different machine. Then this Mac is only a connected host. The BB data directory (`BB_DATA_DIR`, default `~/.bb`) keeps the remote `serverUrl` and the machine credential (`serverHeaders`) in `config.json`.
- BB gives a credential proxy only to its own threads. The proxy port is random and BB does not publish it. Thus Gristmill resolves the connection before each CLI call:
  1. A `BB_SERVER_URL` in the app environment (a BB thread or a development shell) has priority. Gristmill does not change it.
  2. Gristmill selects a route to the server. See the route rules below.
  3. If the route has headers, Gristmill starts its own loopback proxy. The proxy adds the headers to HTTP and WebSocket requests and sends them to the route URL.
  4. If the route has no headers, the CLI gets the route URL directly.
  5. If there is no `config.json`, the CLI uses the local BB server.
- `serverUrl` in `config.json` is only the anchor route. The BB host daemon also learns other routes to the same server, for example a direct Tailscale URL. It keeps them in `server-routes.json` in the BB data directory, with the `serverId` of the server. Gristmill uses this file in the same way as the host daemon:
  - It uses the file only when its `anchorUrl` is the `serverUrl` of `config.json`. Then the candidates are the learned routes in file order, and the anchor last.
  - It sends `GET /health` to all candidates at the same time, with the headers of each route and a 2-second timeout. A route is usable only if it answers `ok: true` with the same `serverId`.
  - It selects the first usable candidate in file order. It keeps this selection for 60 seconds.
  - If no candidate answers, it uses the anchor. Thus the CLI reports the real connection error.
- Reason: a user can turn off the anchor route (bb connect) and use a direct route. Without the learned routes, each Gristmill BB call then fails with `server_moved` or `503`.
- `server-routes.json` is an internal BB file, not a public contract. If its format changes, the parse fails and Gristmill uses only the anchor.
- Gristmill reads `config.json` and `server-routes.json` again for each call. When the route URL or the headers change, Gristmill replaces the proxy. Thus a later server move does not need an app restart.
- The proxy listens only on `127.0.0.1`. It rejects requests that have an `Origin` or `Sec-Fetch-Site` header, or a `Host` that is not loopback. Thus a browser page cannot use the credential. The proxy sends a request only when its target is a path (`/…`) on the configured server. It rejects an absolute, scheme-relative or other target that can change the destination host. The proxy does not log the headers.
- A moved server reports its own loopback URL in `bb settings show`. This URL is not reachable from this Mac. Thus logos use the same server URL as the CLI.
- The test runner sets an empty `BB_DATA_DIR` and removes `BB_SERVER_URL`. Tests do not reach the BB server or the credential of the developer.

### Projects and output

- Gristmill creates a separate BB project for each app profile under `userData/bb-agent` and saves the project ID there.
- This keeps the production, development and isolated test profiles separate.
- BB threads are hidden in BB, but you can inspect them there.
- Main reads `bb thread log --json --after-seq` for chat deltas and `bb thread output --json` for the final result.
- No provider credentials are copied into the Gristmill settings.

### Chat thread binding

- Each local Chat conversation has one persisted BB binding in the SQLite table `agent_bb_threads`: `conversation_id`, `thread_id` and `provider`.
- The first turn creates a thread and saves its ID before streaming. Later turns use `tell` on that ID, also after the app opens again.
- A new local Chat creates a separate thread.
- An existing chat without a binding sends the local history and the system instructions to its first thread.
- Follow-up turns send only the newest user message, without changes. They do not send system instructions, role labels or previous answers.
- The event cursor starts after the previous turn. Thus old deltas and completion events do not replay.

### Turn serialization

- Chat turns of one conversation run one at a time across windows. This includes stream completion and the Stop request of a cancellation.
- If the app opens again while its saved thread is still running, it waits for that turn before it sends another.
- A cancellation keeps the saved binding.
- A missing thread is an error. Gristmill does not create a replacement without notice.
- Model and reasoning changes go with `tell`. A change of the BB harness needs a new Chat.
- Direct API, Local and Self-Hosted chat routes continue to use the local conversation history, not an external thread ID.

### Renderer conversation identity and persistence

`useChatPersistence` owns the visible conversation ID and generation. Note changes, conversation loads and New Chat invalidate older reads before they can publish. Home and Note hosts do not keep a second ID. Each turn captures its destination; switch and New Chat cancel the stream, and an old turn cannot save into a different conversation.

The sender awaits and checks the saved user row before it starts AI. Completion awaits the assistant write. A failed write leaves its text and a retry action in the visible history. Retry uses the current validated destination and does not run AI again. A pending or failed write prevents the next submission. The submission lock includes conversation creation, streaming and completion persistence.

Explicit Stop discards partial persistence. Unmount can save a visible partial reply to the originating conversation. An invalidated stream does not update tool activity or cancel a newer stream. Main retains BB turn/Stop serialization across windows.

### Bridges and tokens

- A profile-local `.bb-connection.json`, outside the BB project directory, contains the loopback CLI bridge port and token. It has owner-only permissions.
- The agent workspace contains a small allowlisted tool wrapper for notes, folders, dictionary and snippets.
- Main removes the connection file at shutdown and before it creates a new bridge at startup.
- Do not put credentials in the agent prompt or in a log.
- The installed `~/.local/bin/gristmill` command reads a separate profile-local `.cli-read-connection.json` token. The bridge permits only read-only routes for this token.
- The BB wrapper keeps its write token for the existing embedded Chat tools.
- The packaged app installs or refreshes its managed launcher at startup. Explicit smoke profiles do not change the global command.
- In `userData/bb-agent`, the CLI selects the profile of that workspace automatically, independently of the app channel of the launcher.
- Outside BB, the launcher uses the channel of the app that installed it. Explicit `--profile` and `GRISTMILL_PROFILE` override these defaults.
- A closed workspace profile fails visibly. The CLI does not read a different profile.
- A call link (`<app protocol>://notes/<id>`, parsed by `src/contracts/noteLink.ts`) names its profile through the protocol: `gristmill` is production, `gristmill-dev` is development. The link replaces only the launcher default. When `--profile`, `GRISTMILL_PROFILE` or a workspace selects a different profile, the CLI rejects the link with exit code 2 and does not read any profile. A custom `GRISTMILL_PROTOCOL` makes links that the CLI does not accept.
- The agent guide is part of the CLI (`scripts/gristmill-cli-skills.cts`, printed by `gristmill skills get`). `skills/gristmill/SKILL.md` is only a discovery stub that points to it, so the guide always matches the installed CLI. `skills` output is Markdown also when stdout is redirected; only `--json` changes it.

### Bridge routes and access limits

- The loopback HTTP bridge is an internal integration contract. It is not a published general-purpose API.
- The bridge starts with the app. It binds `127.0.0.1` on the first free port in 8200–8219 and requires a Bearer token.
- The app makes two tokens at each start. Both connection files use mode 0600.
- The read token permits health and Note list, search, metadata, content, Summary and transcript. It does not permit all GET routes: folders, vocabulary, models and transcriptions stay closed.
- The write token permits Note create, patch and delete, folder list and create, Dictionary and Snippets list and update, local models, local-file transcription, and separate transcription and audio deletion.
- There are no folder edit or delete routes. `/v1/transcribe` uses an installed local model and a local file path. It does not run the full meeting and Summary pipeline.
- The BB tool wrapper has a narrower allowlist than the write token: Note read, create and patch, folder list and create, and Dictionary and Snippets operations. It does not expose Note delete or transcription and audio routes.
- Do not infer BB tool availability from the full route table. A read-token request to a write route fails as read-only.

### Chat prompt

- BB Chat gets the current Note ID and a short description of `gristmill` as a helper for more meeting information. `gristmill --help` shows the commands.
- These instructions are part of the Chat prompt, not a generated workspace `AGENTS.md`. Workspace preparation removes the old generated file.
- The agent reads other Notes on demand. It does not get the full embedded Note transcript in each BB prompt.
- Naming and Summary turns keep their full saved transcript context.

### Meeting run recovery

- The meeting run saves `bb_thread_id` before it waits for a summary.
- After a restart, a run at the summary stage examines the log and the output of that thread:
  - A completed result is used again.
  - A running turn is watched.
  - A failed or empty turn gets the saved summary prompt again.
- The transcript and the original tracks do not change.
- If a crash occurs after BB accepts a new thread but before Gristmill saves its ID, an orphan hidden thread can stay. The meeting run tries again visibly.

## Meeting context and JSON repair

### Transcript reuse

- The first naming or Summary turn sends a plain-text transcript in `<transcript>` tags.
- Later turns use it again when the latest actual transcript in the persisted BB user-message history is identical byte for byte.
- Speaker names are sent separately as accepted identities.
- Naming, Summary and task requests use the same speaker aliases and timestamps.
- A new or changed transcript is sent in full.
- Fictional examples do not count as the actual meeting transcript.
- Other provider routes still get the full necessary context.

### JSON repair

- Speaker naming and Recap validate strict JSON.
- Prioritized tasks return Markdown directly, without JSON repair. An empty response means no tasks.
- A reply that is not valid for the schema gets one correction request in the same conversation. A second invalid reply becomes a visible format error.
- Refusal and transport errors do not start a repair.
- The BB adapter returns the final text and has no native refusal metadata. Thus it reports `refusal: false`. The meeting JSON handling can find a refusal only from recognizable refusal text.
- Meeting JSON repair on BB uses `tell` on the saved `bb_thread_id` of the run. This includes repair turns.
- The user can request task and Recap actions independently. But their turns on one saved run go one at a time. The default CLI `tell` mode steers an active turn, so overlapping prompts could replace each other.
- This serialization does not change other provider routes or the revision checks of the Summary Markdown.

## Updating BB

A BB update does not require a Gristmill version change while the commands and required response fields stay compatible.
There is no version probe or upper version limit.

When the BB CLI contract changes:

1. Examine the installed CLI help and the provider and model JSON output.
2. Update the affected commands, schemas and contract tests.
3. Run the affected BB catalog, Chat and meeting tests, typecheck and lint.
4. Verify the affected behavior against the installed BB app in an isolated Gristmill profile.

Command errors and invalid required response fields stop the operation.
When BB is not available, Gristmill does not change to a BYOK or local model automatically.
