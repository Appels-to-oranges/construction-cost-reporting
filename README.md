# Construction cost reporting

Three working dashboards for construction labor, rental equipment and maintenance cost. They are web rebuilds of the kinds of Power BI reports I made for heavy civil projects.

**All data is fictional.** It comes from `scripts/generate-data.mjs`, which uses a fixed random seed. No value is copied, scaled or fitted from real project data, and which items run over or under budget is drawn at random.

| Dashboard | Question it answers |
| --- | --- |
| Labor risk | Is the labor forecast believable, given recent productivity? |
| Equipment rental | Which machines are we paying for and not using? |
| Equipment maintenance | Is repair spending ahead of the work? |

## Run it

Open `index.html`. There is no build step and nothing to install.

## Files

- `assets/metrics.js`: every calculation
- `assets/charts.js`: SVG charts
- `assets/app.js`: dashboard layout and filters
- `data/*.csv`: the dataset, as fact and dimension tables
- `scripts/generate-data.mjs`: regenerates the dataset
- `scripts/test-metrics.mjs`: recalculates key figures from the CSV files and compares them

```
node scripts/generate-data.mjs
node scripts/test-metrics.mjs
```
