-- Phase 8: ClickHouse Billing & Product Analytics Schema
-- Designed for <100ms analytical queries over millions of events using MergeTree + Materialized Views.

CREATE DATABASE IF NOT EXISTS genyxo_analytics;

-- 1. Raw Usage Events (LLM & Media token/cost/latency telemetry)
CREATE TABLE IF NOT EXISTS genyxo_analytics.usage_events
(
    event_id        UUID DEFAULT generateUUIDv4(),
    event_time      DateTime64(3, 'UTC') DEFAULT now64(3),
    org_id          LowCardinality(String),
    user_id         String,
    model           LowCardinality(String),
    provider        LowCardinality(String),
    input_tokens    UInt64,
    output_tokens   UInt64,
    cached_tokens   UInt64 DEFAULT 0,
    ttft_ms         Float32,
    tpot_ms         Float32,
    usd_cost_micros Int64,
    ledger_tx_id    String,
    status          LowCardinality(String) DEFAULT 'ok'
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(event_time)
ORDER BY (org_id, model, event_time, user_id)
TTL toDateTime(event_time) + INTERVAL 365 DAY
SETTINGS index_granularity = 8192;

-- 2. Hourly Pre-Aggregated Rollup for <100ms Org Admin Spend & Latency Dashboards
CREATE TABLE IF NOT EXISTS genyxo_analytics.usage_hourly_agg
(
    org_id           LowCardinality(String),
    model            LowCardinality(String),
    hour             DateTime('UTC'),
    request_count    AggregateFunction(count, UInt64),
    input_tokens     AggregateFunction(sum, UInt64),
    output_tokens    AggregateFunction(sum, UInt64),
    cached_tokens    AggregateFunction(sum, UInt64),
    usd_cost_micros  AggregateFunction(sum, Int64),
    ttft_quantiles   AggregateFunction(quantiles(0.5, 0.95, 0.99), Float32),
    tpot_quantiles   AggregateFunction(quantiles(0.5, 0.95, 0.99), Float32)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMM(hour)
ORDER BY (org_id, hour, model);

CREATE MATERIALIZED VIEW IF NOT EXISTS genyxo_analytics.usage_hourly_mv
TO genyxo_analytics.usage_hourly_agg
AS
SELECT
    org_id,
    model,
    toStartOfHour(event_time) AS hour,
    countState(toUInt64(1)) AS request_count,
    sumState(input_tokens) AS input_tokens,
    sumState(output_tokens) AS output_tokens,
    sumState(cached_tokens) AS cached_tokens,
    sumState(usd_cost_micros) AS usd_cost_micros,
    quantilesState(0.5, 0.95, 0.99)(ttft_ms) AS ttft_quantiles,
    quantilesState(0.5, 0.95, 0.99)(tpot_ms) AS tpot_quantiles
FROM genyxo_analytics.usage_events
GROUP BY org_id, model, hour;

-- 3. Product Funnel Events (offloaded from OLTP)
CREATE TABLE IF NOT EXISTS genyxo_analytics.funnel_events
(
    event_id        UUID DEFAULT generateUUIDv4(),
    event_time      DateTime64(3, 'UTC') DEFAULT now64(3),
    org_id          LowCardinality(String),
    user_id         String,
    session_id      String,
    event_name      LowCardinality(String),
    properties_json String DEFAULT '{}'
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(event_time)
ORDER BY (org_id, event_name, event_time, user_id)
TTL toDateTime(event_time) + INTERVAL 180 DAY
SETTINGS index_granularity = 8192;
