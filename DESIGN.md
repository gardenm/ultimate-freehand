# Why keep Pi Durable

Ultimate uses Pi Durable to own conversations, maintain an ordered history, schedule tasks, persist live updates and restore work. A full replacement would need compatible document semantics, input and stop handling, fork lineage, child ownership, recovery, notifications and extension APIs. A Freehand session already has its own transcript and counters. Rebuilding Ultimate's orchestration around it would make it harder to attribute a change in results to Freehand.

Keep @ultimate, full-history threads, coordinators, scouts and the lander on Pi. They use tools and project state that the Freehand shell does not inherit. Start with one area where a short self-contained brief and a Git checkout suffice. For a future Freehand-backed branch, first define an explicit, versioned handoff for questions, updates, worktree ownership and acceptance checks. If a compressed task handoff is adequate, offer a separate action to create a Freehand worker from a thread. A full context fork is a different operation.

# Execution and recovery

1. Ultimate creates a child, configures its worktree and selects the local dispatcher. The dispatcher emits a single tool call from the trailing user messages. The setup does not forward the Pi system prompt or full history. Keep secrets out of task text. Use fresh starts without fork.

2. Pi records the tool intent. The extension checks the agent, model and ready worktree, then commits a pending call ID before spawning Freehand. It sends the brief on stdin to freehand -p - --json. The session event binds Freehand's ID to the Ultimate child. Freehand owns the internal context edits and shell transcript.

3. A successful result requires an accepted status, matching session, usable summary and zero exit. Usage deltas go to the Pi tool bucket. The child stores the underlying model, cumulative meter and last successful call ID. The next local dispatch returns the summary to Ultimate. Follow-ups use --resume with that exact ID. Steering waits for the current CLI invocation to finish.

4. A failed, cancelled or interrupted call may leave a pending ID. Replaying an external edit is unsafe. Inspect the worktree, git log, running processes and matching Freehand session. Reconcile useful changes before starting another child. A hard host crash can leave an orphan process. The adapter cannot guarantee exactly-once shell side effects or restore an in-flight shell command. A crash between saving the meter and Pi committing the tool result can lose a report. Review the session even if pending is already clear.

5. For a longer-lived deployment, add a supervised runner and a persistent result receipt keyed by tool call ID. Recover a completed answer from that receipt. For an unknown outcome, require reconciliation. Keep all landing decisions with Ultimate.

# Operational settings

ULTIMATE_FREEHAND_TIMEOUT_MS sets a whole-invocation wall clock limit. Zero, the default, disables the adapter timer. The runner sends SIGINT on stop and escalates to SIGKILL after 1.5 seconds. Commands in separate process groups may survive. Set usage limits with Freehand itself.

The child gets a restricted environment including HOME, PATH, proxy variables and OpenAI and Anthropic keys when present. ULTIMATE_FREEHAND_PASS_ENV accepts comma-separated additional variable names. Freehand's shell may still read local files and credentials. Review Freehand's shell environment policy. Headless sessions may omit instructions in untrusted checkouts. Check which repository files, hooks and MCP servers actually apply.

# Compare quality and efficiency

Use 10 to 20 paired tasks initially, including a failing mobile regression, one redundant-test cleanup, a cross-file refactor and a backend investigation. Give the ordinary worker and Freehand identical briefs, base commits, model versions, effort and acceptance tests. Run fresh, separate worktrees and alternate run order. Record provider cache effects. Use human review or a withheld test suite to score correctness independently. Do not let either worker see its counterpart's result.

Start with accepted tasks per dollar. Divide total spend including failed attempts, coordinator tokens and retries by accepted tasks for the inverse measure. Compare median wall time, first-pass success, review minutes, regressions and unrequested changes. Keep unpriced sessions separate. Freehand can report zero when pricing is unknown. Its usage is cumulative, so use the tool deltas for repeated messages. Run a separate follow-up trial for context continuity. Expand the default only for task classes where accepted changes get cheaper without hurting review quality.

# Upstream contracts

[Ultimate orchestration](https://github.com/HazAT/ultimate) · [Worker lifecycle](https://github.com/HazAT/ultimate/blob/main/extensions/subagents/README.md) · [Threads](https://github.com/HazAT/ultimate/blob/main/extensions/threads/README.md) · [Pi Durable](https://github.com/earendil-works/pi/blob/v1.10.0/packages/durable/README.md) · [Freehand events and permissions](https://github.com/microsoft/FreeHand/blob/main/docs/usage.md) · [Research results](https://microsoft.github.io/FreeHand/)
