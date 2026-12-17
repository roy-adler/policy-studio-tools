# Feature: Policy Flow View

## Goal

Render a single policy (circuit) as a visual flow graph inside VS Code, matching the mental model developers have from the Policy Studio canvas: each filter is a node, green arrows show the success path, red arrows show the failure path. Developers can understand and review policy logic without opening Policy Studio.

## User Story

As a Policy Studio developer, I want to see a policy's filters and their success/failure connections as a graph, so that I can follow the execution flow, spot dead ends and unreachable filters, and review logic changes without leaving my editor.

## Relationship to Other Specs

- `008-visual-circuit-graph.md` shows the **inter-circuit** graph (which circuits reference which). This spec shows the **intra-circuit** flow (filters inside one circuit). The two views link to each other but are separate features.
- Circuit resolution and navigation reuse the shared service from `003-jump-to-circuit.md`.
- Project discovery follows `000-multi-project-monorepo.md` via `getProjectForFile()` / `getProjectsInScope()`.

## Inputs

- A **target circuit**, identified by circuit name plus owning `projectId`, obtained from:
  - Command `policyStudioTools.showPolicyFlow` (with the cursor inside a circuit definition in the active editor: that circuit; otherwise the panel opens with the **policy tree** and no policy selected)
  - The **policy tree** pane on the left of every Policy Flow panel (see Outputs)
  - Circuit search results (`002-circuit-search.md`) — "Show flow" action
  - Node action in the visual circuit graph (`008-visual-circuit-graph.md`)
- **Per-circuit filter model** extracted from policy configuration (YAML — the primary Policy Studio format — or legacy XML; see `AGENTS.md`):
  - Filters: identifier, display name, filter type
  - **Start filter** of the circuit
  - **Success path** links (filter → next filter on success)
  - **Failure path** links (filter → next filter on failure)
  - Circuit references inside filters (e.g. Policy Shortcut–style filters) with target circuit name
- User interactions: zoom, pan, fit-to-screen, node selection, node click, layout re-run.

## Outputs

- A **Policy Flow panel** (webview) showing a directed graph:
  - **Nodes:** one per filter — display name, filter type (icon or badge when the type is known; generic node otherwise)
  - **Green edges:** success path connections
  - **Red edges:** failure path connections
  - **Start filter** visually marked (e.g. badge or distinct border)
  - **Terminal filters** (no outgoing success edge) visibly identifiable as flow end points
- **Diagnostics annotations in the graph:**
  - **Unreachable filters** — defined in the circuit but not reachable from the start filter — styled as detached/greyed with a warning badge
  - **Dangling links** — success/failure link pointing to a filter id that does not exist — dashed edge to a synthetic "missing" node
  - **No start filter** — banner in the panel explaining the circuit has no resolvable start point; all filters rendered without reachability analysis
- **Node interactions:**
  - Click filter node → open the policy file and reveal that filter's definition range. The file opens beside the flow panel only the first time; later clicks reuse the editor group that already shows it (never the flow panel's own group) and just select the clicked filter's range there, keeping focus on the flow.
  - Filter node that references another circuit (e.g. `CircuitDelegateFilter`, whose called policy is in `circuitPK` — `circuit` is also accepted) → secondary action "↗ Open <policy>" on the node, and double-click on the node, open the Policy Flow view for the target circuit in its own tab (or reveal the tab already showing it). Policy and filter names can contain unescaped `/`, so a reference is never split on `/`: it resolves to the project policy whose name equals it or, failing that, the longest name it ends with right after a `/` (case-insensitive), via `003-jump-to-circuit.md` service; missing target shown with the standard not-found warning. A single click still reveals the filter in the side editor. The same rule resolves flow links (`../Filter / with slash`) against the policy's own filter names, and `SwitchCircuitReference` children's `circuitPK` count as calls of their switch filter.
- **Legend** explaining green/red edges, start marker, and warning styles.
- **Policy tree pane** (left side of the panel, collapsible and resizable): the policies of the projects in scope, grouped by the folders (Policy Studio containers) they live in, e.g. `Policies › Auth › Check Token`. Built from the circuit index — only real `FilterCircuit` entities appear; folder `_parent.yaml` containers, KPS stores and libraries never do. One project in scope: its folders are the roots; several: one root per project. Folders sort before policies, alphabetically. A filter box narrows the tree to matching policy names; a reload button rebuilds the index. Clicking a policy shows its flow in the same panel (or reveals the panel already showing it); the current policy is highlighted and its folders expanded. XML projects (one store file) list their circuits under the store file name.
  - **Resizing:** a drag handle on the pane's right edge sets its width (default 260 px, at least 160 px, and always leaving at least 240 px for the flow). The handle can be focused and moved with ←/→ (Shift for bigger steps); double-click resets the default width. The chosen width is remembered per panel and becomes the starting width of new Policy Flow panels (extension global state), so it survives reloads.
- Panel title and header show circuit name and `projectDisplayName` (when multiple projects are in scope).
- View is strictly **read-only** — no modification of policy files.

## Behaviour

- Implement under `src/features/policyFlowView/` with the parsing/graph-building logic separated from the webview rendering so it is unit-testable without VS Code UI.
- On open:
  1. Resolve the target circuit definition (reuse circuit index from `002-circuit-search.md` / `003-jump-to-circuit.md`).
  2. Parse the circuit's filter list, start filter, and success/failure links into a flow graph model:
     - `FlowNode { id, name, filterType, location: { file, range }, circuitRef?: string }`
     - `FlowEdge { from, to, kind: 'success' | 'failure' }`
  3. Run reachability analysis from the start filter; mark unreachable nodes and dangling edges.
  4. Render with an automatic top-down hierarchical layout (start filter at top, flow downwards — matching Policy Studio's default orientation). Exact layout library is an implementation choice.
- Layout must stay readable for typical policies (roughly 5–50 filters) and remain interactive up to ~150 filters; beyond that, render anyway but show a hint that the view may be slow.
- **Refresh:** re-parse and re-render when the underlying policy file changes on disk (debounced); preserve zoom/pan when node set is unchanged.
- **Multiple panels:** each opened circuit gets its own panel (or the panel is reused per circuit — implementation choice, but two different circuits must never share stale state).
- **Colour accessibility:** success/failure must be distinguishable by more than colour alone (e.g. solid vs. distinct arrowhead/label or line style), so the view works for red–green colour-blind users. Green/red remain the primary encoding to match Policy Studio conventions.
- YAML (primary) and XML (legacy) project layouts produce the same flow graph model; every flow scenario must be covered by YAML fixtures (XML legacy support is via inline parser tests and marker-only XML projects).

## Edge Cases

- **Circuit not found:** Standard not-found warning (as in `003-jump-to-circuit.md`); no empty panel left open.
- **Empty circuit (no filters):** Panel with empty state message.
- **Single filter, no links:** One node, marked as start and terminal.
- **Filter with failure path but no success path (or vice versa):** Render present edges only; absence of a success edge marks a terminal node — not an error by itself.
- **Success and failure pointing to the same filter:** Two parallel edges (green and red), both visible and distinguishable.
- **Loops within the policy** (filter links forming a cycle): Render normally; layout must not hang. Links back up are routed around the right side of the nodes; a filter linking to itself gets a loop arrow. The loop is reported as a problem (see Faulty policies).
- **Duplicate circuit names:** Disambiguate via quick pick before opening (same rule as jump-to-circuit — never silently pick one).
- **Unknown filter type:** Render as generic node with the raw type string in the tooltip; never fail parsing because a type is unrecognized.
- **Malformed circuit definition (invalid YAML/XML):** Show parse error state in the panel with file path; do not crash the extension host. When the tolerant line parser can still read the circuit, render it anyway with the parse error as a problem. A `FilterCircuit` YAML file that cannot be read at all is still listed in the policy tree (under its file name) as faulty.
- **File deleted while panel open:** Show stale-state banner with option to close or retry.

## Faulty policies

Policies with problems must stay viewable, so they can be found and fixed. Problems are computed by pure logic in `src/features/policyFlowView/policyProblems.ts` (`diagnoseCircuit`, `diagnosePolicyCalls`, `diagnoseProjects`) from the shared domain model, so YAML and XML behave the same.

| Problem | Severity | Flagged filters |
|---------|----------|-----------------|
| File is not valid YAML/XML (`parse-error`) | error | — |
| No start filter (`no-start`) | error | — |
| Start filter does not exist (`start-missing`) | error | — |
| Success/failure path to a filter that does not exist (`dangling-link`) | error | the linking filter |
| Several filters with the same name (`duplicate-filter`) | error | each duplicate (rendered as its own node, id `name#2`…) |
| Loop with no way out: every filter in it has both paths and all stay in the loop (`endless-loop`) | error | the loop |
| Policies calling each other in a circle, directly or through others, or a policy calling itself (`policy-call-cycle`) | error | the filter making the call |
| Loop in the success/failure paths that has a way out (`filter-loop`) | warning | the loop |
| Filter not reachable from the start (`unreachable`) | warning | the unreachable filters |
| Call to a policy that is not in the project (`missing-policy-ref`) | warning | the calling filter |
| Policy without filters (`empty-policy`) | warning | — |

Policy calls are matched by policy name (case-insensitive), like jump-to-circuit.

- **Flow view:** a collapsible problems list under the header (`✖ N errors ⚠ M warnings`), opened when the policy or its problems change; clicking an entry highlights and centres the filters involved. Filters with a problem get a red (error) or yellow (warning) border and a ✖/⚠ mark, with the messages in the tooltip. Loop edges are drawn thicker.
- **Policy tree:** a faulty policy shows ✖ (has errors) or ⚠ (warnings only) instead of its icon, with the messages in the tooltip; folders show how many policies below them have problems; a ⚠ toggle in the tree header shows only policies with problems. Saving the open policy updates its marks.

## Acceptance Criteria

- [ ] Command `policyStudioTools.showPolicyFlow` opens the flow view for a chosen circuit in a detected project.
- [ ] Filters of a fixture policy appear as nodes; success links render green, failure links render red, and the two are distinguishable without relying on colour alone.
- [ ] The start filter is visually marked and placed at the top of the layout.
- [ ] An unreachable filter in a fixture is visually flagged.
- [ ] A success/failure link to a non-existent filter id is rendered as a dangling/missing indicator, not silently dropped.
- [ ] Clicking a filter node opens the policy file at that filter's definition.
- [x] Clicking further filter nodes reuses the one side editor instead of opening the file again in a new group.
- [ ] A filter referencing another circuit offers navigation to that circuit's flow view via the shared jump-to-circuit service.
- [ ] Editing and saving the policy file refreshes the open flow view without a window reload.
- [ ] The view never writes to policy files.
- [ ] Unit tests cover flow model extraction (nodes, success edges, failure edges, start filter), reachability analysis, and dangling-link detection — independent of the webview.
- [ ] Integration test (or documented manual test) verifies the panel opens for a fixture circuit and click-to-navigate works.
- [ ] Policies with circular calls, loops, broken success/failure paths, missing start filters or invalid YAML still open in the flow view with their problems listed, and are marked ✖/⚠ in the policy tree (fixture `faulty/`).
- [ ] A header search box highlights filter nodes whose name, type, or referenced circuit matches the query, dims the rest (and edges that touch no match), and shows `N of M filters`.

### Non-goals (v1)

- Editing the policy from the graph (moving filters, re-wiring paths).
- Rendering filter configuration details beyond name/type (full property inspection stays in the editor).
- Overlaying runtime/trace data on the flow (see future ideas; `004-trace-viewer.md`).
- Pixel-accurate reproduction of Policy Studio's stored canvas coordinates — layout is computed, not read from Policy Studio layout metadata.
- Export as image/SVG.

### Test fixture requirements

YAML is the primary format: every scenario must be covered by a YAML entity-store
fixture.

- `test/fixtures/policy-flow/yaml-es/` — canonical multi-scenario YAML entity-store project: branching (success + failure), unreachable filter, dangling link, no start filter, and circuit delegation (`circuit:` reference). `studio-export/` uses the real `circuitPK:` key.
- `test/fixtures/policy-flow/simple/` — linear policy: start → filter A → filter B (success path only).
- `test/fixtures/policy-flow/branching/` — filter with distinct success and failure targets.
- `test/fixtures/policy-flow/unreachable/` — a filter defined but not linked from the start path.
- `test/fixtures/policy-flow/dangling/` — success link pointing to a non-existent filter id.
- `test/fixtures/policy-flow/circuit-ref/` — policy containing a filter referencing another circuit.
- `test/fixtures/policy-flow/no-start/` — circuit without a resolvable start filter.
- `test/fixtures/policy-flow/axway-es/` — Axway YAML entity-store dialect (`fields.start`, `successNode`, `failureNode`).
- `test/fixtures/policy-flow/list-routing/` — primary exported dialect: list-style `children` (`- type: …`), `fields.start` with `./` refs, and `routing.success` / `routing.failure` (including `../` refs).
- `test/fixtures/policy-flow/studio-export/` — realistic export layout mirroring the example repo (`NAME/NAME_YAML/Policies/<folder>/…` with `_parent.yaml` containers): quoted `./` start refs, start on the next line, quoted keys, `logging:` blocks with `success:`/`failure:` messages, filters with their own nested `children:`, and CRLF line endings (inline). Also drives the policy tree tests.
- `test/fixtures/policy-flow/faulty/` — one policy per problem: `Loops/` (Ping ⇄ Pong circular calls, Self Call, Retry Loop with a way out, Endless Loop without one), `Broken/` (Start Missing, No Start, Dangling Paths + unreachable filter, Duplicate Names, Calls Missing, Half Broken (invalid YAML still readable), Not Valid (unreadable)), `Good/Healthy` (no problems).
- `test/fixtures/policy-flow/large/` — generated policy with 100+ filters for performance smoke test (may be gitignored and generated in CI).

### YAML flow-link dialects

Policy Studio YAML may express the same circuit in two shapes; both must produce
identical flow graph models:

1. **List + routing (primary export shape):**
   ```yaml
   type: FilterCircuit
   fields:
     name: Get Version
     start: ./something
   children:
   - type: PathParameterFilter
     fields:
       name: something
     routing:
       success: ../somethingelse
       failure: ../Handle Error
   ```
2. **Map + successNode (fixture / older shape):** named `children` keys with
   `fields.successNode` / `fields.failureNode` (or the same keys under
   `routing:`).

Parsing rules (both shapes): YAML policies are read with a real YAML parser;
`start` comes only from the circuit's `fields`, success/failure links only from
a filter's `routing` (or `successNode`/`failureNode`). A filter's `logging:`
block (`success:`/`failure:` log messages) and its nested `children:` (switch
cases, criteria) are never flow links or filters of the circuit. Only when the
file is not valid YAML does the tolerant line parser take over, with the same
rules. In Axway XML, `start`/`successNode`/`failureNode` are entity references
(`<value contentType="reference"><key …><id field="name" value="…"/>…`): the
innermost key names the filter.

## Future Ideas

- Overlay trace results on the flow: highlight the actual path a request took, from `004-trace-viewer.md` data.
- Read Policy Studio's stored canvas coordinates when available and offer "Studio layout" as an alternative to auto-layout.
- Inline expansion of referenced circuits (nested flow) inside the current view.
- Filter property preview on hover or side panel.
- Export flow as PNG/SVG/Mermaid for documentation (`007-export-documentation.md`).
- Diff view highlighting flow changes between two versions of a policy (`006-policy-diff.md`).
