const counters = new Map<string, number>();

export function incrementMetric(name: string, delta = 1): void {
  counters.set(name, (counters.get(name) ?? 0) + delta);
}

export function renderPrometheusMetrics(): string {
  const lines: string[] = [
    "# HELP edusphere_http_requests_total Total HTTP requests handled by Express API",
    "# TYPE edusphere_http_requests_total counter",
    `edusphere_http_requests_total ${counters.get("http_requests_total") ?? 0}`,
    "# HELP edusphere_http_errors_total Total 5xx or unhandled API errors",
    "# TYPE edusphere_http_errors_total counter",
    `edusphere_http_errors_total ${counters.get("http_errors_total") ?? 0}`,
    "# HELP edusphere_jobs_enqueued_total Total background jobs enqueued",
    "# TYPE edusphere_jobs_enqueued_total counter",
    `edusphere_jobs_enqueued_total ${counters.get("jobs_enqueued_total") ?? 0}`
  ];
  return `${lines.join("\n")}\n`;
}
