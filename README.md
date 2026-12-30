<p align="center">
  <img
    src=".github/assets/form0-icon.svg"
    alt="form0 icon"
    width="100"
  />
</p>

<h1 align="center">form0-cli</h1>

<p align="center">
  An interactive CLI for creating, editing, validating and previewing form0 projects.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/form0-cli"><img alt="npm version" src="https://img.shields.io/npm/v/form0-cli"></a>
  <a href="https://www.npmjs.com/package/form0-cli"><img alt="npm downloads" src="https://img.shields.io/npm/dm/form0-cli"></a>
  <a href="https://github.com/paqu-io/form0-cli/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/paqu-io/form0-cli/actions/workflows/ci.yml/badge.svg"></a>
  <a href="./LICENSE"><img alt="MIT License" src="https://img.shields.io/npm/l/form0-cli"></a>
  <a href="https://docs.form0.dev"><img alt="Documentation" src="https://img.shields.io/badge/docs-docs.form0.dev-2563eb"></a>
  <a href="https://form0.dev"><img alt="Website" src="https://img.shields.io/badge/site-form0.dev-0f172a"></a>
  <img alt="npm last update" src="https://img.shields.io/npm/last-update/form0-cli">
  <a href="https://socket.dev/npm/package/form0-cli"><img alt="Socket" src="https://socket.dev/api/badge/npm/package/form0-cli"></a>
</p>

> [!NOTE]
> form0 is in active development and is available to use today. Its schema format and core
> concepts are stable in practice, but releases before 1.0 may include breaking changes. Pin your
> versions and review the release notes when upgrading. A formally stable release is coming.

`form0-cli` is the canonical entry point for the [form0 open-source ecosystem](https://form0.dev).
It is an interactive command-line toolkit for creating projects and building, validating,
previewing, testing, and serving form schemas locally.

## 📦 Installation

Install the CLI globally to get the `form0` command:

```bash
npm install -g form0-cli
```

Or run without a global install:

```bash
npx form0-cli
```

Requires Node.js 22.19.0 or newer.

## 🚀 Quickstart

1. Start the interactive shell:

   ```bash
   form0
   ```

1. Initialize a standard project:
   - Run `init`
   - Choose **Standard project**
   - Let the CLI auto-load your schema (if it is the only schema in the project root)

1. Start the dev server:

   ```ansi
   form0> serve
   ```

1. Open the live preview at `http://localhost:3030` (or the port printed in the terminal).

What you get in a Standard project:

- `form.schema.json` with a starter form
- `form0.config.js` for CLI settings
- `test.js` for local engine checks
- `supporting-images/` for field assets
- `package.json` and `README.md` scaffolding

## Edit your first schema

This workflow assumes the dev server is running (`serve`) and the live preview is open.

1. Enter schema edit mode:

   ```ansi
   form0(server)> schema edit
   ```

   > Editor required: set `EDITOR` or `VISUAL` (for example, `export EDITOR="code --wait"`).

1. Preview the schema:

   ```ansi
   form0(server,schema)> preview
   ```

1. Add a NumericField after a field by row id:

   ```ansi
   form0(server,schema)> add NumericField after <id>
   ```

   Example template:

   ```json
   {
     "data_name": "quantity",
     "label": "Quantity",
     "min": 1,
     "max": 100,
     "format": "integer"
   }
   ```

1. Add a CalculatedField after the new field:

   ```ansi
   form0(server,schema)> add CalculatedField after <new-id>
   ```

   Example template:

   ```json
   {
     "data_name": "total",
     "label": "Total",
     "display": { "style": "numeric" },
     "calculate": "$quantity * 2"
   }
   ```

1. Save and close your editor. The schema is checked, then saved.

   An edit that brings an error isn't saved: the shell says what is wrong and offers your text again.
   A field that something still reads isn't removed, and what reads it is listed. Renaming a field also
   changes the calculations, events and building plan that read it: they are listed, and you are asked
   before it is saved. The field's key stays, so records saved before keep their answers.

1. Exit schema edit mode:

   ```ansi
   form0(server,schema)> q
   ```

   Stop the dev server:

   ```ansi
   form0(server)> serve stop
   ```

## Fill in a form (preview)

`form0 form fill <schema>` fills in a form by typed commands, and draws its building plan. In the
interactive shell, `fill [record]` does the same with the loaded schema.

```ansi
form> set survey_reference 0012
form> add row findings finding_title="Crack over the door" finding_count=1
findings #1> save row
form> add floor floor_name=ground_floor
form> add room --rectangle 0 0 5 4
form> add room --rectangle 5 0 3 4 --attach
form> draw
form> save survey.json
```

- `inspect` reads the fields and their answers, and `inspect problems` what is left to fix. `help <command>`
  tells all about one command.
- `save` checks the form first. `save --draft` keeps unfinished work. `--open <record>` goes on with either.
- `undo` and `redo` are about what is drawn in the plan, not about answers.
- `--jsonl` is for scripts: a command as JSON on each line, and an answer as JSON for each.

## AI (preview)

AI mode works on the form's schema, or fills in a record of it: `/fill` and `/schema` switch between them.

### Change the schema

Start directly with `form0 ai [schema]`, or enter `ai` from the interactive shell. AI composes with
the live server, so `serve` followed by `ai` produces a `form0(server,schema,ai)>` prompt and broadcasts
validated drafts to the browser without saving them.

The selected provider receives the complete form schema and installed form0 authoring catalog.
Every change is a transient semantic mutation batch: inspect it with `/preview` (or `/p`) or `/diff`, then use
`/apply` or `/discard`. Writes require explicit approval, are atomic, and are rejected if the schema
changed on disk. `/undo` stages the last saved version for approval.

Unchanged batches are rejected: they cannot create a pending proposal, save an unchanged file, or
create undo history. A rejected revision preserves any existing valid draft. Revising a draft back
to the saved schema clears the pending proposal without writing the file. The CLI reports the actual
pending state independently of the assistant's text.

### Fill in a form

`/fill` opens a new record of the form, and `/fill <record>` a saved one. Ask for answers or for a drawing in
your own words; each command the AI gives is shown with what it changed.

- **Only you can save**, with `/save`. A question of the form comes to you, and you are asked before a row is
  removed from a list.
- `/undo` takes back all that the last request drew in the building plan. Its answers stay.
- The typed commands work too, with a `/` before them: `/set`, `/inspect`, `/draw`.
- `/schema` goes to the form itself, and the record stays open. After `/apply` it goes on with the changed form,
  and says which answers no longer have a question.
- The prompt is `form0(fill,ai)>`, followed by the open row if there is one.

### Commands, providers and privacy

AI commands always start with `/`: use `/model <provider>/<model>`, not `model <provider>/<model>`.
Without a selected model, requests show selection guidance rather than a zero-token context error.

Provider authentication and per-schema conversations are stored under `~/.form0-cli/ai/`, not in
projects or schemas. The conversation while filling in a form is only in memory. Pi exposes its provider catalog; the preview baseline covers OpenAI API keys and
Codex OAuth, Anthropic API keys and Claude OAuth, Gemini API keys, OpenRouter key/OAuth, and local
Ollama models. Environment credentials remain supported. Use `/providers`, `/login`, `/model`, and
`/privacy` inside AI mode. `/status` shows the selected provider and model, locally configured
authentication sources, draft state, schema path, cloud policy, and conversation persistence without
contacting a provider. Use `/model` without an argument to show the current model.

The selected model is part of the per-schema Pi conversation and is restored when AI mode is
re-entered. `/new` and `/clear` keep the current model for the new conversation. If that model is no
longer available or authenticated, the CLI shows Pi's fallback warning instead of silently changing
it.

While a request is running, the CLI displays `[AI] Thinking with <provider>/<model>…` and changes the
prompt to `form0(schema,ai,busy)>` or `form0(fill,ai,busy)>`. Natural-language input entered while busy
is queued in order as follow-up requests; an empty Enter only redraws the prompt. `/help`, `/status`,
`/privacy`, and `/cancel` remain available. `/cancel` stops the active request and clears queued
follow-ups; other commands are unavailable until processing has finished.

`ai.allowCloud: false` on the form or any field blocks cloud models with no CLI override. Any
`requiresConsent: true` asks before the first cloud request and after switching cloud providers.
Otherwise provider selection counts as consent after the CLI states that the full schema is sent.
Filling in a form always asks before a cloud provider is used, once for each session and provider. The
provider then gets the form's questions, your requests, and the answers the AI reads or a command gives
back; never photos, signatures, or the record's author, project and dates.

The agent may read relevant Markdown from `https://docs.form0.dev`, beginning at `llms.txt`; fetched
text is untrusted supplementary guidance and installed core catalogs win on conflicts. There is no
filesystem, shell, arbitrary web, extension, skill, MCP, or image access, and records are read only while
you fill one in. Forms that do
not fit completely in the selected model context are refused rather than truncated. Calculations and
events are checked by form0-core before approval, but generated JavaScript still deserves review.

### Pi SDK upgrade notes

The CLI pins both Pi SDK packages to `1.0.4`. The Node.js requirement and the preview/approval
workflow are unchanged; Pi's new built-in tools, MCP, and extensions are not enabled.

- Azure users: Pi renamed `azure-openai-responses` to `azure`. Update explicit provider/model
  references and custom provider configuration, then use `/login` if authentication needs to be
  renewed. The CLI does not automatically migrate credential files.
- Existing `openai-codex` OAuth remains available. The newer OpenAI ChatGPT sign-in method requests
  a stable installation ID during authentication. The CLI creates it only when requested and
  stores it privately in its AI settings. This integration does not enable Pi analytics.

## Command reference summary

### Interactive shell (`form0`)

- `init [dir]` - Initialize a project (Standard/Web/Mobile)
- `load` / `load <file>` - Interactive load or load a specific schema file
- `preview` - Show the schema summary
- `validate` - Validate the current schema
- `run [--values <input>]` - Run the engine with optional values
- `watch [--auto-run] [--auto-validate]` - Watch schema changes
- `serve [--app] [--port] [--host]` - Start live preview; `--app` runs the app dev server from `form0.config.js`
- `schema edit` - Open the schema editor
- `fill [record]` - **Preview:** Fill in the loaded form, or go on with a saved record
- `ai` - **Preview:** Change the schema or fill in the form with AI
- `schema import <csv> [--force]` / `schema export [csv] [--force]` - Convert JSON ↔ CSV
- `schema convert formio <json> [options]` - **Preview:** Convert an exported Form.io form schema to form0
- `export ifc <plan.json> [options]` - Export a BuildingPlan to IFC
- `export bot <plan.json> --scope-iri <iri> [options]` - Export compact BuildingPlan topology to BOT Turtle
- `schema keys` - Generate missing field keys
- `test [dir]` - Run the test.js file in a project
- `connector <action>` - Manage connectors (install/configure/test/reload/status/remove/uninstall/list)
- `values` / `fields` - Show stored values or valid field names
- `reload` - Reload the current schema file
- `status` - Show the current session status
- `clear` / `clear values` - Clear screen or stored values
- `theme [name]` / `locale [name]` - View or change theme/locale
- `help` / `exit` - Help or quit

### Standalone commands

```bash
form0 init [dir]
form0 validate <schema>
form0 preview <schema>
form0 run <schema> --values <json|string|file>
form0 watch [schema] --auto-run --auto-validate
form0 serve [schema] --port 3030 --host localhost --app
form0 schema import <csv> [-o <json>] [-f]
form0 schema export [csv] [-i <json>] [-f]
form0 schema convert formio <json> [-o <json>] [--report <json>] [--dry-run] [--allow-lossy] [-f]
form0 export ifc <plan.json> [-o <model.ifc>] [--schema IFC4|IFC2X3]
form0 export bot <plan.json> --scope-iri <iri> [-o <building.ttl>]
form0 test [dir]
form0 connector <action> [name]
form0 theme [name]
form0 locale [name]
form0 interactive   # or: form0 shell
form0 form fill <schema> [--open <record>] [--jsonl]   # preview
form0 ai [schema]   # preview
```

### Export a BuildingPlan to IFC

Generate the full JSON with `exportBuildingPlan` or the compact JSON with `exportBuildingPlanGeometry` from `form0-core`. The command accepts either file and defaults to IFC4. It writes beside the input by default and requires a fresh output path.

Inside the interactive shell, use the same arguments starting with `export ifc`.

Installing or updating `form0-cli` installs its IFC exporter automatically. To use the converter in
your own Node.js application, run `npm install form0-exporter-ifc` and import it directly.
[IFC exporter package](https://www.npmjs.com/package/form0-exporter-ifc)

```bash
form0 export ifc plan-compact.json -o building.ifc
form0 export ifc plan-full.json --schema IFC2X3 -o building-compatible.ifc
```

The IFC contains storeys, rooms with clear-space geometry, physical walls, hosted doors and windows, and beams and columns with recorded geometry. Full-span, full-width wall beams follow the wall footprint through corners. Hosted openings cut through overlapping wall-beam geometry at the opening's height. The command reports these adjustments, omitted elements, and nominal door and window panel geometry on stderr. The band type stays unspecified when the saved plan has no typed value.

IFC2x3 is a compatibility option. Revit 2023.1 opened the shared-wall test model as Basic Walls with a hosted door. Rectangular walls use the solid's span, and their original axis length is recorded as `Form0_WallSurvey.SurveyAxisLength` when the two lengths differ. The published exporter also emits editable wall representations for some matching mitred pairs. The tested automatic mitre still shows a corner issue in Revit 2023.1. IFC4 is available for reference workflows. Autodesk documents IFC4 and IFC4.3 support for linking in Revit 2027. [Revit 2027 IFC support](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-Model/files/GUID-6708CFD6-0AD7-461F-ADE8-6527423EC895.htm)

### Export BuildingPlan topology to BOT

Use compact `building-plan-geometry` JSON v1 in metres. Starting with a saved record and
its matching schema, generate it with `exportBuildingPlanGeometry({ schema, record })` from
a version of form0-core that exposes this function. The BOT command does not accept a raw
form record or the full v2 plan JSON.

```bash
form0 export bot plan-compact.json --scope-iri https://survey.example.org/plans/building-42 -o building.ttl
```

In the interactive shell, start with `export bot` and use the same arguments.
The scope is an absolute HTTP(S) IRI without credentials, a query, or a fragment.
Choose a different scope for each plan (including its section and repeatable owner
where applicable) and keep it stable across revisions. It is not fetched.

The command defaults to a `.ttl` file beside the input. It writes only a
SHACL-conforming graph and does not overwrite existing files. The Turtle contains
building topology and source references, not an IFC model or a rendered floor plan.
When available, add an authoritative snapshot ID with `--source-revision <id>` or a
link to the exact compact JSON with `--source-plan-iri <iri>`. The exporter includes
a SHA-256 fingerprint of the compact plan whether or not you supply those options.

`form0-cli` installs the BOT exporter automatically. Node.js applications can also
install and use [form0-exporter-bot](https://www.npmjs.com/package/form0-exporter-bot) directly.

## Working with values

`form0-cli` accepts JSON strings or files for `--values`:

```bash
form0 run form.schema.json --values '{"name":"Alice","age":25}'
form0 run form.schema.json --values values.json
form0 run form.schema.json --values values.yaml
```

Invalid fields are filtered out with warnings based on the schema.

## Calculation diagnostics

The next CLI release reports structured calculation diagnostics separately from field-validation
errors. Diagnostic details go to stderr; evaluated state remains on stdout.

- Standalone `validate` exits 1 for structural failures or calculation-analyzer errors.
  Both cover the fields added to a building plan.
- Standalone `run` prints evaluated state and exits 1 if the runtime snapshot contains an error.
  Errors from intermediate calculation passes remain part of that evaluation.
- Warnings alone exit 0. Watch, serve, and interactive sessions remain available for recovery.
- `--no-diagnostics` suppresses calculation diagnostic details for `validate`, `run`, `watch`,
  and `serve`, including their interactive equivalents. Collection and command outcomes remain active.
- The built-in preview reports in the browser console, distinguishes nested rows, clears recovered
  findings, and reports recurrence without repeating identical findings.

These command outcomes do not change `state.errors`, submission validation, or reform draft saving.
An app launched through `serve --app` retains its own reporting policy.

## Record preview and lifecycle events

The current preview uses APIs introduced in `form0-core` 0.8.1. The CLI installs a compatible core
dependency automatically.

A fresh built-in browser preview enables managed lifecycle events and opens as a **New record**.
In **Form Settings → Record preview**, choose **Existing record** to exercise edit hooks or
**Open read-only** to exercise load-only opening. Classification selects lifecycle hooks; it does not
load a database record. Existing explicitly saved lifecycle opt-outs remain respected.
**Advanced event settings** contains the lifecycle compatibility switch and focus/blur/click
subscriptions, all enabled by default. Explicitly saved empty subscriptions remain an opt-out. Changing configuration starts a new editor session with accepted values.
An app launched through `serve --app` retains its own event options. React and Native have no such
settings UI; lifecycle and supported interactions default on, with explicit host record classification.

The enabled preview evaluates effective values, runs `load-record`, then the selected `new-record`
or `edit-record`. User field changes and enabled status changes run contextual events after queued
updates settle; defaults, calculations and `SETVALUE()` do not create additional change events.
Built-in text and numeric controls emit focus/blur by default; choice controls use change. Automatic
click is reserved for supported activation fields. There is currently no HyperlinkField and no
built-in control automatically emits click. Explicit host controller dispatch remains available.

Submit runs built-in and synchronous `INVALID(message)` validation, then `save-record` once, and
validates again only if pre-save values changed. Connectors receive that final prepared record.
Custom findings are scope-level summary messages, separate from intrinsic `state.errors` and
calculation diagnostics. Calculation errors alone add no save blocker. **Advanced preview actions → Prepare draft** returns
an invalid-capable raw snapshot and validation summary as an expandable console object; it does not submit to a
connector or persist a draft. No `saved-*` schema event is added.

Inline rows have **Edit**, **Save row** and **Cancel row** controls. A disabled nested control
explains which parent editor must be opened first. Opening uses
repeatable lifecycle hooks; row Save validates and runs its pre-save hook before accepting local
values. Ancestor/main reads are allowed, while `SETVALUE()` writes only inside that row. Cancel
restores accepted data, including staged nested edits. Collapsing a row is presentation only.
Accepted row membership changes notify the owner; failures in that later notification are reported
without undoing acceptance. Closed rows use shared submission preparation without replaying their editing lifecycle.

Set `form.repeatable_recalculation` to `"confirm"` in the schema to review changes to saved child
calculations at root submission; omission or `"automatic"` refreshes them automatically. This is a
schema setting, with no separate preview-settings switch. An open child editor still recalculates
against current ancestor values. Accept or cancel that editor before submitting the root record.
Keeping previous child values additionally requires explicit host permission and companion storage.

BuildingPlan canvas drawing automatically opens the owning floor's Edit draft. Rooms, perimeter
walls and other geometry appear immediately as child rows in that draft. **Save row** validates and
accepts the floor; **Cancel row** restores its geometry and children together. Required survey fields
still need answers before Save. Form Add buttons open child editors with default geometry. Canvas
gestures update those active drafts while preserving typed details: **Save row** accepts both form
and geometry changes, and **Cancel row** restores the row's previous state. Open child editors must
be accepted or cancelled before saving their parent; they do not block drawing, moving or resizing.
Root submission waits for the floor draft. Read-only records and read-only BuildingPlan sections
disable drawing. Canvas editing does not grant `SETVALUE()` permission to write across records.

**Advanced preview actions** also contains **Cancel record** and **Close record** for lifecycle
inspection. These controls do not persist a draft. Submit remains the primary action. Submission
console output shows the expandable final record, each connector result and failures. With no
connector configured, the preview explicitly reports that no database record was saved.

The generation-bound developer controller is `window.form0PreviewEvents` while an editor is active:

```js
const prepared = await window.form0PreviewEvents.prepareSave({ intent: 'submit' });
const checked = await window.form0PreviewEvents.dispatch({ type: 'validate-record' });
```

These promises finish accepted operations/presentation and return findings/issues. Preparation
never submits or closes. Row requests supply the complete `instancePath` and observed `scopeId`
from the preview response/row's `data-preview-scope-id`; positional paths require that scope ID.
The controller accepts JSON metadata, rejects executable/native-file payloads, and becomes obsolete
on reload or closure. Existing IDs are used for attribution. Cancel/Close dispatch notifications
before retirement; abrupt tab disposal does not manufacture schema close hooks. Reopen starts a
new session. These settings apply to the built-in preview; `serve --app` retains app-owned behavior.

## ✅ Requirements

- Node.js 22.19.0+

## Development and release checks

Run `npm run ci:check` before opening a PR. It runs formatting, tests, smoke, production-dependency
audit and package checks. The temporary security policy permits the unreleased working tree to
remain version 0.7.0 during validation; it also accepts the intended 0.8.0 release candidate.

Keep the established `development` → `main` workflow. The maintainer bumps the version on `main`,
then runs `npm run release:check` before tagging and publishing. That command remains restricted to
0.8.0 under the temporary exception; a 0.7.0 working tree cannot pass publication checks. Both paths
enforce the same advisory/dependency restrictions and expire on 3 November 2026 at 00:00 UTC.
See [the security policy](./SECURITY.md). These checks do not bump, tag or publish a package.

## 📚 Documentation

- [CLI overview](https://docs.form0.dev/cli/overview)
- [Initialize a project](https://docs.form0.dev/cli/initialize-project)
- [Interactive shell](https://docs.form0.dev/cli/interactive-shell)
- [Command reference](https://docs.form0.dev/cli/command-reference)
- [Quickstart](https://docs.form0.dev/getting-started/quickstart)
- [Full documentation](https://docs.form0.dev)

## 🔒 Security

The preview server is a local development tool: it loads configured connector modules and executes
schema behavior. Use trusted projects and connectors. It binds to `localhost` by default; if you use
`--host` to expose it to another interface, only do so on a trusted network.

Do not report suspected vulnerabilities through public issues. See
[SECURITY.md](./SECURITY.md) for private reporting instructions.

## 🔗 Related repositories

- [form0-core](https://github.com/paqu-io/form0-core) - Core form engine
- [form0-react](https://github.com/paqu-io/form0-react) - React components
- [form0-react-native](https://github.com/paqu-io/form0-react-native) - React Native components

## 🤝 Support and contributing

See [SUPPORT.md](https://github.com/paqu-io/form0-cli/blob/main/SUPPORT.md) for help and
[CONTRIBUTING.md](https://github.com/paqu-io/form0-cli/blob/main/CONTRIBUTING.md) to contribute.

If you find form0 ecosystem useful, a ⭐ on GitHub or a mention
in your project would be greatly appreciated.
It helps others discover the project!

## 📄 License

[MIT](./LICENSE)

## Programmatic value updates

Official setters and default SETVALUE operation application share core normalization. SingleChoice
and Boolean accept a string choice ID or `{ choice, other }`; MultiChoice accepts string IDs in an
array or `{ choices, other }`. Full live objects preserve labels and metadata. Schema choices and
submitted record formats remain unchanged. Updates do not implicitly dispatch form events.

Malformed calls reject before applying a value batch. Input aliases and numeric/boolean choice-ID
coercion are intentionally no longer supported. Calculated/display/container targets, cross-scope
writes and setter/event writes in record readonly mode are rejected. Host restoration and
authoritative overrides remain separate loading paths. See the
[value-update contract](https://docs.form0.dev/core/engine/value-updates).

## Starter schema review

Standard projects include **Building Inspection & Maintenance Plan**, a self-contained field and feature showcase. See the [manual walkthrough](docs/starter-schema-review.md) to review its calculations, events, repeatables, building layout, and media.

Original schemas and their assets remain under `archive/starter-schemas/2026-10-31/` for reference and are excluded from npm packages and CLI-generated projects.
