# Administration, audit and support requests

[Backend domains](README.md)

In the [panel](../../apps/backend/src/admin/admin.controller.ts), separate viewing from changing credits and processing support requests. Check endpoint protection with a direct HTTP request without access to the interface. Verify the operation result and the [audit](../../apps/backend/src/audit/audit.service.ts) record separately. A failure to save the audit record may return `null`. Before changing the set of events, check the [SIEM export](../../apps/backend/src/audit/siem-export.service.ts).

Roles, the second step and the portal address are described in the [team portal](admin.md).

A [support](../../apps/backend/src/support/support.controller.ts) request is a conversation: a reply from the person reopens it, a reply from the team marks it answered, either side can close it. Compare `GET /support/tickets/:id` with the [team routes](../../apps/backend/src/support/staff-support.controller.ts): only the team sees staff names. For a reply, check that the email is put in the [queue](execution.md). After the [notification channel](../../apps/backend/src/notifications/notifications.gateway.ts) reconnects, reconcile the list and the unread counter over [HTTP](../../apps/backend/src/notifications/notifications.controller.ts). Repeating a mark-as-read must not decrease the counter twice.

`GET /notifications` accepts `before`, `limit`, `category` and `unread` and returns an array. `DELETE /notifications/:id` and `DELETE /notifications` delete the owner's notifications. Maintenance removes records older than 180 days. A link in a notification leads only inside the site.

[Administrator controller](../../apps/backend/src/admin/admin.controller.spec.ts) · [Audit failures](../../apps/backend/src/audit/audit.service.spec.ts) · [Notification settings](../../apps/backend/src/notifications/notification-preferences.spec.ts)
