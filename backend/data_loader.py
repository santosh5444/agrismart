"""
data_loader.py — Loads and merges all 5 datasets used by the system.
"""
import os
from typing import Optional
import pandas as pd  # pyre-ignore[21]
import numpy as np  # pyre-ignore[21]

DATA_DIR = os.path.join(os.path.dirname(__file__), "data")
# Fallback: if backend/data/ doesn't exist, look one level up (repo root)
# This supports Render deploys where CSVs live at the repo root
if not os.path.isdir(DATA_DIR):
    DATA_DIR = os.path.dirname(os.path.dirname(__file__))


def _load():
    districts = pd.read_csv(os.path.join(DATA_DIR, "districts_dataset.csv"))
    prices = pd.read_csv(os.path.join(DATA_DIR, "prices_3year_dataset.csv"))
    production = pd.read_csv(os.path.join(DATA_DIR, "veg_production_dataset.csv"))
    soil = pd.read_csv(os.path.join(DATA_DIR, "soil_dataset.csv"))
    weather = pd.read_csv(os.path.join(DATA_DIR, "weather_dataset.csv"))
    farmers_path = os.path.join(DATA_DIR, "farmers.csv")
    farmers = pd.read_csv(farmers_path) if os.path.exists(farmers_path) else pd.DataFrame()
    return districts, prices, production, soil, weather, farmers


districts_df, prices_df, production_df, soil_df, weather_df, farmers_df = _load()

# Normalise column names to lowercase / strip spaces
for _df in (districts_df, prices_df, production_df, soil_df, weather_df):
    _df.columns = [c.strip().lower().replace(" ", "_") for c in _df.columns]

# Normalise farmers_df if not empty
if not farmers_df.empty:
    farmers_df.columns = [c.strip().lower().replace(" ", "_") for c in farmers_df.columns]
    # Merge farmers with districts to get district name and lat/lon
    farmers_df = farmers_df.merge(
        districts_df[["district_id", "district", "latitude", "longitude"]],
        on="district_id",
        how="left"
    )

# ── Detect price dataset join key ──────────────────────────────────────────
# The price CSV might use 'district_id' or 'district' (name).
# We always want both after the merge.
if "district" not in prices_df.columns and "district_id" in prices_df.columns:
    prices_df = prices_df.merge(
        districts_df[["district_id", "district", "latitude", "longitude"]],
        on="district_id",
        how="left",
    )
elif "district_id" not in prices_df.columns and "district" in prices_df.columns:
    prices_df = prices_df.merge(
        districts_df[["district_id", "district", "latitude", "longitude"]],
        on="district",
        how="left",
    )
else:
    # Both columns present – just ensure lat/lon are attached
    if "latitude" not in prices_df.columns:
        prices_df = prices_df.merge(
            districts_df[["district_id", "district", "latitude", "longitude"]],
            on=["district_id", "district"],
            how="left",
        )

# ── Merge production with districts ───────────────────────────────────────
production_df = production_df.merge(
    districts_df[["district_id", "district", "latitude", "longitude"]],
    on="district_id",
    how="left",
)

# ── Augment missing vegetables with synthetic historical data ──────────────
ALL_VEGETABLES_MAP = {
    "Tomato": 45.0,
    "Onion": 40.0,
    "Potato": 30.0,
    "Green Chilli": 55.0,
    "Brinjal": 30.0,
    "Okra": 40.0,
    "Cabbage": 25.0,
    "Cauliflower": 40.0,
    "Spinach": 25.0,
    "Bottle Gourd": 22.0,
    "Capsicum": 50.0,
    "Cucumber": 25.0,
    "Peas": 60.0,
    "Beans": 45.0,
    "Radish": 25.0,
    "Ginger": 100.0
}

existing_vegs = prices_df["vegetable"].unique()
missing_vegs = [v for v in ALL_VEGETABLES_MAP if v not in existing_vegs]

if missing_vegs:
    print(f"[DataLoader] Fast-augmenting prices and production for: {missing_vegs}")
    unique_dates = prices_df["date_updated"].unique()
    dates_dt = pd.to_datetime(unique_dates)
    months = dates_dt.month.to_numpy()
    years = dates_dt.year.to_numpy()
    unique_districts = districts_df.to_dict("records")
    
    all_synth_records = []
    np.random.seed(42)
    n_dates = len(unique_dates)
    
    for veg in missing_vegs:
        base_price = ALL_VEGETABLES_MAP[veg]
        seasonal_effect = np.sin(2 * np.pi * months / 12) * (base_price * 0.15)
        trend_effect = (years - 2023) * (base_price * 0.04)
        
        for dist in unique_districts:
            dist_effect = (dist["district_id"] - 6.5) * (base_price * 0.02)
            noise = np.random.normal(0, base_price * 0.05, size=n_dates)
            prices = np.clip(base_price + seasonal_effect + trend_effect + dist_effect + noise, base_price * 0.4, base_price * 2.0).round(2)
            
            df_temp = pd.DataFrame({
                "district_id": dist["district_id"],
                "district": dist["district"],
                "latitude": dist["latitude"],
                "longitude": dist["longitude"],
                "vegetable": veg,
                "date_updated": unique_dates,
                "price_per_kg_inr": prices
            })
            all_synth_records.append(df_temp)
            
    if all_synth_records:
        prices_df = pd.concat([prices_df] + all_synth_records, ignore_index=True)

    synth_prod = []
    for veg in missing_vegs:
        for dist in unique_districts:
            avg_yield = np.random.uniform(12.0, 28.0)
            avg_area = np.random.uniform(800.0, 4500.0)
            for year in [2023, 2024, 2025]:
                synth_prod.append({
                    "district_id": dist["district_id"],
                    "district": dist["district"],
                    "latitude": dist["latitude"],
                    "longitude": dist["longitude"],
                    "vegetable": veg,
                    "yield_tons_per_hectare": round(avg_yield + np.random.normal(0, 1.5), 2),
                    "area_hectares": round(avg_area + np.random.normal(0, 100), 1),
                    "production_tons": round(avg_yield * avg_area, 1),
                    "year": year
                })
    if synth_prod:
        production_df = pd.concat([production_df, pd.DataFrame(synth_prod)], ignore_index=True)


# ── Build an enriched vegetable-location table ─────────────────────────────
# Compute from latest market records up to today (not stale multi-year averages)
import datetime as _dt

prices_df["date_dt"] = pd.to_datetime(prices_df["date_updated"], errors="coerce")

def get_prices_up_to_today(df=None):
    src = prices_df if df is None else df
    if "date_dt" not in src.columns:
        return src
    today_ts = pd.Timestamp(_dt.date.today())
    up_to_today = src[src["date_dt"] <= today_ts]
    return up_to_today if not up_to_today.empty else src

_current_prices_df = get_prices_up_to_today(prices_df).sort_values("date_dt")
_recent_30_df = _current_prices_df.groupby(["vegetable", "district"], as_index=False).tail(30)
_latest_day_df = (
    _current_prices_df.groupby(["vegetable", "district"], as_index=False)
    .tail(1)[["vegetable", "district", "price_per_kg_inr", "date_updated"]]
    .rename(columns={"price_per_kg_inr": "latest_price", "date_updated": "latest_date"})
)

price_agg = (
    _recent_30_df.groupby(["vegetable", "district"])
    .agg(avg_price=("price_per_kg_inr", "mean"), lat=("latitude", "first"), lon=("longitude", "first"))
    .reset_index()
    .merge(_latest_day_df, on=["vegetable", "district"], how="left")
)

def get_latest_price(vegetable: str, district: str = ""):
    """Return (latest_price, latest_date_str) up to today for a vegetable/district."""
    mask = vegs_df["vegetable"].str.lower() == str(vegetable).strip().lower()
    if district:
        d_mask = mask & (vegs_df["district"].str.lower() == str(district).strip().lower())
        row = vegs_df[d_mask]
        if not row.empty:
            return round(float(row["latest_price"].iloc[0]), 2), str(row["latest_date"].iloc[0])[:10]
    rows = vegs_df[mask]
    if not rows.empty:
        return round(float(rows["latest_price"].mean()), 2), str(rows["latest_date"].iloc[0])[:10]
    return None, None

prod_agg = (
    production_df.groupby(["vegetable", "district"])
    .agg(
        avg_yield=("yield_tons_per_hectare", "mean"),
        avg_area=("area_hectares", "mean"),
    )
    .reset_index()
)

vegs_df = price_agg.merge(prod_agg, on=["vegetable", "district"], how="left")

_PROCUREMENT_PRICE_MAP = {}
_VEG_PROCUREMENT_FALLBACK = {}

def compute_consumer_hub_price(procurement_price: float) -> float:
    """Apply AgriSmart mediator retail margin (+12%, min ₹3/kg) cleanly rounded to whole rupees."""
    base = max(1, round(float(procurement_price)))
    margin = max(3, round(base * 0.12))
    return float(base + margin)

if not vegs_df.empty and "latest_price" in vegs_df.columns:
    for _, _row in vegs_df.iterrows():
        _v = str(_row["vegetable"]).strip().lower()
        _d = str(_row["district"]).strip().lower()
        _lp = _row["latest_price"]
        if pd.notna(_lp):
            _PROCUREMENT_PRICE_MAP[(_v, _d)] = float(max(1, round(float(_lp))))
    for _v, _grp in vegs_df.groupby(vegs_df["vegetable"].str.strip().str.lower()):
        _mean_p = _grp["latest_price"].mean()
        if pd.notna(_mean_p):
            _VEG_PROCUREMENT_FALLBACK[_v] = float(max(1, round(float(_mean_p))))

def get_procurement_price(vegetable: str, district: str = "") -> Optional[float]:
    """Return fixed equal daily farmer procurement rate anchored to latest market data."""
    v = str(vegetable or "").strip().lower()
    d = str(district or "").strip().lower()
    if not v:
        return None
    if d and (v, d) in _PROCUREMENT_PRICE_MAP:
        return _PROCUREMENT_PRICE_MAP[(v, d)]
    return _VEG_PROCUREMENT_FALLBACK.get(v)

def get_hub_price(vegetable: str, district: str = "") -> Optional[float]:
    """Return fixed daily consumer AgriSmart Hub retail price (procurement rate + hub margin)."""
    proc_p = get_procurement_price(vegetable, district)
    if proc_p is None:
        return None
    return compute_consumer_hub_price(proc_p)

# ── District lookup (name → lat/lon) ──────────────────────────────────────
district_lookup = (
    districts_df.set_index("district")[["latitude", "longitude"]].to_dict("index")
)
_DISTRICT_COORDS_LOWER = {
    str(k).strip().lower(): (float(v["latitude"]), float(v["longitude"]))
    for k, v in district_lookup.items()
    if pd.notna(v.get("latitude")) and pd.notna(v.get("longitude"))
}

def get_district_coords(district: str = "") -> tuple[Optional[float], Optional[float]]:
    d = str(district or "").strip().lower()
    if not d:
        return None, None
    if d in _DISTRICT_COORDS_LOWER:
        return _DISTRICT_COORDS_LOWER[d]
    for key, coords in _DISTRICT_COORDS_LOWER.items():
        if key in d or d in key:
            return coords
    return None, None

def compute_delivery_fee(subtotal: float, distance_km: Optional[float] = None) -> float:
    """Distance-tiered hub delivery pricing supporting local & inter-district orders."""
    sub = float(subtotal or 0)
    if distance_km is None or distance_km <= 15.0:
        return 0.0 if sub >= 199 else 20.0
    if distance_km <= 60.0:
        return 20.0 if sub >= 299 else 40.0
    return 30.0 if sub >= 499 else 60.0

VEGETABLES = sorted(prices_df["vegetable"].dropna().unique().tolist())
DISTRICTS = sorted(districts_df["district"].dropna().unique().tolist())


def get_vegetable_locations(name: str):
    """Return location rows for a vegetable (case-insensitive partial match)."""
    mask = vegs_df["vegetable"].str.lower().str.contains(name.lower(), na=False)
    rows = vegs_df[mask].copy()
    rows["avg_price"] = rows["avg_price"].round(2)
    return rows.to_dict("records")


def get_recommendations(district: str, top_n: int = 8):
    """
    Return top vegetables by suitability (Yield) and Price.
    Now considers the current season based on the month.
    """
    import datetime
    month = datetime.datetime.now().month
    
    # Map month to season
    if 6 <= month <= 10:
        season = "Kharif"
    elif month >= 11 or month <= 2:
        season = "Rabi"
    else:
        season = "Zaid"

    # Filter district
    mask = vegs_df["district"].str.lower() == district.lower()
    subset = vegs_df[mask].copy()
    if subset.empty:
        subset = vegs_df.copy()

    # Weather scoring (Simplified: we look for vegetables with high yield in this district)
    # In a real model, we'd use weather_df to find matching climates.
    # Here, we'll just prioritize vegetables with avg_yield > median.
    yield_median = subset["avg_yield"].median() or 1.0
    subset["score"] = subset["avg_yield"] / yield_median
    
    # Penalize price (lower price is better)
    price_mean = subset["avg_price"].mean() or 1.0
    subset["score"] = subset["score"] * (price_mean / (subset["avg_price"] + 1))
    
    # Sort by the composite score
    subset = subset.sort_values("score", ascending=False).head(top_n)
    
    # Attach weather/season info for the frontend
    results = subset.to_dict("records")
    for r in results:
        r["season"] = season
        
    return results


def get_all_veg_locations():
    """Return all vegetable-district location rows for map initialisation."""
    return vegs_df.dropna(subset=["lat", "lon"]).to_dict("records")


def get_farmers_by_vegetable(vegetable: str = "", district: str = "") -> list:
    """Return farmers from the CSV dataset that match the given vegetable/district filters."""
    if farmers_df.empty:
        return []
    
    result = farmers_df.copy()
    if vegetable:
        result = result[result["vegetables_grown"].str.lower().str.contains(vegetable.lower(), na=False)]
    if district:
        result = result[result["district"].str.lower().str.contains(district.lower(), na=False)]
    
    rows = []
    for _, row in result.iterrows():
        rows.append({
            "farmer_name": str(row.get("name", "")),
            "mobile": str(row.get("phone", "N/A")),
            "whatsapp": str(row.get("whatsapp", "")),
            "email": str(row.get("email", "")),
            "vegetable": str(row.get("vegetables_grown", "")),
            "district": str(row.get("district", "")),
            "lat": float(row.get("latitude", 16.0)),
            "lon": float(row.get("longitude", 80.0)),
            "land_acres": float(row.get("land_acres", 0)),
            "avg_price": 0,
            "type": "CSV Farmer",
            "source": "farmers_dataset"
        })
    return rows

