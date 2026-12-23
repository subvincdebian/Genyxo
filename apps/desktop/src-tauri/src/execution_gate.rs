//! P09 policy specification. Compile only under cfg(test).
//! No runner, filesystem, network, command parsing, or IPC. Trust-bearing types
//! are private fixtures: real consent, verification, queue leases and receipts
//! would have to come from distinct authenticated boundaries, not the WebView.
#![cfg(test)]

const MAX_GRANT_MS: u64 = 120_000;
const MAX_SLOTS: u8 = 4;
type Fingerprint = [u8; 32];

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Scope {
    account: u64,
    tenant: Option<u64>,
    project: u64,
    session_generation: u64,
    task: u64,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Place {
    Local,
    Cloud,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Environment {
    place: Place,
    // Trusted stable executor/recipient identity and stock environment revision.
    executor: u64,
    image: Fingerprint,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Profile {
    Smoke,
    Unit,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Limits {
    cpu_ms: u64,
    memory_bytes: u64,
    wall_ms: u64,
    output_bytes: u64,
}

impl Limits {
    fn fits(self, ceiling: Self) -> bool {
        (1..=ceiling.cpu_ms).contains(&self.cpu_ms)
            && (1..=ceiling.memory_bytes).contains(&self.memory_bytes)
            && (1..=ceiling.wall_ms).contains(&self.wall_ms)
            && (1..=ceiling.output_bytes).contains(&self.output_bytes)
    }
}

impl Profile {
    // Conservative test fixtures, not a rate plan or measured production defaults.
    const fn ceiling(self) -> Limits {
        match self {
            Self::Smoke => Limits {
                cpu_ms: 5_000,
                memory_bytes: 256 * 1024 * 1024,
                wall_ms: 15_000,
                output_bytes: 128 * 1024,
            },
            Self::Unit => Limits {
                cpu_ms: 30_000,
                memory_bytes: 512 * 1024 * 1024,
                wall_ms: 60_000,
                output_bytes: 1024 * 1024,
            },
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
struct Effects {
    guest_network: bool,
    host_paths: bool,
    host_keys: bool,
    irreversible: bool,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Review {
    scope: Scope,
    attempt: u64,
    snapshot: Fingerprint,
    command: Fingerprint,
    environment: Environment,
    profile: Profile,
    limits: Limits,
    effects: Effects,
}

impl Review {
    fn validate(&self) -> Result<(), Denied> {
        if self.scope.account == 0
            || self.scope.tenant == Some(0)
            || self.scope.project == 0
            || self.scope.session_generation == 0
            || self.scope.task == 0
            || self.attempt == 0
            || self.environment.executor == 0
            || [self.snapshot, self.command, self.environment.image].contains(&[0; 32])
        {
            return Err(Denied::BadReview);
        }
        if self.effects != Effects::default() {
            return Err(Denied::ForbiddenEffects);
        }
        if !self.limits.fits(self.profile.ceiling()) {
            return Err(Denied::BadLimits);
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug)]
enum Consent {
    Missing,
    LocalLaunch,
    // Separate consent to upload exactly the reviewed minimized snapshot.
    CloudLaunchAndSnapshotTransfer {
        recipient: u64,
        snapshot: Fingerprint,
    },
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Denied {
    BadReview,
    BadLimits,
    ForbiddenEffects,
    ConsentMissing,
    Expired,
    Changed,
    Revoked,
    AlreadyUsed,
    IsolationUnavailable,
    QueueLeaseMissing,
    Forbidden,
    WrongReceipt,
    InvalidTransition,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum GrantState {
    Approved,
    Spent,
    Revoked,
}

// Not Clone: serialized grant storage and single-use dispatch would belong to the trusted queue.
struct LaunchGrant {
    review: Review,
    approved_at: u64,
    expires_at: u64,
    state: GrantState,
}

// Proof assertions are supplied only by tests here. A future verifier must bind
// the proof to the current executor/guest instance and enforce these properties.
#[derive(Clone, Copy)]
struct VerifiedIsolation {
    review: Review,
    instance: u64,
    verified_at: u64,
    valid_until: u64,
    enforced: Limits,
    disposable_per_attempt: bool,
    no_cross_task_access: bool,
    blocked_network: bool,
    no_host_paths_or_keys: bool,
    can_terminate_tree: bool,
}

#[derive(Clone, Copy)]
struct BuildLease {
    scope: Scope,
    attempt: u64,
    // Slot was reserved by the device queue against the effective S57 limit.
    slot: u8,
    valid_until: u64,
}

impl LaunchGrant {
    fn approve(
        review: Review,
        consent: Consent,
        now: u64,
        expires_at: u64,
    ) -> Result<Self, Denied> {
        review.validate()?;
        let confirmed = match (review.environment.place, consent) {
            (Place::Local, Consent::LocalLaunch) => true,
            (
                Place::Cloud,
                Consent::CloudLaunchAndSnapshotTransfer {
                    recipient,
                    snapshot,
                },
            ) => recipient == review.environment.executor && snapshot == review.snapshot,
            _ => false,
        };
        if !confirmed {
            return Err(Denied::ConsentMissing);
        }
        if now >= expires_at || expires_at - now > MAX_GRANT_MS {
            return Err(Denied::Expired);
        }
        Ok(Self {
            review,
            approved_at: now,
            expires_at,
            state: GrantState::Approved,
        })
    }

    fn revoke(&mut self) {
        if self.state == GrantState::Approved {
            self.state = GrantState::Revoked;
        }
    }

    /// Plan an attempt exactly once; this does not dispatch it or certify it ran.
    fn begin(
        &mut self,
        current: Review,
        isolation: Option<VerifiedIsolation>,
        lease: Option<BuildLease>,
        effective_slots: u8,
        now: u64,
    ) -> Result<RunRecord, Denied> {
        match self.state {
            GrantState::Spent => return Err(Denied::AlreadyUsed),
            GrantState::Revoked => return Err(Denied::Revoked),
            GrantState::Approved => {}
        }
        if now < self.approved_at || now >= self.expires_at {
            return Err(Denied::Expired);
        }
        if current != self.review {
            return Err(Denied::Changed);
        }
        let proof = isolation.ok_or(Denied::IsolationUnavailable)?;
        let deadline = now
            .checked_add(current.limits.wall_ms)
            .ok_or(Denied::IsolationUnavailable)?;
        if proof.review != current
            || proof.instance == 0
            || now < proof.verified_at
            || deadline > proof.valid_until
            || proof.enforced != current.limits
            || !proof.disposable_per_attempt
            || !proof.no_cross_task_access
            || !proof.blocked_network
            || !proof.no_host_paths_or_keys
            || !proof.can_terminate_tree
        {
            return Err(Denied::IsolationUnavailable);
        }
        let lease = lease.ok_or(Denied::QueueLeaseMissing)?;
        if lease.scope != current.scope
            || lease.attempt != current.attempt
            || effective_slots > MAX_SLOTS
            || lease.slot >= effective_slots
            || now >= lease.valid_until
        {
            return Err(Denied::QueueLeaseMissing);
        }
        self.state = GrantState::Spent;
        Ok(RunRecord {
            review: current,
            instance: proof.instance,
            state: RunState::AwaitingStartAcknowledgement,
        })
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Outcome {
    Passed,
    Failed,
    TimedOut,
    Cancelled,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum RunState {
    AwaitingStartAcknowledgement,
    Running,
    CancellationPending,
    Finished(Outcome),
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum ResultView {
    State(RunState),
    Outdated,
}

// Never infer terminal status or a reusable slot from a local timeout,
// a sent cancellation, loss of transport or an ordinary worker exit.
#[derive(Clone, Copy)]
enum Acknowledgement {
    Started,
    Disposed {
        outcome: Outcome,
        descendants_stopped: bool,
        scratch_destroyed: bool,
    },
}

#[derive(Clone, Copy)]
struct TrustedReceipt {
    review: Review,
    instance: u64,
    ack: Acknowledgement,
}

#[derive(Debug)]
struct RunRecord {
    review: Review,
    instance: u64,
    state: RunState,
}

impl RunRecord {
    // Calling trusted owner checks would depend on the real Account/tenant policy.
    // Viewing the subject's run never creates a launch grant.
    fn view(&self, viewer: Scope, visible_review: Review) -> Result<ResultView, Denied> {
        if viewer != self.review.scope || visible_review.scope != viewer {
            return Err(Denied::Forbidden);
        }
        if visible_review != self.review {
            return Ok(ResultView::Outdated);
        }
        Ok(ResultView::State(self.state))
    }

    fn cancel(&mut self, owner: Scope) -> Result<(), Denied> {
        if owner != self.review.scope {
            return Err(Denied::Forbidden);
        }
        match self.state {
            RunState::AwaitingStartAcknowledgement | RunState::Running => {
                self.state = RunState::CancellationPending;
                Ok(())
            }
            RunState::CancellationPending => Ok(()),
            RunState::Finished(_) => Err(Denied::InvalidTransition),
        }
    }

    fn acknowledge(&mut self, receipt: TrustedReceipt) -> Result<(), Denied> {
        if self.review != receipt.review || self.instance != receipt.instance {
            return Err(Denied::WrongReceipt);
        }
        match (self.state, receipt.ack) {
            (RunState::AwaitingStartAcknowledgement, Acknowledgement::Started) => {
                self.state = RunState::Running;
            }
            (RunState::Running | RunState::CancellationPending, Acknowledgement::Started) => {}
            (
                state,
                Acknowledgement::Disposed {
                    outcome,
                    descendants_stopped: true,
                    scratch_destroyed: true,
                },
            ) if matches!(
                (state, outcome),
                (RunState::Running, Outcome::Passed | Outcome::Failed | Outcome::TimedOut)
                    // Authoritative completion may race local cancellation. Report what
                    // the executor actually did; never synthesize Cancelled locally.
                    | (RunState::CancellationPending, _)
            ) || state == RunState::Finished(outcome) =>
            {
                self.state = RunState::Finished(outcome);
            }
            _ => return Err(Denied::InvalidTransition),
        }
        Ok(())
    }

    fn may_release_slot(&self) -> bool {
        matches!(self.state, RunState::Finished(_))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn review() -> Review {
        Review {
            scope: Scope {
                account: 1,
                tenant: Some(2),
                project: 3,
                session_generation: 4,
                task: 5,
            },
            attempt: 6,
            snapshot: [1; 32],
            command: [2; 32],
            environment: Environment {
                place: Place::Local,
                executor: 7,
                image: [3; 32],
            },
            profile: Profile::Smoke,
            limits: Profile::Smoke.ceiling(),
            effects: Effects::default(),
        }
    }

    fn proof(review: Review) -> VerifiedIsolation {
        VerifiedIsolation {
            review,
            instance: 10,
            verified_at: 12,
            valid_until: 100_000,
            enforced: review.limits,
            disposable_per_attempt: true,
            no_cross_task_access: true,
            blocked_network: true,
            no_host_paths_or_keys: true,
            can_terminate_tree: true,
        }
    }

    fn lease(review: Review) -> BuildLease {
        BuildLease {
            scope: review.scope,
            attempt: review.attempt,
            slot: 0,
            valid_until: 90,
        }
    }

    fn grant(review: Review) -> LaunchGrant {
        LaunchGrant::approve(review, Consent::LocalLaunch, 10, 100).unwrap()
    }

    fn record(review: Review) -> RunRecord {
        grant(review)
            .begin(review, Some(proof(review)), Some(lease(review)), 1, 12)
            .unwrap()
    }

    fn receipt(review: Review, ack: Acknowledgement) -> TrustedReceipt {
        TrustedReceipt {
            review,
            instance: 10,
            ack,
        }
    }

    fn disposed(outcome: Outcome) -> Acknowledgement {
        Acknowledgement::Disposed {
            outcome,
            descendants_stopped: true,
            scratch_destroyed: true,
        }
    }

    #[test]
    fn consent_required_separate_for_cloud_snapshot_and_recipient() {
        let mut r = review();
        assert_eq!(
            LaunchGrant::approve(r, Consent::Missing, 10, 100).err(),
            Some(Denied::ConsentMissing)
        );
        r.environment.place = Place::Cloud;
        for consent in [
            Consent::LocalLaunch,
            Consent::CloudLaunchAndSnapshotTransfer {
                recipient: 999,
                snapshot: r.snapshot,
            },
            Consent::CloudLaunchAndSnapshotTransfer {
                recipient: r.environment.executor,
                snapshot: [4; 32],
            },
        ] {
            assert_eq!(
                LaunchGrant::approve(r, consent, 10, 100).err(),
                Some(Denied::ConsentMissing)
            );
        }
        assert!(
            LaunchGrant::approve(
                r,
                Consent::CloudLaunchAndSnapshotTransfer {
                    recipient: r.environment.executor,
                    snapshot: r.snapshot,
                },
                10,
                100,
            )
            .is_ok()
        );
    }

    #[test]
    fn stale_and_cross_scope_reviews_cannot_spend_grant() {
        let r = review();
        let mut g = grant(r);
        let changed = [
            Review {
                snapshot: [3; 32],
                ..r
            },
            Review {
                command: [7; 32],
                ..r
            },
            Review { attempt: 9, ..r },
            Review {
                profile: Profile::Unit,
                ..r
            },
            Review {
                limits: Limits {
                    cpu_ms: 1,
                    ..r.limits
                },
                ..r
            },
            Review {
                environment: Environment {
                    place: Place::Cloud,
                    ..r.environment
                },
                ..r
            },
            Review {
                environment: Environment {
                    image: [4; 32],
                    ..r.environment
                },
                ..r
            },
            Review {
                environment: Environment {
                    executor: 9,
                    ..r.environment
                },
                ..r
            },
            Review {
                scope: Scope {
                    tenant: None,
                    ..r.scope
                },
                ..r
            },
            Review {
                scope: Scope {
                    session_generation: 8,
                    ..r.scope
                },
                ..r
            },
        ];
        for current in changed {
            assert_eq!(
                g.begin(current, Some(proof(current)), Some(lease(current)), 1, 12)
                    .err(),
                Some(Denied::Changed)
            );
        }
        assert!(g.begin(r, Some(proof(r)), Some(lease(r)), 1, 12).is_ok());
        assert_eq!(
            g.begin(r, Some(proof(r)), Some(lease(r)), 1, 13).err(),
            Some(Denied::AlreadyUsed)
        );
    }

    #[test]
    fn expired_rewound_restarted_or_revoked_grants_do_not_authorize() {
        let r = review();
        assert_eq!(
            LaunchGrant::approve(r, Consent::LocalLaunch, 10, 10 + MAX_GRANT_MS + 1).err(),
            Some(Denied::Expired)
        );
        let mut g = grant(r);
        for now in [9, 100, 101] {
            assert_eq!(
                g.begin(r, Some(proof(r)), Some(lease(r)), 1, now).err(),
                Some(Denied::Expired)
            );
        }
        g.revoke();
        assert_eq!(
            g.begin(r, Some(proof(r)), Some(lease(r)), 1, 12).err(),
            Some(Denied::Revoked)
        );
    }

    #[test]
    fn no_network_host_keys_host_paths_or_irreversible_effects() {
        let r = review();
        let off = Effects::default();
        for effects in [
            Effects {
                guest_network: true,
                ..off
            },
            Effects {
                host_paths: true,
                ..off
            },
            Effects {
                host_keys: true,
                ..off
            },
            Effects {
                irreversible: true,
                ..off
            },
        ] {
            assert_eq!(
                LaunchGrant::approve(Review { effects, ..r }, Consent::LocalLaunch, 10, 100).err(),
                Some(Denied::ForbiddenEffects)
            );
        }
    }

    #[test]
    fn caps_cover_all_allocations_and_s57_slots() {
        let r = review();
        for limits in [
            Limits {
                cpu_ms: r.limits.cpu_ms + 1,
                ..r.limits
            },
            Limits {
                memory_bytes: r.limits.memory_bytes + 1,
                ..r.limits
            },
            Limits {
                wall_ms: r.limits.wall_ms + 1,
                ..r.limits
            },
            Limits {
                output_bytes: r.limits.output_bytes + 1,
                ..r.limits
            },
            Limits {
                memory_bytes: 0,
                ..r.limits
            },
        ] {
            assert_eq!(
                LaunchGrant::approve(Review { limits, ..r }, Consent::LocalLaunch, 10, 100).err(),
                Some(Denied::BadLimits)
            );
        }
        let mut g = grant(r);
        let l = lease(r);
        for (slot, cap) in [
            (None, 1),
            (
                Some(BuildLease {
                    valid_until: 12,
                    ..l
                }),
                1,
            ),
            (Some(BuildLease { attempt: 8, ..l }), 1),
            (Some(BuildLease { slot: 1, ..l }), 1),
            (Some(l), 0),
            (Some(l), MAX_SLOTS + 1),
        ] {
            assert_eq!(
                g.begin(r, Some(proof(r)), slot, cap, 12).err(),
                Some(Denied::QueueLeaseMissing)
            );
        }
    }

    #[test]
    fn isolation_must_be_current_bound_and_cover_lifetime() {
        let r = review();
        let p = proof(r);
        let mut g = grant(r);
        for isolation in [
            None,
            Some(VerifiedIsolation { instance: 0, ..p }),
            Some(VerifiedIsolation {
                verified_at: 13,
                ..p
            }),
            Some(VerifiedIsolation {
                valid_until: 12 + r.limits.wall_ms - 1,
                ..p
            }),
            Some(VerifiedIsolation {
                enforced: Profile::Unit.ceiling(),
                ..p
            }),
            Some(VerifiedIsolation {
                disposable_per_attempt: false,
                ..p
            }),
            Some(VerifiedIsolation {
                no_cross_task_access: false,
                ..p
            }),
            Some(VerifiedIsolation {
                blocked_network: false,
                ..p
            }),
            Some(VerifiedIsolation {
                no_host_paths_or_keys: false,
                ..p
            }),
            Some(VerifiedIsolation {
                can_terminate_tree: false,
                ..p
            }),
            Some(VerifiedIsolation {
                review: Review { attempt: 8, ..r },
                ..p
            }),
        ] {
            assert_eq!(
                g.begin(r, isolation, Some(lease(r)), 1, 12).err(),
                Some(Denied::IsolationUnavailable)
            );
        }
    }

    #[test]
    fn cancellation_only_finishes_after_bound_receipt_and_confirmed_disposal() {
        let r = review();
        let mut run = record(r);
        assert_eq!(run.state, RunState::AwaitingStartAcknowledgement);
        let foreign = Scope { task: 9, ..r.scope };
        assert_eq!(run.view(foreign, r), Err(Denied::Forbidden));
        assert_eq!(run.cancel(foreign), Err(Denied::Forbidden));
        run.cancel(r.scope).unwrap();
        run.cancel(r.scope).unwrap();
        let started = receipt(r, Acknowledgement::Started);
        run.acknowledge(started).unwrap();
        assert_eq!(run.state, RunState::CancellationPending);
        assert!(!run.may_release_slot());
        let done = receipt(r, disposed(Outcome::Cancelled));
        assert_eq!(
            run.acknowledge(TrustedReceipt {
                instance: 2,
                ..done
            }),
            Err(Denied::WrongReceipt)
        );
        assert_eq!(
            run.acknowledge(receipt(
                r,
                Acknowledgement::Disposed {
                    outcome: Outcome::Cancelled,
                    descendants_stopped: false,
                    scratch_destroyed: true,
                },
            )),
            Err(Denied::InvalidTransition)
        );
        assert_eq!(
            run.acknowledge(receipt(
                r,
                Acknowledgement::Disposed {
                    outcome: Outcome::Cancelled,
                    descendants_stopped: true,
                    scratch_destroyed: false,
                },
            )),
            Err(Denied::InvalidTransition)
        );
        assert!(!run.may_release_slot());
        run.acknowledge(done).unwrap();
        run.acknowledge(done).unwrap(); // duplicate terminal receipt is idempotent
        assert!(run.may_release_slot());
        assert_eq!(
            run.view(r.scope, r),
            Ok(ResultView::State(RunState::Finished(Outcome::Cancelled)))
        );
        assert_eq!(run.acknowledge(started), Err(Denied::InvalidTransition));
        assert_eq!(
            run.acknowledge(receipt(r, disposed(Outcome::Passed))),
            Err(Denied::InvalidTransition)
        );
    }

    #[test]
    fn results_use_exact_snapshot_and_do_not_optimistically_finish() {
        let r = review();
        for outcome in [Outcome::Passed, Outcome::Failed, Outcome::TimedOut] {
            let mut run = record(r);
            let done = receipt(r, disposed(outcome));
            assert_eq!(run.acknowledge(done), Err(Denied::InvalidTransition));
            run.acknowledge(receipt(r, Acknowledgement::Started))
                .unwrap();
            assert_eq!(
                run.view(r.scope, r),
                Ok(ResultView::State(RunState::Running))
            );
            assert!(!run.may_release_slot());
            let changed = Review {
                snapshot: [9; 32],
                ..r
            };
            assert_eq!(
                run.acknowledge(receipt(changed, disposed(outcome))),
                Err(Denied::WrongReceipt)
            );
            run.acknowledge(done).unwrap();
            assert_eq!(run.view(r.scope, changed), Ok(ResultView::Outdated));
            assert_eq!(
                run.view(r.scope, r),
                Ok(ResultView::State(RunState::Finished(outcome)))
            );
        }
    }
}
