# data/

Put the source Excel file here **locally only**, e.g. `data/raw/source.xlsx`.
Excel/CSV files and `data/raw/` are blocked by `.gitignore` and must never be pushed:
this repository is public and the source file contains real position data.

Before every commit run `npm run check:secrets -- --source data/raw/source.xlsx`
— it scans the files that would be committed for secrets and for values of the real workbook.
