# P13: comparing parallel proposals

`reviewParallelRuns` compares only the metadata of already formed proposals. The base is defined by project, repository, branch, revision and snapshot. Foreign bases are listed as excluded, their changes are not analysed. Paths are checked by the common lexical policy of P08; the comparison detects Unicode case/normalization and the "file vs. directory" conflict. A path check does not prove the absence of a symlink, junction or other substitution in the file system.

Any path changed by two runs requires manual review. The reasons distinguish overlapping hunks, whole-file operations, a mismatched base length, different spellings of a path and non-overlapping hunks of a shared file. Hunk positions refer to the source snapshot. An insertion at the same position or at the boundary of a replacement counts as a conflict. The model does not apply even non-overlapping changes.

`previewReservations` counts slots and integer budget units against one passed project snapshot. The order of requests is explicit; repeating a confirmed record with the same parameters does not increase spend. A `would-reserve` result does not grant permission, does not request payment and does not create a reservation: atomic accounting and a check of active authority at the executor are needed.

The test with 500 proposals checks the limit and the metadata comparison model, not the load on real runs. Worktree, trust boundaries, transfer of selected changes, recovery after restart, parent cancellation, chat priority, confirmations on cleanup and the S57/S58 server checks are not connected.
