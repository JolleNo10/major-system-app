# Recording attempt metadata in tests

- A migration regression test passed in Vitest but failed the production typecheck because its fixture did not match the persistence API's declared input type. Keep fixtures aligned with the API contract and include typechecking when verifying new TypeScript tests.

# Async UI test synchronization

- A single event-loop tick is not evidence that an asynchronous `FileReader` operation and its React state update have rendered. Synchronize test helpers with the expected observable DOM state, keep the asynchronous yielding inside `act(...)`, and use a timeout only as a failure guard.

# State and milestone semantics

- Keep cumulative evidence and current proficiency as separate derived facts. Test failure transitions, including evidence that should not count toward the milestone.
- Derive milestone meaning from the state it describes, not an item's position in an authored order. When a test names a positional proxy, express the underlying condition and verify that a regression test fails against the unfixed behavior.
- When adding an ordered state, test the transition into it as well as transitions out. A state that no ordinary user sequence can produce may be a data-gap marker or dead state.

# CSS layout and rendering diagnostics

- The display: contents rule removes an element's box but not its place in the DOM tree, so selectors can still match through it. Recheck selector specificity when changing layout wrappers.
- A code path can remain active through styles even after its intended caller is removed. Remove the dead branch instead of preserving its styles around it.
- DOM structure tests in jsdom do not establish rendered dimensions. For layout defects, assert structural contracts and recognize that pixel sizing needs a rendering environment when visual evidence is requested.
- Sizing descendants through a fixed chain of flex wrappers encodes exact DOM depth. Avoid depending on wrapper depth, and account for positioned ancestors that become containing blocks.
- Count generated elements and duplicated geometry before tuning rendering effects. JavaScript timers around DOM writes do not measure later style, layout, or raster work; name animation-frame timings as frame opportunities, not completed paint.

# Combining authored SVG paths

- When converting a relative moveto command to an absolute moveto, only its first coordinate pair becomes absolute; later implicit pairs remain relative linetos. Promote only the first pair and verify the resulting coordinates numerically against the source paths.

# Answer mode test fixtures

- Use the canonical `AnswerMode` values from `src/core/types.ts` (`multiple-choice` or `typing`) in component tests. A Today test initially used the informal value `typed`, which passed at runtime because that prop is currently unused there but failed repository typechecking.

# Verifying claims about the codebase

A review of this repository asserted four things that were false. All four came
from the same error: treating the limit of a query as the limit of reality. Tools
return exactly what is asked for, so a complete-looking result proves nothing
about what was outside the request.

- Never infer a file's length from a ranged read. A read of the first 101 lines of `src/architecture/dependencyRules.ts` was mistaken for the whole file, producing a false report that an exported function was missing; the file is 135 lines and exports it. Get the line count first, or read the file whole.
- Treat the workspace structure listing as truncated. Counting `docs/archive/adr/` entries from that elided tree gave 46 ADRs; there are 31. Count with `Get-ChildItem docs/archive/adr -File -Filter '0*.md'`.
- A `catch` block's location is not evidence that an error is swallowed. Read the handler body and confirm whether its state reaches the DOM. `InlineOrderEditor` keeps the draft and renders `role="alert"`, and were wrongly reported as failing silently.
- `grep_search` can miss matches that exist on disk. When a negative result is load-bearing, confirm with `Select-String` against the files themselves.
- Negative and counting claims need exhaustive evidence, not a sample. State the command that establishes such a claim; if there is none, the claim is not established.
- Findings from a subagent are leads, not evidence. Re-verify first-hand before any of it is reported.
- Evidence has a short shelf life here. Other agents and RepoWise edit the worktree mid-session, so re-check load-bearing claims against the current worktree before reporting, and check `git status` and file mtimes before trusting a test failure.
- `Test-Path 'src/features/*/index.ts'` returns `True` through glob expansion and cannot show that a literal path exists. Use it only on concrete paths.
- Prefer encoding a checkable claim as a test over asserting it in prose. `src/architecture/docCitations.test.ts` re-verifies every source path cited by current-state documentation on every run.
- Do not recursively list `.repowise/` during configuration discovery; it contains large generated databases and vector-index trees. Read known small configuration files such as `.repowise/config.yaml`, or list only the directory's immediate children.

# Shared feedback contracts

- A reverse Quiz reveal test initially expected a session-specific sentence,
  but the shared typed-answer overlay renders the canonical answer with its
  generic `Answer revealed` status. The test was corrected to assert the
  stable semantic output instead; reuse shared feedback components by testing
  their established contract rather than inventing workflow-specific copy.

# Windows npm command entry points

- PowerShell blocked the first focused verification command because `npx` resolved to the disabled `npx.ps1` shim. Use the host `npx.cmd` entry point for npm-backed commands when the repository is run under this execution policy.

# PowerShell command separators

- An amend command was rejected before execution because PowerShell does not
  support `&&` as a statement separator in this session. Run sequential Git
  operations as separate tool calls, or use PowerShell-compatible control flow.

# Celebration wiring tests

- A first pass used the unavailable `toHaveAttribute` matcher and one repeated
  patch context placed the combined-ready assertion in a Set-ready test. Use
  the repository's native DOM assertions and anchor repeated edits on the
  enclosing test name or a unique nearby assertion.

# Windows text transport

- A multiline PowerShell-to-Python edit converted some non-ASCII arrows and
  separators to literal question marks or mojibake in displayed output. The
  root cause was relying on the shell transport for Unicode literals. Use
  `chr(...)` for non-ASCII characters in direct-edit scripts, then inspect
  codepoints in the resulting file before verification.

# App-wide logical data migrations

A logical data migration was attached to feature composition, so ordinary
feature entry could repeatedly reconsider compatibility work. Treat persisted
model changes as versioned application upgrades: use the app-level registry
and gate, convert the complete model owned by each step, make retries safe,
and advance the global version only after success.

# Development performance diagnostics

- **What happened:** A temporary diagnostic ran from an
  automatic React effect and evaluated detailed status traces for every
  target in scope.
- **Why it was a problem:** Evaluator traces cost substantially more than
  ordinary status derivation and ran whenever Today dependencies changed.
  That made development performance less representative and could mask the
  actual runtime bottleneck.
- **Prevention:** Keep heavy traces explicit/on-demand. Automatic DEV
  instrumentation should time existing work with lightweight timers and small
  summaries rather than derive whole-dataset state just for logging.

# A test helper outside the TypeScript target

- **What happened:** The transfer UI test passed in Vitest but failed typechecking
  when it used Promise.withResolvers.
- **Root cause:** Host Node supports the helper, while the TypeScript project
  declares an ES2020 library baseline.
- **Prevention:** Use the existing Promise constructor pattern for deferred
  test results and verify new tests with the project typecheck.

# Pi story compatibility at storage boundaries

- **What happened:** The first consolidation hid readable legacy data after a
  canonical read failure and accepted backup IDs that could collide as numbers.
- **Root cause:** Shared error handling erased independent read fallbacks.
  Integer validation allowed values outside JavaScript's safe integer range.
- **Prevention:** Test one-store read failures alongside strict backup failure.
  Validate numeric identities before merging records or writing imports.

# Migration test assertion compatibility

- **What happened:** A migration test failed because it used an assertion
  matcher unavailable in the installed Vitest version.
- **Root cause:** The test assumed the matcher was available in Vitest 2.
- **Prevention:** Assert the recorded mock arguments when verifying both
  argument values and an exact call count.

# Themed Deck Memo recall-mode handler removed in P7

- **What happened:** Both Themed Deck Memo screens still rendered the mode
  toggle, but opening the drill threw because its handler was undefined.
- **Root cause:** The history extraction removed the adjacent recall-mode
  handler. Component-only history and result tests never mounted the drill.
- **Prevention:** Exercise the controller entry and its preference controls
  when extracting shared UI, and run the TypeScript check at integration.
