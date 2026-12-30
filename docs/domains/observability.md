# Analytics and service health

[Backend domains](README.md)

For a new `POST /analytics/events` event, check the allowed name and labels in the [analytics service](../../apps/backend/src/analytics/analytics.service.ts). Compare aggregation of repeats and the response when the DB is unavailable. An event write error may not interrupt the user action. Before changing storage, study [ClickHouse](../../apps/backend/src/analytics/clickhouse.service.ts).

[Health](../../apps/backend/src/health/health.controller.ts) distinguishes process availability from dependency readiness. When Redis or the DB fails, check `/health/readiness` separately from `/health/live`. For [Prometheus](../../apps/backend/src/metrics/metrics.controller.ts), check the response format and the absence of user identifiers in labels.

[Alerts](../../apps/backend/src/alerts/alerts.service.ts) merge repeats within a set window. Check two replicas, absence of channels and text escaping with substituted delivery.

[Events](../../apps/backend/src/analytics/analytics.service.spec.ts) · [Readiness](../../apps/backend/src/health/health.controller.spec.ts) · [Metrics](../../apps/backend/src/metrics/metrics.controller.spec.ts) · [Alerts](../../apps/backend/src/alerts/alerts.service.spec.ts)
