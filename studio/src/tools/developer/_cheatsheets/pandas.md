---
lang: python
run: python
docs: pandas user guide | https://pandas.pydata.org/docs/user_guide/index.html
docs: pandas API reference | https://pandas.pydata.org/docs/reference/index.html
---
pandas 2.x. Run executes the example after the sample data below, with Python and pandas compiled to WebAssembly inside the app (the first run downloads them).

```setup
import pandas as pd
import numpy as np
df = pd.DataFrame({
    "order_id": [1, 2, 3, 4, 5, 6],
    "customer": ["ada", "lin", "ada", "grace", "lin", "grace"],
    "country": ["UK", "FI", "UK", "US", "FI", "US"],
    "total": [120.0, 35.5, 80.0, 250.0, np.nan, 60.0],
    "status": ["paid", "pending", "refunded", "paid", "paid", "paid"],
    "date": pd.to_datetime(["2026-01-05", "2026-02-11", "2026-02-12", "2026-03-01", "2026-03-02", "2026-03-20"]),
})
```

## Load and inspect

### Read and write files
```norun
df = pd.read_csv("orders.csv", parse_dates=["date"], dtype={"zip": "string"})
df = pd.read_excel("orders.xlsx", sheet_name="2026")
df = pd.read_json("orders.json", lines=True)        # JSON Lines
df = pd.read_parquet("orders.parquet")
df.to_csv("out.csv", index=False)
df.to_excel("out.xlsx", index=False)
df.to_parquet("out.parquet")
```

### First look
```
print(df.head(3))
print(df.shape, list(df.columns))
df.info()
print(df.describe())
```

### Value counts and unique values
```
print(df["status"].value_counts())
print(df["customer"].nunique(), df["country"].unique())
```

## Select

### Columns and rows
```
print(df["total"].head(2))
print(df[["customer", "total"]].head(2))
print(df.loc[0, "customer"], df.iloc[-1]["order_id"])
print(df.loc[df["total"] > 100, ["order_id", "total"]])
```

### Filter with conditions and query
Use & and | with brackets, not and / or.
```
print(df[(df["status"] == "paid") & (df["country"].isin(["UK", "US"]))])
print(df.query("total > 50 and status != 'refunded'"))
print(df[df["customer"].str.startswith("g")])
```

### Sort and top N
```
print(df.sort_values(["customer", "total"], ascending=[True, False]))
print(df.nlargest(2, "total")[["order_id", "total"]])
```

## Clean

### Missing values
```
print(df["total"].isna().sum())
print(df.fillna({"total": 0}).head(5))
print(df.dropna(subset=["total"]).shape)
```

### Types, rename and new columns
```
out = (df.rename(columns={"total": "amount"})
         .assign(amount_vat=lambda d: d["amount"] * 1.2,
                 month=lambda d: d["date"].dt.to_period("M").astype(str))
         .astype({"order_id": "int32"}))
print(out.head(3))
```

### Strings
```
s = df["customer"].str.upper().str.pad(6, fillchar=".")
print(s.head(3))
print(df["status"].str.contains("pa").sum(), df["country"].str.lower().tolist())
```

### Duplicates and replace
```
print(df.drop_duplicates(subset=["customer"], keep="first"))
print(df["status"].replace({"paid": "PAID", "refunded": "REF"}).tolist())
```

### Apply a function and conditions
Prefer vectorised operations; apply is slow on big data.
```
df["size"] = np.where(df["total"] >= 100, "large", "small")
df["band"] = pd.cut(df["total"], bins=[0, 50, 150, 1000], labels=["low", "mid", "high"])
print(df[["total", "size", "band"]])
```

## Group and aggregate

### groupby
```
print(df.groupby("customer")["total"].sum())
print(df.groupby(["country", "status"]).size())
```

### Named aggregations
```
summary = df.groupby("customer").agg(
    orders=("order_id", "count"),
    spent=("total", "sum"),
    biggest=("total", "max"),
    last_order=("date", "max"),
).reset_index()
print(summary)
```

### Pivot tables and crosstab
```
print(pd.pivot_table(df, index="customer", columns="status", values="total", aggfunc="sum", fill_value=0))
print(pd.crosstab(df["country"], df["status"]))
```

### Group transform and rank
```
df["share_of_customer"] = df["total"] / df.groupby("customer")["total"].transform("sum")
df["rank"] = df.groupby("customer")["total"].rank(ascending=False)
print(df[["customer", "total", "share_of_customer", "rank"]])
```

## Combine and reshape

### Merge (join)
```
customers = pd.DataFrame({"customer": ["ada", "lin", "ken"], "plan": ["pro", "free", "pro"]})
print(df.merge(customers, on="customer", how="left")[["order_id", "customer", "plan"]])
print(customers.merge(df, on="customer", how="left", indicator=True)[["customer", "_merge"]].drop_duplicates())
```

### Concatenate
```
more = pd.DataFrame({"order_id": [7], "customer": ["ken"], "total": [15.0]})
print(pd.concat([df, more], ignore_index=True).tail(2))
```

### Melt and pivot
```
wide = pd.DataFrame({"sku": ["A", "B"], "jan": [10, 5], "feb": [12, 7]})
long = wide.melt(id_vars="sku", var_name="month", value_name="qty")
print(long)
print(long.pivot(index="sku", columns="month", values="qty"))
```

## Time series

### Dates
```
d = df.set_index("date")
print(d["total"].resample("MS").sum())          # month start
print(df["date"].dt.day_name().tolist())
print(df[df["date"].between("2026-02-01", "2026-02-28")])
```

### Rolling and cumulative
```
s = df.sort_values("date").set_index("date")["total"].fillna(0)
print(pd.DataFrame({"total": s, "cumsum": s.cumsum(), "rolling_2": s.rolling(2).mean(), "pct_change": s.pct_change()}))
```

### Method chaining with pipe
```
def paid_only(d): return d[d["status"] == "paid"]
result = (df.pipe(paid_only)
            .groupby("country", as_index=False)["total"].sum()
            .sort_values("total", ascending=False))
print(result)
```

## Group and aggregate in depth

### Several functions, custom ones and flat column names
```
g = df.groupby("customer")["total"].agg(["count", "sum", "mean", lambda s: s.max() - s.min()])
g.columns = ["n", "sum", "mean", "range"]
print(g)
wide = df.groupby("country").agg({"total": ["sum", "max"], "order_id": "nunique"})
wide.columns = ["_".join(c) for c in wide.columns]       # flatten the MultiIndex columns
print(wide.reset_index())
```

### Filter groups, first/last and numbering within groups
```
print(df.groupby("customer").filter(lambda g: g["total"].sum() > 150))   # keep whole groups
print(df.sort_values("date").groupby("customer").tail(1))               # latest order per customer
print(df.sort_values("date").groupby("customer").first(numeric_only=False)[["order_id", "total"]])
df["nth_order"] = df.sort_values("date").groupby("customer").cumcount() + 1
df["customer_no"] = df.groupby("customer").ngroup()
print(df[["customer", "date", "nth_order", "customer_no"]])
```

### SQL-style window functions
```
d = df.sort_values(["customer", "date"]).copy()
d["prev_total"] = d.groupby("customer")["total"].shift(1)                     # LAG
d["running"] = d.groupby("customer")["total"].cumsum()                        # running total
d["days_since_prev"] = d.groupby("customer")["date"].diff().dt.days
d["rank_in_country"] = d.groupby("country")["total"].rank(method="dense", ascending=False)
d["pct_of_customer"] = d["total"] / d.groupby("customer")["total"].transform("sum")
print(d[["customer", "date", "total", "prev_total", "running", "days_since_prev", "rank_in_country"]])
```

### Group by time and another key
```
monthly = df.groupby([pd.Grouper(key="date", freq="MS"), "country"])["total"].sum().unstack(fill_value=0)
print(monthly)
```

## Combine in depth

### Merge options: keys, suffixes, validation
```
left = pd.DataFrame({"id": [1, 2, 3], "name": ["a", "b", "c"], "v": [10, 20, 30]})
right = pd.DataFrame({"user_id": [1, 1, 3], "v": [7, 8, 9]})
m = left.merge(right, left_on="id", right_on="user_id", how="inner", suffixes=("_user", "_order"))
print(m)
try:
    left.merge(right, left_on="id", right_on="user_id", validate="one_to_one")
except pd.errors.MergeError as e:
    print("validate failed:", str(e)[:40])
print(left.set_index("id").join(right.groupby("user_id")["v"].sum().rename("orders_v")))   # join on index
```

### merge_asof: nearest earlier match in time
For prices, exchange rates or config versions valid from a time.
```
trades = pd.DataFrame({"time": pd.to_datetime(["2026-03-01 10:00:03", "2026-03-01 10:00:07"]), "qty": [5, 2]})
quotes = pd.DataFrame({"time": pd.to_datetime(["2026-03-01 10:00:00", "2026-03-01 10:00:05"]), "price": [100.0, 101.5]})
print(pd.merge_asof(trades, quotes, on="time", direction="backward", tolerance=pd.Timedelta("10s")))
```

### Stack, unstack and MultiIndex
```
s = df.groupby(["country", "status"])["total"].sum()
wide = s.unstack(fill_value=0)                          # inner index level to columns
print(wide)
print(wide.stack().head(3))                             # back to long
print(s.loc["UK"], s.xs("paid", level="status"), sep="\n")
print(s.reset_index().head(3))                          # MultiIndex to plain columns
```

### Explode lists and flatten JSON
```
rows = [{"id": 1, "user": {"name": "Ada", "plan": "pro"}, "tags": ["a", "b"]},
        {"id": 2, "user": {"name": "Bo", "plan": "free"}, "tags": []}]
flat = pd.json_normalize(rows)                           # nested keys become user.name, user.plan
print(flat)
print(flat.explode("tags"))                              # one row per list item
print(pd.DataFrame(rows).to_dict(orient="records")[0]["user"])
```

## Clean in depth

### Extract and split strings
```
codes = pd.Series(["INV-2026-0042", "INV-2025-0007", "bad"])
print(codes.str.extract(r"INV-(?P<year>\d{4})-(?P<num>\d+)"))
names = pd.Series(["Ada Lovelace", "Grace Brewster Hopper"])
print(names.str.split(" ", n=1, expand=True))
print(names.str.len(), names.str.replace(r"\s+", "_", regex=True), sep="\n")
```

### Conditions with np.select, cut and qcut
```
conds = [df["total"] >= 200, df["total"] >= 50, df["total"].isna()]
df["tier"] = np.select(conds, ["gold", "silver", "unknown"], default="bronze")
df["quartile"] = pd.qcut(df["total"], q=2, labels=["low half", "high half"])   # equal-sized buckets
df["clipped"] = df["total"].clip(upper=150)
print(df[["total", "tier", "quartile", "clipped"]])
```

### Parse messy numbers and dates
```
raw = pd.DataFrame({"amount": ["1,200.50", "n/a", "300"], "when": ["2026-03-14", "14/03/2026", "not a date"]})
raw["amount"] = pd.to_numeric(raw["amount"].str.replace(",", ""), errors="coerce")
raw["when_iso"] = pd.to_datetime(raw["when"], format="%Y-%m-%d", errors="coerce")
raw["when_uk"] = pd.to_datetime(raw["when"], format="%d/%m/%Y", errors="coerce")
raw["when"] = raw["when_iso"].fillna(raw["when_uk"])
print(raw[["amount", "when"]])
```

### Fill and interpolate
```
s = pd.Series([1.0, np.nan, np.nan, 4.0, np.nan])
print(pd.DataFrame({"ffill": s.ffill(), "bfill": s.bfill(), "interp": s.interpolate(), "mean": s.fillna(s.mean())}))
df["total_filled"] = df["total"].fillna(df.groupby("customer")["total"].transform("mean"))
print(df[["customer", "total", "total_filled"]])
```

## Time series in depth

### Time zones, shifting and differences
```
t = pd.Series(pd.to_datetime(["2026-03-29 00:30", "2026-03-29 01:30"])).dt.tz_localize("UTC")
print(t.dt.tz_convert("Europe/London"))
s = df.set_index("date")["total"].fillna(0)
print(pd.DataFrame({"total": s, "prev": s.shift(1), "diff": s.diff(), "pct": s.pct_change().round(2)}))
print(df["date"] + pd.offsets.MonthEnd(0), df["date"].dt.to_period("Q").astype(str).unique(), sep="\n")
```

### Resample: up, down and fill gaps
```
daily = df.set_index("date")["total"].resample("D").sum()      # missing days become 0
print(daily["2026-02-10":"2026-02-14"])
weekly = df.set_index("date").resample("W-MON")["total"].agg(["sum", "count"])
print(weekly.head())
print(df.set_index("date")["total"].asfreq("D").ffill().head(4))
```

### Rolling time windows and exponential smoothing
```
s = df.set_index("date")["total"].fillna(0).sort_index()
print(pd.DataFrame({
    "sum_30d": s.rolling("30D").sum(),          # by time, not row count
    "mean_3": s.rolling(3, min_periods=1).mean(),
    "ewm": s.ewm(span=3).mean().round(1),
    "expanding_max": s.expanding().max(),
}))
```

### Date ranges and business days
```
print(pd.date_range("2026-03-01", periods=4, freq="W-FRI"))
print(pd.bdate_range("2026-03-13", "2026-03-18"))
print(pd.Timestamp("2026-03-13") + pd.offsets.BDay(1))         # next business day: Monday
print(pd.period_range("2026-01", "2026-04", freq="M").astype(str).tolist())
```

## Performance and memory

### Check and shrink memory
```
big = pd.DataFrame({"status": np.random.choice(["paid", "pending", "refunded"], 100_000),
                    "n": np.random.randint(0, 100, 100_000)})
print(big.memory_usage(deep=True).sum() // 1024, "KB")
small = big.astype({"status": "category", "n": "int8"})
print(small.memory_usage(deep=True).sum() // 1024, "KB")
print(pd.to_numeric(big["n"], downcast="integer").dtype)
```

### Vectorise instead of looping
```
import time
big = pd.DataFrame({"a": np.arange(50_000), "b": np.arange(50_000) % 7})
t0 = time.perf_counter(); slow = big.apply(lambda r: r["a"] * 2 if r["b"] else 0, axis=1); t1 = time.perf_counter()
fast = np.where(big["b"] != 0, big["a"] * 2, 0); t2 = time.perf_counter()
print(f"apply {t1 - t0:.2f}s, vectorised {t2 - t1:.4f}s, same: {(slow.to_numpy() == fast).all()}")
for row in big.head(2).itertuples(index=False):      # if you must loop, itertuples beats iterrows
    print(row.a, row.b)
```

### Read big files
```norun
cols = ["id", "status", "total", "created_at"]
df = pd.read_csv("big.csv", usecols=cols, dtype={"status": "category"}, parse_dates=["created_at"])
df = pd.read_csv("big.csv", engine="pyarrow", dtype_backend="pyarrow")   # faster parser, Arrow types
for chunk in pd.read_csv("huge.csv", chunksize=500_000):                 # stream in pieces
    process(chunk)
df = pd.read_parquet("events.parquet", columns=cols, filters=[("status", "==", "paid")])
df.to_parquet("out.parquet", index=False, compression="zstd")
```

### Avoid the SettingWithCopy trap
Use .loc on the frame you mean to change, or .copy() a slice before changing it. pandas 3 makes copy-on-write the only behaviour.
```
paid = df[df["status"] == "paid"].copy()
paid["vat"] = paid["total"] * 0.2               # changes paid only
df.loc[df["status"] == "pending", "total"] = 0  # changes df in place
print(paid[["order_id", "vat"]], df.loc[df["status"] == "pending", ["order_id", "total"]], sep="\n")
```

## Input and output

### SQL databases
```
import sqlite3
con = sqlite3.connect(":memory:")
df.drop(columns=["date"]).to_sql("orders", con, index=False)
print(pd.read_sql("SELECT customer, SUM(total) AS spent FROM orders GROUP BY customer ORDER BY spent DESC", con))
print(pd.read_sql("SELECT * FROM orders WHERE country = ?", con, params=("UK",)).shape)
# other databases: pass a SQLAlchemy engine, e.g. create_engine("postgresql+psycopg://user:pw@host/db")
```

### Display and export
```
pd.set_option("display.max_columns", 50)
pd.set_option("display.width", 200)
pd.set_option("display.float_format", "{:,.2f}".format)
print(df.head(2))
print(df.head(2).to_json(orient="records", date_format="iso"))
print(df[["customer", "total"]].head(2).to_csv(index=False))
pd.reset_option("display.float_format")
```
