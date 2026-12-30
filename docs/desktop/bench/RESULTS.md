# P01 · Offline check result

ProjectSite working copy; reference point HEAD `215e41f7da33dda7927c9d6c9639043cf6dccba2` with previously existing local changes. Run host: Windows 10.0.26300.0, Node v24.19.0. Seed 12022026. Launch commands and metric definitions: [README.md](README.md).

| Check                                           | Result                                                                                               |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `node --check docs/desktop/bench/bench.mjs`     | Successful                                                                                           |
| `node --test docs/desktop/bench/bench.test.mjs` | 5 tests passed, 0 skipped, 0 errors                                                                  |
| Independent `--summary` processes               | Two consecutive runs gave the same summary                                                           |
| `--tasks` / `--history`: stdout lines           | 500 / 10,000 NDJSON records                                                                          |
| Full set                                        | 100 profiles with 5 tasks each; 200 C + 200 D + 100 K; all 30 identifiers resolve in P00             |
| Variants                                        | 3 modes × 3 widths × 3 steps = 27 scenarios, 3 repeats each; initial warm-up separate                |
| Slots                                           | Peak 10; total left unclosed at exit 0                                                               |
| Reassembly of different streams                 | 1/5/10 sources return the same 100 conversations of 100 messages; a negative test rejects duplicates |
| Unsupported CLI flag                            | Message with the supported flags, exit 2                                                             |

**Fingerprints of the verified result** (canonicalisation is described in the README):

- 500 tasks: `58887dcbf6a78076c2f97ffd4e9c772fc03f1850d7969f211b4159395ff78a49`
- 10,000 messages: `d725df7c7f6e05e5ecc31110ec13b090eea9d98132fb3c21c147cb2087b3e72b`
- Grouped history: `40d155990e5a39cfd31f408cfab3fdc0759334a4a23be4031b57c8338ae09a87`
- Full report: `5c95687d922f06677ac0cf5a26227b07cf49087abd8a1f54fdc6a9e378b1c3e2`

**Decision on this test:** the synthetic test environment is reproducible. Native installation and package size, the full process graph, cold start, idle memory and UI response p95 on Windows and macOS **were not checked by this run**. The execution time of the Node tests has nothing to do with these targets. Business responses of the model, real authorization, queues, SSE failures/retries, credit calculation and network operation were not checked. P01 cannot be accepted as a whole on the basis of this report.

**Rollback of this part:** delete only the files created for the test environment, `docs/desktop/bench/{bench.mjs,bench.test.mjs,README.md,RESULTS.md}`. The test environment leaves no DB, tasks, worker processes or changes in the application.
