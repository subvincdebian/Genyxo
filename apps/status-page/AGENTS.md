# apps/status-page

Check the reading of `data` in `app.js` against the format written by `apps/synthetics`. On local data, check an empty, stale and corrupted response. Without checks, the page writes "No data yet" and shows no percentages. Data older than an hour is marked as stale. Do not change CNAME along the way.
