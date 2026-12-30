# Handing over results

1. Compare the changes with the initial Git status, including new files. Check the task boundaries and the absence of environment data.
2. Choose the minimal [checks](../testing/README.md) and record the commands with the actual result. For an external action, state the test environment and the limits of the check.
3. Match interface changes against the documentation, graph and backward compatibility. For a new process, update [services](../architecture/services.md). For a new backend directory, update the [domain index](../domains/README.md).
4. Hand over the result, important decisions, unchecked conditions and the specific risk. List separately the tests that were skipped or passed from cache.

To check documents only, use `pnpm docs:links`. For a full check of rules and graph freshness, use `pnpm docs:check`.
