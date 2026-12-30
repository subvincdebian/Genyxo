# Onboarding agents

Open the repository root. [AGENTS.md](../../AGENTS.md) contains the common rules. Each application and package has a short local instruction. For several areas, open the instructions of every affected directory. The [context map](context-map.md) helps find the right file without loading all the documentation.

| Client                                                         | How the rules are connected                                                                                 | How to check                                                                                    |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| [Codex](https://developers.openai.com/codex/guides/agents-md/) | Root and nested AGENTS.md along the working directory path                                                  | In a new session from a package directory, ask for the list of active sources and rule priority |
| [Claude Code](https://code.claude.com/docs/en/memory)          | [CLAUDE.md](../../CLAUDE.md) imports the root instruction. For nested areas, follow the common reading rule | Run `/memory`, check the import and possible user overrides                                     |
| [Antigravity](https://antigravity.google/docs/rules/)          | Native reading of AGENTS.md is used. A separate copy in GEMINI.md is not needed                             | Open Rules in the workspace, check the project root and the active rules                        |

## Checking a new session

Without changing files, ask for a plan to check a profile change. The agent must find the local web and backend instructions and name the handler, the check against another person's account and the test. Compare the answer with the [domain map](../domains/README.md). After changing the rules, start a new session.

Local client settings, corporate restrictions and user instructions can affect loading. The repository does not install global plugins, permissions or automatic command execution. Do not put secrets in rule files.
