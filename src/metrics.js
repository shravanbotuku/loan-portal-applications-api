// A tiny Prometheus text-format registry: counters, plus one latency histogram.
// Labels are always fixed values (route names, status codes), never user input,
// so the number of series stays small.
const counters = new Map(); // "name{labels}" -> number
const BUCKETS = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5]; // seconds
const histograms = new Map(); // route -> { counts: number[], sum, count }

export function inc(name, labels = {}) {
  const key = name + labelText(labels);
  counters.set(key, (counters.get(key) ?? 0) + 1);
}

export function observeDuration(route, seconds) {
  let h = histograms.get(route);
  if (!h) {
    h = { counts: BUCKETS.map(() => 0), sum: 0, count: 0 };
    histograms.set(route, h);
  }
  BUCKETS.forEach((upper, i) => {
    if (seconds <= upper) h.counts[i]++;
  });
  h.sum += seconds;
  h.count++;
}

export function render() {
  const lines = [];
  lines.push('# TYPE http_requests_total counter', '# TYPE loan_review_submit_total counter');
  for (const [key, value] of counters) lines.push(`${key} ${value}`);
  lines.push('# TYPE http_request_duration_seconds histogram');
  for (const [route, h] of histograms) {
    BUCKETS.forEach((upper, i) => {
      lines.push(`http_request_duration_seconds_bucket{route="${route}",le="${upper}"} ${h.counts[i]}`);
    });
    lines.push(`http_request_duration_seconds_bucket{route="${route}",le="+Inf"} ${h.count}`);
    lines.push(`http_request_duration_seconds_sum{route="${route}"} ${h.sum}`);
    lines.push(`http_request_duration_seconds_count{route="${route}"} ${h.count}`);
  }
  return lines.join('\n') + '\n';
}

function labelText(labels) {
  const parts = Object.entries(labels).map(([k, v]) => `${k}="${v}"`);
  return parts.length ? `{${parts.join(',')}}` : '';
}
