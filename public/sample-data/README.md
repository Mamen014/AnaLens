# AnaLens sample data

These files are synthetic examples created solely to exercise the import, mapping, validation, and analysis workflow. They are not customer data and are not benchmarks for a real manufacturing facility.

## Recommended test sequence

1. Import `production-summary.csv` as the production summary.
2. Confirm the suggested mappings and load the records.
3. In the downtime import panel, upload `downtime-events.csv`.
4. Confirm the suggested mappings and import/link the events.
5. Open the overview, inspect the downtime Pareto and validation register, and download the HTML report.

## Intended data relationships

- The production file contains six production records across two dates across three lines and two shifts.
- `record_id` is the source key on the production side.
- `production_record_id` in the event file refers to `record_id`.
- The event rows are deliberately constructed so their durations sum to planned minutes minus operating minutes for each production record.
- The event log contains 12 separate downtime events. Event minutes are used for category analysis and reconciliation, not added again to OEE availability.
