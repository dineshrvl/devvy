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
