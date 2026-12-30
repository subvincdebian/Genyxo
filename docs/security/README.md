# Checking access boundaries

[Private vulnerability report](../../SECURITY.md) · [Control matrix](../SOC2-CONTROLS.md)

| Input                                              | Control                                              | Minimum refusal                                              |
| -------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------ |
| [Session](../domains/authentication.md)            | Authenticity, lifetime, revocation, resource owner   | Another user's object with a valid session                   |
| [Organization](../domains/organizations.md)        | Membership, role, permission and tenant context      | Org substitution on a repeated request and connection return |
| [Payment](../domains/billing.md)                   | Signature, order match, state and idempotency        | Wrong signature and repeated confirmation                    |
| [Integration](../domains/integrations.md)          | Access scope and confirmation of the external effect | Permission revocation between preparation and execution      |
| [Browser and sandbox](../architecture/services.md) | Process and network isolation, limits, cleanup       | Request without a service token and timeout                  |

For each refusal, check for the absence of a side effect, of a leak through the response and of data reappearing in the cache. Include in the report an anonymised scenario, revision and result. Reproduce on test data.
