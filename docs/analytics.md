# CloudLog Analytics

Analytics are deterministic JavaScript rules over records in one dataset. The rules are statistical/threshold-based; they do not use machine learning.

## Error summary

- Error groups include `ERROR` and `CRITICAL` records.
- Messages are normalized to lowercase, repeated whitespace is collapsed, and UUIDs, IPv4 addresses, hexadecimal identifiers and numbers are replaced with placeholders.
- Groups are ordered by frequency; repeated groups (more than one record), the 20 most common warning groups, and up to 50 recent critical events are returned.
- Normalization helps group messages such as `Request 123 failed` and `Request 456 failed`; it does not perform semantic or fuzzy matching.

## Timeline

Records with timestamps are grouped into UTC hourly buckets. Timestamps without a timezone are treated as UTC. Each bucket includes total records, per-level counts, errors and critical events. Records without a parseable timestamp are counted separately and excluded from hourly buckets.

## Anomaly rules

| Rule | Trigger |
|---|---|
| Repeated error | A normalized ERROR/CRITICAL message occurs at least twice |
| Elevated error percentage | At least 5 records exist and ERROR records are 25% or more of the dataset |
| Multiple critical events | At least 2 CRITICAL records exist |
| Log-volume spike | A populated hour has at least 5 records and at least 3 times the average of the previous 3 populated hourly buckets |
| Error-frequency spike | A populated hour has at least 3 ERROR records and at least 3 times the average of the previous 3 populated hourly buckets |

Error percentage counts `ERROR` records; `CRITICAL` is tracked separately. Spike rules compare populated buckets only and avoid filling long gaps with synthetic zero-hour buckets. These thresholds are simple and explainable, and can raise false positives; they are not machine-learning predictions.

API endpoints:

- `GET /api/datasets/{id}/errors`
- `GET /api/datasets/{id}/timeline`
- `GET /api/datasets/{id}/anomalies`

See [`api.md`](./api.md) for request details.
