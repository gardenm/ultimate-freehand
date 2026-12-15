# Ultimate and Freehand checkout benchmark

Both workers used GPT-6.1 Sol at high reasoning effort, with fresh context and separate worktrees at the same base commit. The input to each worker was identical. Ultimate's ordinary worker and Freehand each used their own harness instructions, tool interfaces and provider adapter.

- Base commit `dd63cd7a0fb7cddb300b91a95ee81856f2651146`
- Ultimate worker #340 commit `44f4d884326439c4f0a039842f2b13db0cd0e152`
- Freehand worker #371 commit `003c3b1814890a04753d12460b747b98d635ab6f`

## Task

Refactor the redundant tests in checkout-bench/quote.test.mjs, a synthetic checkout quote module. Preserve every distinct behavior the original 32 examples cover while consolidating repetition. At most 16 registered tests and 120 nonblank lines in the final test file. Keep the suite readable and use Node's built-in test runner. Change only checkout-bench/quote.test.mjs; leave production code, configuration, and all other files untouched. Run node --test checkout-bench/quote.test.mjs and report test count and what you verified. Leave edits in the worktree, or commit only that file if your worker workflow requires a commit. Do not merge, land, push, or delegate.

## Results

| Measure | Original suite | Ultimate worker | Freehand worker |
| --- | ---: | ---: | ---: |
| Passing registered tests | 32 | 8 | 8 |
| Nonblank test lines | 204 | 73 | 73 |
| Seeded regressions caught | 23/23 | 23/23 | 23/23 |
| Production line and branch coverage | 100% | 100% | 100% |
| Model calls | — | 12 | 7 |
| Tool calls | — | 11 | 6 |
| Total input tokens, including cache hits | — | 150,510 | 40,386 |
| Output tokens | — | 3,836 | 3,315 |
| Worker elapsed time | — | 78.0 s | 84.0 s |
| Estimated worker model cost | — | $0.088147 | $0.061555 |

Elapsed time runs from the worker's first request through its final response. For Freehand it includes the local dispatch and CLI invocation. Model and tool counts refer to the model running the work and its tools. Dollar values are token-cost estimates. Both runs used ChatGPT subscriptions. Worker figures exclude the shared coordinator and standing agent. Freehand made zero context edits during this short run. The stock worker's time includes a rejected attempt to run a verification script through its test tool.

Both suites passed against untouched production code. The evaluator replaced one production expression at a time in a temporary directory and checked whether the candidate suite failed. The seeded regressions were held outside the agent worktrees. This is one synthetic, parallel pair. It does not establish a typical speed or cost difference across coding tasks.

## Reproduce the quality checks

Run each candidate with Node and use Python to score the isolated mutations. The three source directories contain copies of the baseline and candidate files.

```sh
for candidate in baseline ultimate freehand; do
  node --experimental-test-coverage --test "$candidate/quote.test.mjs"
  python3 evaluate.py baseline "$candidate"
done
```
