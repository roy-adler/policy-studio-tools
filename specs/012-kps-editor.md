# Feature: KPS Editor

## Goal

Edit KPS datatable JSON across all stages in one view. Policy bundles keep per-stage JSON arrays under a sibling `KPS/` folder (e.g. DEVL, TEST) with the same object field names (columns) but different rows/values. Opening each file separately is error-prone; this feature presents them as a table with shared columns and per-stage tabs.

## User Story

As a Policy Studio developer, I want to see and edit all stage copies of a KPS datatable together (shared columns + per-stage rows), so that I can keep tables aligned, create missing stage files, and change values without switching between JSON files.

## Inputs

- **Project scope:** Prefer the active/selected Policy Studio project from the project registry (`000-multi-project-monorepo.md`). KPS discovery for switching uses all discovered projects so sibling KPS folders remain searchable.
- **Default KPS root:** Sibling folder named `KPS` next to the policy project directory:
  ```
  Parent/
    POLICYNAME_yaml/     ← detected Policy Studio project
    ENV/                 ← ENV values editor (separate feature)
    KPS/
      DEVL/*.json
      TEST/*.json
      …
  ```
- **Optional override:** Folder picker when sibling `KPS/` is missing or the user chooses “Open KPS folder…”.
- **Monorepo KPS switcher:** When multiple projects in scope have a sibling `KPS/`, the user picks which KPS set to edit via a searchable Quick Pick. The webview toolbar exposes **Switch KPS…** and **Open KPS folder…**.
- **Stage folders:** Every immediate child directory of `KPS/` that contains at least one `*.json`.
- **Table files:** Union of `*.json` basenames across stages. Each file is a single JSON array of objects (datatable).
- **JSON shape:** Array of objects. Leaf values are scalars (string/number/boolean/null) or, for a `java.util.List` column, a flat JSON array of those scalars. Nested objects and arrays that are not a flat list on a list column are non-editable (warned).
- **Type schema:** Sibling Policy Studio project `Environment Configuration/Key Property Stores/**/*.yaml` Store Group (`type: KPSReadWriteStore`) + Type Group (`KPSType` / `KPSTypeProperty`). Match `fields.aliases` to the JSON basename without `.json`; follow `fields.type` to the Type Group file.
- VS Code command: `policyStudioTools.openKpsEditor`.
- Tools sidebar registration via `ToolsHubService.registerTool` (`009-tools-sidebar.md`).

## Outputs

- Webview panel **KPS Editor** (layout B):
  - **Table tabs:** One tab per discovered JSON basename.
  - **Stage tabs:** One tab per discovered stage for the selected table.
  - **Grid:** Columns = field names; rows = entries of the active stage; inline editable scalar cells and flat list cells.
  - **Warnings:** Stage file missing; invalid JSON; nested non-scalar fields; list element type mismatch.
  - **Actions:** Save, Reload, Add row, Remove row, Reorder rows (drag the ⋮⋮ handle), Create missing (per stage), Switch KPS…, Open KPS folder…, **Open JSON**, **Open Store Group**, **Open Type Group** (current table; JSON is the active stage file).
- On Save: write updated JSON only to stage files that changed.
- **Keyboard save:** Ctrl+S (Cmd+S on macOS) runs Save while this panel is the active editor. The value being typed in the focused input is committed first, so it is included. The keybinding applies only while the panel is active (`activeWebviewPanelId`), so Ctrl+S in text editors keeps its normal behaviour.

## Behaviour

### Discovery

1. Collect Policy Studio projects. For **opening** the editor, prefer the active/selected project’s sibling `KPS/` when it exists. For **Switch KPS…**, list candidates from **all discovered projects** in the registry.
2. For each candidate project, resolve sibling `../KPS`. Keep candidates that exist and contain at least one stage with `*.json`.
3. **KPS selection on open:**
   - Prefer the sibling KPS of the **active project** (or the sole selected project) when that KPS has stages.
   - Else if exactly **1** candidate among projects in scope: open it directly.
   - Else if **2+** candidates: show a searchable Quick Pick; include a **Browse KPS folder…** item.
   - **0 candidates:** offer Browse / folder picker (or clear error if cancelled).
4. For the chosen KPS root, list immediate subdirectories that contain at least one `*.json`; each subdirectory name is the stage id.
5. Table ids = sorted union of `*.json` basenames across those stages.
6. **Switch KPS…** always shows the searchable Quick Pick (even when only one candidate exists), with dirty-discard confirm if needed, then reloads the panel. **Open KPS folder…** remains a direct folder picker.
7. **Follow active project:** While the KPS editor panel is open, changing the selected/active policy project switches the editor to that project’s sibling `KPS/` when it has stages (with dirty-discard confirm if needed). If the newly selected project has no editable KPS, keep the current session and show a short warning.

### Model

1. Parse each stage’s file for the selected table basename as a JSON array of objects.
2. **Column list (schema first):** When a Type Group is found, columns are the Type Group `KPSTypeProperty` names **in YAML order**. Extra JSON keys not in the Type Group are appended as additional columns so they can be inspected and corrected. When no Type Group exists, columns remain the ordered union of JSON keys (previous behaviour).
3. Table tabs include Store Group aliases even when no JSON file exists yet (all stages **missing**).
4. For each stage:
   - **present** — file exists and parsed; rows are the array entries
   - **missing** — basename not present in that stage → warning + **Create missing** (then the grid uses Type Group columns)
   - **error** — invalid JSON or not an array → stage error; other stages remain usable
5. Schema mismatch (still editable):
   - Type Group property missing from a JSON row → warning; cell filled with the typed default so it can be corrected
   - JSON key not in the Type Group → warning on that extra column
   - Value not coercible to the Type Group type → warning; keep the loaded value so it can be edited
6. Cells that are nested objects, or arrays on a column that is not a list, are marked non-editable with a warning. Scalar cells (including empty string / null) are editable. A `java.util.List` column whose value is a flat array of scalars is editable and holds that array. A list column whose value contains an object or nested array stays non-editable. A list column whose value is a scalar stays editable and warns that it is not a list; load and Save do not turn that scalar into an array until the user commits text that parses as a flat scalar array.
7. Rows may differ per stage. When two or more present stages contain the same rows as a multiset, they form a stage group (see Stage groups).

### Editor UI (layout B)

- Dual tabs: table basename tabs + stage tabs; full-width editable grid for the active stage.
- Switching table keeps in-session dirty state for other tables until Save or Reload of the session (or discard on Switch KPS / follow-project).
- Scalar cells: single-line text input showing the value’s string form. On cell commit:
  - If the column has a scalar Type Group type, coerce to that JSON type (`java.lang.String`/`String` → string; `Boolean`/`java.lang.Boolean` → boolean; `Integer`/`Long`/`Short`/`Byte` and `java.lang.*` of those → integer number; `Double`/`Float`/`Number` and `java.lang.Double`/`Float` → number). Other Java types that are not a list → string plus a session warning. List columns follow the list rule below and are not coerced to string.
  - Else preserve the prior JSON type when compatible: previous `number` + parseable numeric text → number; previous `boolean` + `true`/`false` → boolean; previous `null` + empty text → null; otherwise store a string (including `""`).
  - Invalid schema/previous-type input **keeps the previous cell value**, does not mark dirty, and shows a warning in the banner.
- **List cells:** A Type Group property with `fields.type` of `java.util.List` or `List` is a list column. `fields.value` is the element type, mapped with the same Java scalar rules as other columns. The input shows `JSON.stringify` of the array. On commit, the text is parsed as JSON and stored as that value with no coercion: `[3,5]` stays numbers, `["3","5"]` stays strings. A known element type that does not match (including `null`, and a non-integer in an integer list; an integer in a `Double`/`Float`/`Number` list does match) keeps the parsed array, warns on the cell, and marks the stage dirty. Invalid JSON, a non-array, or an array containing an object or nested array keeps the previous value, does not mark dirty, and shows the banner warning. Missing or unknown `fields.value` still edits as a list, warns once at schema load, and does not check elements. A new row and a missing list property default to `[]`. The array is stored on the cell, not in the preserved non-scalar bag, so Save writes a JSON array.
- **Stage groups:** For the selected table, present stages with the same row multiset form a group badge labeled with their ids in discovery order joined by `/` (example: `DEVL/TEST`). Row order and JSON key order do not matter. Duplicate rows count. List element order matters. Nested values matter. Cell warnings do not. Missing and error stages are never members. The stage bar shows every group badge first (ordered by each group's first member), then every stage badge. On open and on every table switch, the largest group is selected; a tie goes to the group whose first member appears earliest. With no group, the first present stage is selected, otherwise the first stage. Switching tables does not keep the previous selection. While a group is selected, its badge and its member badges are highlighted, and the grid shows the first member's row order. Edits in that view write that one row list to every member. A stage badge selects only that stage; a later edit that makes it differ removes it from the group, and a later edit that makes stages match creates or grows a group, without moving the current selection. If the selected group's exact member set disappears, selection falls back to the first of those members. **Create missing** leaves selection on that stage. An empty file joins a group of other empty stages on the next compute. A rejected cell edit changes no member of a group. **Open JSON** is disabled in a group view, because that view is not one file. It stays available for a single selected stage.
- **Add row:** In a single-stage view, appends a row to that stage only. In a group view, appends the same new row to every member. Columns with a schema default to `""` (string), `false` (boolean), `0` (integer/number), or `[]` (list); columns without a schema default to `""`.
- **Grid position:** A cell commit updates the save label, stage badges, and the committed cell in place. The grid is not reloaded, so its scroll position stays and the field that was clicked remains focused. Unsaved edits are shown on the Save button (`Save (n)`), not as a bar above the grid. A rejected edit pops a warning over that cell. Other cell warnings (missing value, wrong stored type, unexpected column, non-editable value) use the same popover when the pointer or focus is on that cell. Schema and parse warnings that are not about one cell float at the bottom of the panel. None of these change the grid’s position. Add row, Remove row, Reorder row, Create missing, and Save re-render and keep the grid’s vertical and horizontal scroll position. Add row, when the grid was already scrolled to the end, stays at the end so the new row remains in view. Switching table, stage, stage group, or KPS root, and Reload, start the grid at the top. Clicking a cell does not move the grid.
- On load and Save, coerce compatible existing scalar cells to the schema type so booleans/integers are written as JSON booleans/numbers, not strings. List elements are not coerced. A loaded flat list whose elements do not match a known element type keeps the array, sets the cell warning, and adds a session warning.
- **Remove row:** In a single-stage view, removes that row from that stage only (confirm for v1). In a group view, one confirm removes that row index from the shared row list and writes the result to every member.
- **Reorder rows (drag & drop):** Each row renders a `⋮⋮` drag handle in a narrow first column (UI chrome, never written to JSON); the grip is the only draggable element and the full row is the drop target. The drag image is the whole row and the source row dims while dragged. A focus-coloured line above or below the hovered row shows the insertion point, chosen by the pointer position relative to the row's vertical midpoint; hovering the row being dragged shows no indicator. Dropping in the top half of a row inserts before it, in the bottom half after it; when the source row is above the insertion point the index is adjusted for the removal. A drop that resolves to the row's current position — including a drop onto the row itself — is a no-op: no message, no dirty, no re-render. In a single-stage view the move reorders that stage's rows only and marks it dirty, with no confirmation dialog (unlike Remove row). In a group view the move applies to the group's row list and the reordered list is written to every member, each marked dirty (the same clone-and-rewrite semantics as the other group edits); a stale group target is rejected. Because group equality ignores row order, a reorder never changes group membership, badges, or selection.
- **Row order sync across stages:** After an applied reorder, the new order is carried to every other **present** stage of the same table (missing and error stages are skipped). Rows are matched by the table's **key column**: the primary key that the table's Store Group defines in `fields.key` (the "Primary Key" chosen in Policy Studio; `readKey` is the optional secondary key and is not used). The key is never guessed from the column order. When no Store Group is found, it defines no key, or the key is not a column, the table shows a banner saying rows cannot be matched across stages, the row expanders are disabled with that reason, and a reorder warns that it was not applied to other stages. Matching ignores the other cells, so stages with different values per row still sync. Duplicate key values match by occurrence (first to first). Rows with an empty or absent key, and rows whose key does not exist in the edited stage, keep their exact index; the rows that do match are redistributed over the positions matching rows already held, in the edited stage's relative order. A stage whose matching rows are already in that order is left unchanged and not marked dirty; every other synced stage is marked dirty and is written on Save. In a group view the group's members are the edited stages and the sync runs from the first member. A status bar message names the stages that were also reordered. Sync never changes stage-group membership or selection.
- **Row numbers:** Every grid row shows its 1-based position in the shown stage's file in a `#` column next to the drag handle. The number is display only and never written to JSON. It is the stored position, not the visible position, so a row keeps its number while search hides other rows, and numbers change only when rows are added, removed, or reordered. Search does not match row numbers.
- **All stages for a row:** Each row has an expander arrow (▸/▾) in the `#` column. Opening it shows a panel directly under the row listing that row in every stage, in discovery order. Rows are matched by the table's key column, the same way as row-order sync (duplicates by occurrence). Each stage line shows the stage id, that stage's own row number, and its cells as editable inputs (non-editable cells as locked previews). Stages that do not have the row say why: no row with this key, table file missing, or invalid JSON. The stage shown in the grid is marked `(shown)`, and a value that differs from the shown stage gets a coloured left edge. A row with an empty key has a disabled arrow. Several panels can be open at once. Which panels are open is kept per table across re-renders (add/remove/reorder, Save, Reload of the same KPS) and follows a row whose key is edited; loading another KPS set closes them. Search hides a panel together with its row.
- **Editing in the all-stages panel:** Committing a value writes that one stage only, even while a group is shown, with the same coercion and warnings as a grid edit, and marks that stage dirty. The grid, open panels, save label, and stage badges update in place without reloading. If the edit changes the selected group (for example a member now differs) or changes the row's key, the panel re-renders, keeping scroll position.
- **New row key in every stage:** When a grid row that had no key value gets one (typically a row just added, once its key cell is filled), a row with only that key is added to every other **present** stage of the table that has no row with that key value. The key column is the same as for row-order sync. The other cells get the Add row defaults. Missing and invalid stages, and stages the edit already wrote (group members), are skipped. The new row goes after the nearest preceding row (in the edited stage) whose key that stage has, else before the nearest following one, else at the end. Those stages are marked dirty and a status bar message names them. Changing a key that already had a value is a rename of that stage's row only and is not propagated.
- **Create missing:** Creates `[]` for that stage’s file path for the selected table basename, then allows editing.
- **Open JSON / Store Group / Type Group:** Open the current table’s active-stage JSON, Store Group YAML, and Type Group YAML in the editor. If a path is unknown or the file is missing, show a warning instead of failing silently.
- Edits mark the corresponding stage file dirty; **Save** persists only dirty stage files (pretty-printed JSON with 4-space indent). Do **not** add a trailing newline or blank line after the closing `]`. Preserve each row’s original JSON key order; newly added keys (missing Type Group properties filled in on save, extra keys) are appended after existing keys.
- **Reload** re-reads from disk; if dirty, confirm discard.

### Integration

- Pure logic under `src/features/kpsEditor/` (testable without VS Code API).
- Service opens/manages the webview and file I/O.
- Register tool in the Tools hub under the **Analyze** group.

## Edge Cases

- **Missing sibling KPS:** Folder picker or error; do not crash.
- **Stage folder without JSON:** Skip that folder (not a stage).
- **Invalid JSON in one stage:** Report error for that stage; keep other stages editable.
- **Empty KPS (no stages):** Show empty state explaining expected layout.
- **Multi-project monorepo:** Searchable picker of all projects that have a sibling `KPS/`.
- **User-picked KPS unrelated to project:** Allowed; discovery runs on the picked folder.
- **Concurrent external edits:** No live watch in v1; Reload picks up disk changes.
- **Table missing in some stages:** Create missing available; do not hide those stage tabs.
- **No Type Group for a table:** Fall back to JSON key union and previous-JSON-type coercion; warn once if Store/Type Group YAML is missing or unreadable.
- **JSON missing or not matching Type Group:** Warn (missing file, missing properties, extra keys, type mismatch). Keep the grid editable so the user can correct and Save.
- **Invalid typed edit:** Keep previous value; overlay warning; do not write a wrong JSON type.
- **List type mismatch:** Keep the parsed array (numbers stay numbers, strings stay strings); cell warning; stage dirty.
- **List column with nested values:** Non-editable; do not flatten or stringify them.

## Acceptance Criteria

- [ ] Command `policyStudioTools.openKpsEditor` opens the editor for a chosen sibling `KPS/` (direct open when only one; searchable picker when several).
- [ ] Toolbar can Switch KPS… (searchable) and Open KPS folder….
- [ ] Stages and table basenames are auto-discovered from `KPS/<stage>/*.json`.
- [ ] Layout B UI: table tabs + stage tabs + editable grid with shared columns.
- [ ] Missing stage files show a warning and support Create missing (`[]`).
- [ ] User can edit scalar cells, add/remove rows on the active stage; Save writes changed JSON files.
- [ ] Committing a cell, adding or removing a row, or clicking into a cell keeps the grid where it was instead of jumping to the top. Add row from the bottom of the grid stays at the bottom.
- [ ] A row can be reordered by dragging its `⋮⋮` handle, with an insertion indicator above or below the hovered row; dropping a row where it already is does nothing. In a single-stage view only that stage's rows move; in a group view the new order is written to every member. The same order is then applied, by key column, to the matching rows of every other present stage of that table; rows that exist only in that stage keep their position. Reordering keeps the grid's scroll position and never changes stage-group membership or selection.
- [ ] Type Group properties define grid columns and JSON types; mismatched or missing JSON shows a warning and remains editable so it can be corrected; extra JSON keys are shown as unexpected columns. Unknown tables without a Type Group keep JSON-key union and previous-type fallback.
- [ ] Nested objects, and arrays that are not a flat list on a `java.util.List` column, are warned and not silently overwritten as scalars.
- [ ] A `java.util.List` cell edited as `[3,5]` or `["3","5"]` is saved as a JSON array of those values, not as a string. An element that does not match `fields.value` is kept and warned. Invalid list text keeps the previous value.
- [ ] Invalid JSON in one stage does not block loading other stages.
- [ ] Unit tests cover discovery, column union, mutations (including row reorder, single-stage and group), and write-back using fixtures under `test/fixtures/kps-editor/`.
- [ ] Toolbar/source actions can open the current table’s JSON (active stage), Store Group YAML, and Type Group YAML.
- [ ] A table whose present stages share the same rows shows a group badge (for example `DEVL/TEST`) that edits those stages together, highlights the member badges, and still allows selecting one stage on its own. Stages that differ, and missing or invalid stages, stay individual.
- [ ] Every grid row shows its stored 1-based position (display only, unchanged by search).
- [ ] A row's arrow opens a panel under it with that key's values from every stage, editable per stage; stages without the key, without the table file, or with invalid JSON say so.
- [ ] Giving a new row its key adds a row with that key (other cells default) to every other present stage that lacks it, at the matching position, marked unsaved.
- [ ] A search box above the grid filters the active table's rows by any cell value (same behaviour as the ENV editor search), shows `N of M rows`, and stays in place when switching tables or stages until another KPS set is loaded. Filtering only hides rows; edits, drag-and-drop, and saved row order are unaffected.

## Non-goals

- Diff highlighting between stages in the grid itself (the all-stages panel marks differing values)
- Keeping stages linked after their rows diverge (beyond row-order sync by key)
- Add/remove columns
- Nested object editing, and editing arrays that contain objects or nested arrays
- Coercing list elements to the Type Group element type
- A per-item add/remove control for list cells
- Dragging a row to a different stage (cross-stage move)
- Keyboard- or menu-driven row reordering
- Dragging several rows at once
- Editing ENV or Certificate Store from this panel
- Live bidirectional sync with open text editors

## Notes

- Design discussion: `docs/superpowers/specs/2026-08-11-kps-editor-design.md`
- List columns: `docs/superpowers/specs/2026-09-22-kps-list-editor-design.md`
- Stage groups: `docs/superpowers/specs/2026-09-22-kps-stage-groups-design.md`
- Row reorder: `docs/superpowers/specs/2026-10-10-kps-row-reorder-design.md`
- Row order sync across stages: `src/features/kpsEditor/kpsRowOrderSync.ts`
- Pattern reference: `specs/011-env-values-editor.md`
