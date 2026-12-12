import os
import re
import json
import math
import pandas as pd
from typing import Optional
from fastapi import APIRouter, Query, Header
from pydantic import BaseModel

try:
    from ..translation_utils import translate_from_english, translate_to_english
    from ..db_helper import db_load
    from ..data_loader import (
        get_hub_price as _get_hub_price,
        get_procurement_price as _get_procurement_price,
        compute_consumer_hub_price as _compute_hub_price,
        get_district_coords as _get_district_coords,
    )
    from .admin_routes import _verify_admin
except ImportError:
    from translation_utils import translate_from_english, translate_to_english
    from db_helper import db_load
    from data_loader import (
        get_hub_price as _get_hub_price,
        get_procurement_price as _get_procurement_price,
        compute_consumer_hub_price as _compute_hub_price,
        get_district_coords as _get_district_coords,
    )
    from routes.admin_routes import _verify_admin

router = APIRouter(prefix="/api")

# Internal state shared with other modules (usually injected from app.py)
_state = {}

def set_state(**kwargs):
    for k, v in kwargs.items():
        _state[k] = v
        if k.endswith("_fn"):
            _state[k[:-3]] = v


class VoiceRequest(BaseModel):
    text: str
    context_district: str = "Guntur"
    speech_lang: str = "en-IN"

_VOICE_VEG_ALIASES = {
    "Tomato": ["tomato", "tomatoes", "టమోటా", "టమాటా", "టమోటాలు", "टमाटर", "tamatar"],
    "Onion": ["onion", "onions", "ఉల్లిపాయ", "ఉల్లి", "ఉల్లిపాయలు", "प्याज", "pyaj", "pyaz"],
    "Potato": ["potato", "potatoes", "బంగాళాదుంప", "ఆలు", "आलू", "aloo", "alu"],
    "Green Chilli": ["green chilli", "chilli", "chillies", "పచ్చిమిర్చి", "మిర్చి", "हरी मिर्च", "mirch", "mirchi"],
    "Brinjal": ["brinjal", "eggplant", "వంకాయ", "వంకాయలు", "बैंगन", "baingan"],
    "Okra": ["okra", "lady finger", "ladies finger", "బెండకాయ", "బెండకాయలు", "भिंडी", "bhindi"],
    "Cabbage": ["cabbage", "క్యాబేజీ", "కోసు", "पत्ता गोभी", "patta gobhi"],
    "Cauliflower": ["cauliflower", "కాలీఫ్లవర్", "గోబీ", "फूलगोभी", "phool gobhi"],
    "Spinach": ["spinach", "పాలకూర", "पालक", "palak"],
    "Bottle Gourd": ["bottle gourd", "gourd", "సొరకాయ", "ఆనపకాయ", "लौकी", "lauki"],
    "Capsicum": ["capsicum", "bell pepper", "క్యాప్సికం", "शिमला मिर्च", "shimla mirch"],
    "Cucumber": ["cucumber", "దోసకాయ", "దోస", "खीरा", "kheera"],
    "Peas": ["peas", "బఠానీలు", "బఠానీ", "మటర్", "मटर", "matar"],
    "Beans": ["beans", "బీన్స్", "फलियां", "phaliyan"],
    "Radish": ["radish", "ముల్లంగి", "मूली", "mooli"],
    "Ginger": ["ginger", "అల్లం", "अदरक", "adrak"],
}

_VOICE_DIST_ALIASES = {
    "Visakhapatnam": ["visakhapatnam", "vizag", "విశాఖపట్నం", "వైజాగ్", "विशाखापत्तनम"],
    "Vijayawada": ["vijayawada", "విజయవాడ", "विजयवाड़ा"],
    "Guntur": ["guntur", "గుంటూరు", "गुंटूर"],
    "Chittoor": ["chittoor", "చిత్తూరు", "चित्तूर"],
    "Tirupati": ["tirupati", "తిరుపతి", "तिरुपति"],
    "Kurnool": ["kurnool", "కర్నూలు", "కర్నూల్", "कुरनूल"],
    "Anantapur": ["anantapur", "అనంతపురం", "अनंतपुर"],
    "Kadapa": ["kadapa", "కడప", "कडप्पा"],
    "Rajahmundry": ["rajahmundry", "రాజమండ్రి", "రాజమహేంద్రవరం", "राजमुंदरी"],
    "Eluru": ["eluru", "ఏలూరు", "एलुरु"],
    "Ongole": ["ongole", "ఒంగోలు", "ओंगोल"],
    "Nellore": ["nellore", "నెల్లూరు", "नेल्लोर"],
}

_VOICE_NUM_WORDS = {
    "ten": 10, "పది": 10, "दस": 10,
    "twenty": 20, "ఇరవై": 20, "బీస్": 20, "बीस": 20,
    "twenty five": 25, "పాతిక": 25, "పచ్చీస్": 25, "पच्चीस": 25,
    "thirty": 30, "ముప్పై": 30, "తీస్": 30, "तीस": 30,
    "forty": 40, "నలభై": 40, "చాలీస్": 40, "चालीस": 40,
    "fifty": 50, "యాభై": 50, "పచాస్": 50, "पचास": 50,
    "hundred": 100, "వంద": 100, "నూరు": 100, "సౌ": 100, "सौ": 100,
    "two hundred": 200, "రెండు వందలు": 200, "दो सौ": 200,
}

def _extract_voice_qty(raw_lower: str, en_lower: str) -> Optional[float]:
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:kg|kilo|kgs|kilograms|కేజీ|కేజీల|కిలో|కిలోల|किलो)?", raw_lower)
    if m:
        return float(m.group(1))
    m_en = re.search(r"(\d+(?:\.\d+)?)\s*(?:kg|kilo|kgs|kilograms)?", en_lower)
    if m_en:
        return float(m_en.group(1))
    for word, val in sorted(_VOICE_NUM_WORDS.items(), key=lambda x: -len(x[0])):
        if word in raw_lower or word in en_lower:
            return float(val)
    return None

def _match_voice_entity(raw_lower: str, en_lower: str, alias_map: dict):
    for canonical, aliases in alias_map.items():
        for a in aliases:
            if a in raw_lower or a in en_lower:
                return canonical
    return None

def _localize_voice_msg(msg_en: str, msg_te: str, msg_hi: str, speech_lang: str, detected_lang: str) -> str:
    sl = (speech_lang or "").lower()
    if sl.startswith("te") or detected_lang == "te":
        return msg_te
    if sl.startswith("hi") or detected_lang == "hi":
        return msg_hi
    return msg_en

def parse_voice_command(text: str, context_district: str, speech_lang: str = "en-IN"):
    """Multilingual voice parser supporting English, Telugu, and Hindi for farmers & buyers."""
    raw_text = (text or "").strip()
    raw_lower = raw_text.lower()

    detected_lang = "en"
    if any("\u0c00" <= ch <= "\u0c7f" for ch in raw_text):
        detected_lang = "te"
    elif any("\u0900" <= ch <= "\u097f" for ch in raw_text):
        detected_lang = "hi"

    en_text = raw_lower
    if any(ord(ch) > 127 for ch in raw_text):
        translated = translate_to_english(raw_text)
        if translated:
            en_text = translated.lower()

    matched_veg = _match_voice_entity(raw_lower, en_text, _VOICE_VEG_ALIASES)
    matched_dist = _match_voice_entity(raw_lower, en_text, _VOICE_DIST_ALIASES) or context_district or "Guntur"
    qty_val = _extract_voice_qty(raw_lower, en_text)

    is_price_query = any(w in raw_lower or w in en_text for w in ["price", "cost", "rate", "how much", "ధర", "రేటు", "ఎంత", "दाम", "भाव", "कितना", "predict", "future", "forecast"])
    is_nav_query = any(w in en_text for w in ["go to", "open", "visit", "navigate", "dashboard", "settings", "market"])
    is_cart_query = any(w in en_text for w in ["cart", "buy", "purchase", "order"])
    is_add_crop = any(w in raw_lower or w in en_text for w in ["add", "list", "sell", "harvest", "crop", "వేయండి", "అమ్ము", "జోడించు", "लिस्ट", "बेच", "जोड़", "डाल"])

    # 1. Prediction or Price Check
    if is_price_query and matched_veg:
        proc_p = _get_procurement_price(matched_veg, matched_dist) or 30.0
        hub_p = _get_hub_price(matched_veg, matched_dist) or _compute_hub_price(proc_p)
        if "predict" in en_text or "future" in en_text or "forecast" in en_text:
            speech = _localize_voice_msg(
                f"Opening forecast for {matched_veg} in {matched_dist}. Today's farmer rate is {int(proc_p)} rupees per kg.",
                f"{matched_dist} లో {matched_veg} ధర అంచనా చూపిస్తున్నాను. నేటి రైతు ధర కిలో {int(proc_p)} రూపాయలు.",
                f"{matched_dist} में {matched_veg} का दाम अनुमान खोल रहा हूँ। आज का किसान रेट {int(proc_p)} रुपये किलो है।",
                speech_lang, detected_lang
            )
            return {"intent": "predict", "data": {"vegetable": matched_veg, "district": matched_dist, "procurement_price": proc_p}, "speech": speech}
        speech = _localize_voice_msg(
            f"Today's equal farmer rate for {matched_veg} in {matched_dist} is {int(proc_p)} rupees per kg. Store price is {int(hub_p)} rupees per kg.",
            f"{matched_dist} లో నేటి {matched_veg} సమాన రైతు ధర కిలో {int(proc_p)} రూపాయలు.",
            f"{matched_dist} में आज {matched_veg} का समान किसान रेट {int(proc_p)} रुपये प्रति किलो है।",
            speech_lang, detected_lang
        )
        return {"intent": "get_price", "data": {"vegetable": matched_veg, "district": matched_dist, "price": proc_p, "hub_price": hub_p}, "speech": speech}

    # 2. Navigation
    if is_nav_query and not is_add_crop:
        mapping = {"home": "/", "dashboard": "/farmer/details", "details": "/farmer/details", "settings": "/settings", "profile": "/settings", "market": "/home"}
        target = "/farmer/details"
        page_label = "dashboard"
        for k, v in mapping.items():
            if k in en_text:
                target = v
                page_label = k
                break
        speech = _localize_voice_msg(
            f"Opening {page_label}.",
            f"{page_label} తెరుస్తున్నాను.",
            f"{page_label} खोल रहा हूँ।",
            speech_lang, detected_lang
        )
        return {"intent": "navigate", "data": {"path": target}, "speech": speech}

    # 3. Consumer Add to Cart
    if is_cart_query and matched_veg and not is_add_crop:
        speech = _localize_voice_msg(
            f"Opened market for {matched_veg}.",
            f"{matched_veg} మార్కెట్ తెరిచాను.",
            f"{matched_veg} मार्केट खोला गया है।",
            speech_lang, detected_lang
        )
        return {"intent": "add_to_cart", "data": {"vegetable": matched_veg}, "speech": speech}

    # 4. Farmer Add Crop (explicit verb OR mentions vegetable/quantity directly)
    if is_add_crop or matched_veg or (qty_val is not None and qty_val > 0):
        proc_p = _get_procurement_price(matched_veg, matched_dist) if matched_veg else None
        speech = _localize_voice_msg(
            f"Prepared {matched_veg or 'crop'} listing in {matched_dist}.",
            f"{matched_dist} లో పంట వివరాలు సిద్ధం చేశాను.",
            f"{matched_dist} के लिए फसल विवरण तैयार हैं।",
            speech_lang, detected_lang
        )
        return {
            "intent": "add_crop",
            "data": {
                "vegetable": matched_veg or "",
                "quantity": qty_val or 0,
                "district": matched_dist,
                "price": proc_p or 0,
            },
            "speech": speech,
        }

    # Fallback
    speech = _localize_voice_msg(
        "Say something like: Tomato 50 kg, or Price of onion in Guntur.",
        "దయచేసి ఇలా చెప్పండి: టమోటా 50 కేజీలు, లేదా గుంటూరులో ఉల్లిపాయ ధర.",
        "कृपया बोलें: टमाटर 50 किलो, या गुंटूर में प्याज का दाम।",
        speech_lang, detected_lang
    )
    return {"intent": "unknown", "speech": speech}

@router.post("/voice-command")
def api_voice_command(req: VoiceRequest):
    result = parse_voice_command(req.text, req.context_district, req.speech_lang)
    return {"success": True, **result}

@router.get("/model-info")
def get_model_info():
    try:
        from ..ml_model.train import INFO_PATH  # pyre-ignore[21]
    except ImportError:
        from ml_model.train import INFO_PATH  # pyre-ignore[21]
    if os.path.exists(INFO_PATH):
        with open(INFO_PATH, "r") as f:
            return {"success": True, "info": json.load(f)}
    return {"success": False, "message": "No model info available"}

class PredictRequest(BaseModel):
    vegetable: str
    district: str
    month: Optional[int] = None
    year: Optional[int] = None
    quantity: Optional[float] = 0

_prediction_cache = {}
_recommendations_cache = {}

def _get_price_override(vegetable: str, district: str = "") -> Optional[float]:
    veg_k = str(vegetable or "").strip().lower()
    dist_k = str(district or "").strip().lower()
    if not veg_k:
        return None
    overrides = db_load("price_overrides", {})
    if not isinstance(overrides, dict) or not overrides:
        return None
    if dist_k:
        exact = overrides.get(f"{veg_k}::{dist_k}")
        if isinstance(exact, dict) and float(exact.get("price") or 0) > 0:
            return float(exact["price"])
    statewide = overrides.get(f"{veg_k}::all")
    if isinstance(statewide, dict) and float(statewide.get("price") or 0) > 0:
        return float(statewide["price"])
    return None


def _compute_ai_procurement_price(vegetable: str, district: str, latest_price: float, pred_price: Optional[float]) -> float:
    base_latest = float(_get_procurement_price(vegetable, district) or max(1.0, round(latest_price)))
    if pred_price is not None and pred_price > 0:
        blended = round((base_latest + float(pred_price)) / 2.0)
        return float(max(1, blended))
    return float(max(1, round(base_latest)))


def get_ai_procurement_price(vegetable: str, district: str = "") -> Optional[float]:
    """Return consistent equal daily farmer pay rate anchored to Admin override, live market & ML prediction."""
    veg = str(vegetable or "").strip()
    dist = str(district or "").strip()
    if not veg:
        return None

    override_p = _get_price_override(veg, dist)
    if override_p is not None and override_p > 0:
        return override_p

    import datetime
    now = datetime.date.today()
    month = now.month
    year = now.year
    cache_key = (veg.lower(), dist.lower(), month, year)

    vegs_df = _state.get("vegs_df")
    base_latest = _get_procurement_price(veg, dist)
    latest_price = float(base_latest) if base_latest is not None else 35.0
    avg_yield, avg_area = 20.0, 2000.0

    if vegs_df is not None:
        mask = vegs_df["vegetable"].str.lower() == veg.lower()
        if dist:
            d_mask = mask & (vegs_df["district"].str.lower() == dist.lower())
            row = vegs_df[d_mask]
            if row.empty:
                row = vegs_df[mask]
        else:
            row = vegs_df[mask]
        if not row.empty:
            avg_yield = float(row["avg_yield"].iloc[0])
            avg_area = float(row["avg_area"].iloc[0])
            if "latest_price" in row.columns:
                latest_price = float(row["latest_price"].mean())
            elif "avg_price" in row.columns:
                latest_price = float(row["avg_price"].mean())

    pred_price = None
    if cache_key in _prediction_cache:
        pred_price = _prediction_cache[cache_key].get("predicted_price")
    else:
        model = _state.get("model")
        encoders = _state.get("encoders")
        predict_fn = _state.get("predict_price")
        if model is not None and encoders is not None and predict_fn is not None:
            try:
                pred_price = float(predict_fn(model, encoders, veg, dist or "Guntur", month, year, avg_yield, avg_area))
            except Exception:
                pred_price = None

    return _compute_ai_procurement_price(veg, dist, latest_price, pred_price)


@router.post("/predict-price")
def predict_price_api(req: PredictRequest):
    import datetime
    now = datetime.date.today()
    vegetable = req.vegetable
    district = req.district
    month = req.month if req.month is not None else now.month
    year = req.year if req.year is not None else now.year
    
    next_month = month + 1 if month < 12 else 1
    next_year = year if month < 12 else year + 1

    vegs_df = _state["vegs_df"]
    mask = (
        (vegs_df["vegetable"].str.lower() == vegetable.lower()) &
        (vegs_df["district"].str.lower() == district.lower())
    )
    row = vegs_df[mask]
    avg_yield = float(row["avg_yield"].iloc[0]) if not row.empty else 20.0
    avg_area = float(row["avg_area"].iloc[0]) if not row.empty else 2000.0
    latest_price = round(float(row["latest_price"].iloc[0]), 2) if (not row.empty and "latest_price" in row.columns) else round(float(row["avg_price"].iloc[0]), 2) if not row.empty else 35.0
    latest_date = str(row["latest_date"].iloc[0])[:10] if (not row.empty and "latest_date" in row.columns) else now.isoformat()

    override_p = _get_price_override(vegetable, district)
    cache_key = (vegetable.strip().lower(), district.strip().lower(), month, year)
    if cache_key in _prediction_cache:
        cached = _prediction_cache[cache_key]
        proc_price = float(override_p) if override_p is not None else _compute_ai_procurement_price(vegetable, district, latest_price, cached["predicted_price"])
        hub_price = float(_compute_hub_price(proc_price))
        return {
            "success": True,
            "predicted_price": cached["predicted_price"],
            "next_month_price": cached["next_month_price"],
            "latest_price": latest_price,
            "procurement_price": proc_price,
            "hub_price": hub_price,
            "override_active": override_p is not None,
            "as_of_date": latest_date,
            "vegetable": vegetable,
            "district": district,
        }

    model = _state.get("model")
    encoders = _state.get("encoders")
    if model is None or encoders is None:
        proc_price = float(override_p) if override_p is not None else _compute_ai_procurement_price(vegetable, district, latest_price, None)
        hub_price = float(_compute_hub_price(proc_price))
        return {
            "success": True,
            "predicted_price": latest_price,
            "next_month_price": latest_price,
            "latest_price": latest_price,
            "procurement_price": proc_price,
            "hub_price": hub_price,
            "override_active": override_p is not None,
            "as_of_date": latest_date,
            "vegetable": vegetable,
            "district": district,
        }

    price = _state["predict_price"](
        model, encoders, vegetable, district, month, year, avg_yield, avg_area
    )
    next_price = _state["predict_price"](
        model, encoders, vegetable, district, next_month, next_year, avg_yield, avg_area
    )
    _prediction_cache[cache_key] = {"predicted_price": price, "next_month_price": next_price}
    proc_price = float(override_p) if override_p is not None else _compute_ai_procurement_price(vegetable, district, latest_price, price)
    hub_price = float(_compute_hub_price(proc_price))
    return {
        "success": True,
        "predicted_price": price,
        "next_month_price": next_price,
        "latest_price": latest_price,
        "procurement_price": proc_price,
        "hub_price": hub_price,
        "override_active": override_p is not None,
        "as_of_date": latest_date,
        "vegetable": vegetable,
        "district": district,
    }

@router.get("/recommendations")
def get_recommendations(district: str = Query("Guntur")):
    import datetime
    current_month = datetime.datetime.now().month
    current_year = datetime.datetime.now().year
    
    cache_key = (district.strip().lower(), current_month, current_year)
    if cache_key in _recommendations_cache:
        return {"success": True, "recommendations": _recommendations_cache[cache_key]}

    recs = _state["get_recommendations"](district, top_n=8)
    model = _state.get("model")
    encoders = _state.get("encoders")

    result = []
    for r in recs:
        predicted_price = r.get("avg_price", 0)
        if model and encoders:
            try:
                predicted_price = _state["predict_price"](
                    model, encoders,
                    r["vegetable"], r["district"],
                    current_month, current_year,
                    r.get("avg_yield", 20), r.get("avg_area", 2000)
                )
            except Exception: pass
        result.append({
            "vegetable": str(r.get("vegetable") or "Unknown"),
            "district": str(r.get("district") or district),
            "lat": float(r.get("lat") or 0.0),
            "lon": float(r.get("lon") or 0.0),
            "avg_price": round(float(r.get("avg_price") or 0.0), 2),
            "predicted_price": round(float(predicted_price or 0.0), 2),
        })
    _recommendations_cache[cache_key] = result
    return {"success": True, "recommendations": result}

_district_cache = None
@router.get("/districts")
def get_districts():
    global _district_cache
    if _district_cache is not None:
        return _district_cache
    districts_df = _state["districts_df"]
    rows = districts_df[["district", "latitude", "longitude", "region"]].fillna("").to_dict("records")
    _district_cache = {"success": True, "districts": rows}
    return _district_cache

_veg_cache = None
@router.get("/vegetables-list")
def list_vegetables():
    global _veg_cache
    if _veg_cache is not None:
        return _veg_cache
    vegs = _state.get("VEGETABLES", [])
    vegs = [str(v) for v in vegs if v is not None]
    _veg_cache = {"success": True, "vegetables": vegs}
    return _veg_cache

@router.post("/train-model")
def trigger_training(authorization: Optional[str] = Header(None)):
    if not _verify_admin(authorization):
        return {"success": False, "message": "Unauthorized admin access"}
    try:
        from ..ml_model.train import train_model  # pyre-ignore[21]
    except ImportError:
        from ml_model.train import train_model  # pyre-ignore[21]
    prices_df = _state["prices_df"]
    production_df = _state["production_df"]
    model, encoders, mae = train_model(prices_df, production_df)
    _state["model"] = model
    _state["encoders"] = encoders
    _prediction_cache.clear()
    _recommendations_cache.clear()
    return {"success": True, "message": f"Model trained. MAE = ₹{mae:.2f}/kg"}

def calculate_distance(lat1, lon1, lat2, lon2):
    if lat1 is None or lon1 is None or lat2 is None or lon2 is None:
        return None
    try:
        lat1, lon1, lat2, lon2 = map(float, [lat1, lon1, lat2, lon2])
    except ValueError:
        return None
    R = 6371.0 # Radius of earth in km
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (math.sin(dlat / 2) ** 2 +
         math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) *
         math.sin(dlon / 2) ** 2)
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return round(R * c, 1)

@router.get("/vegetables")
def get_vegetables(
    name: Optional[str] = None,
    district: Optional[str] = None,
    lat: Optional[float] = None,
    lon: Optional[float] = None
):
    try:
        from .farmer_routes import _load_crops
    except ImportError:
        from routes.farmer_routes import _load_crops

    crops = _load_crops()
    req_dist = (district or "").strip()
    if req_dist.lower() == "all districts":
        req_dist = ""

    has_gps = lat is not None and lon is not None
    ref_lat, ref_lon = (float(lat), float(lon)) if has_gps else _get_district_coords(req_dist)
    has_ref_coords = ref_lat is not None and ref_lon is not None

    # Build district-level pools for every matching vegetable across all hubs
    all_pools = {}
    for c in crops:
        veg_name = str(c.get("vegetable", "")).strip()
        dist_name = str(c.get("district", "")).strip() or "Guntur"
        if not veg_name:
            continue

        if name and name.strip():
            if name.strip().lower() not in veg_name.lower():
                continue

        c_lat = c.get("lat")
        c_lon = c.get("lon")
        if c_lat is None or c_lon is None:
            c_lat, c_lon = _get_district_coords(dist_name)

        dist_km = calculate_distance(ref_lat, ref_lon, c_lat, c_lon) if (has_ref_coords and c_lat is not None and c_lon is not None) else None

        qty = max(0.0, float(c.get("quantity", 0.0) or 0.0))
        price = float(c.get("price", 0.0) or 0.0)
        group_key = (veg_name.lower(), dist_name.lower())

        if group_key not in all_pools:
            all_pools[group_key] = {
                "vegetable": veg_name,
                "district": dist_name,
                "farmer_ids": set(),
                "total_qty": 0.0,
                "weighted_sum": 0.0,
                "fallback_prices": [],
                "nearest_dist": dist_km if dist_km is not None else 9999.0,
                "lat": c_lat,
                "lon": c_lon,
            }

        p = all_pools[group_key]
        if qty > 0:
            if c.get("farmer_id"):
                p["farmer_ids"].add(str(c.get("farmer_id")))
            p["total_qty"] += qty
            p["weighted_sum"] += price * qty
        p["fallback_prices"].append(price)

        if dist_km is not None and dist_km < p["nearest_dist"]:
            p["nearest_dist"] = dist_km
            p["lat"] = c_lat
            p["lon"] = c_lon

    def _serialize_pool(p, is_remote_hub: bool):
        total_qty = round(p["total_qty"], 1)
        ai_proc = get_ai_procurement_price(p["vegetable"], p["district"])
        if ai_proc is not None:
            avg_price = float(_compute_hub_price(ai_proc))
        elif total_qty > 0:
            avg_price = float(_compute_hub_price(p["weighted_sum"] / total_qty))
        else:
            avg_price = float(_compute_hub_price(sum(p["fallback_prices"]) / max(1, len(p["fallback_prices"]))))
        farm_count = len(p["farmer_ids"])
        d_km = round(p["nearest_dist"], 1) if p["nearest_dist"] < 9990 else None
        return {
            "id": f"pool::{p['district']}::{p['vegetable']}",
            "is_pool": True,
            "is_remote_hub": is_remote_hub,
            "distance_km": d_km,
            "farmer_id": "agrismart_pool",
            "farmer_name": f"AgriSmart Hub ({farm_count} Local {'Farm' if farm_count == 1 else 'Farms'})",
            "farm_count": farm_count,
            "mobile": "Protected (Managed Delivery)",
            "vegetable": p["vegetable"],
            "district": p["district"],
            "lat": p["lat"],
            "lon": p["lon"],
            "avg_price": avg_price,
            "quantity": total_qty,
        }

    # Select best pool(s) per vegetable: local hub first, nearest stocked hub fallback if missing locally
    by_veg = {}
    for p in all_pools.values():
        by_veg.setdefault(p["vegetable"].lower(), []).append(p)

    filtered = []
    for veg_key, candidates in by_veg.items():
        if has_gps:
            # Prefer stocked pools; pick closest hub (local <=15km or nearest hub nationwide)
            stocked = [p for p in candidates if p["total_qty"] > 0]
            chosen = min(stocked, key=lambda x: x["nearest_dist"]) if stocked else min(candidates, key=lambda x: x["nearest_dist"])
            is_remote = chosen["nearest_dist"] > 15.0 if chosen["nearest_dist"] < 9990 else False
            filtered.append(_serialize_pool(chosen, is_remote))
        elif req_dist:
            local_matches = [p for p in candidates if req_dist.lower() in p["district"].lower() and p["total_qty"] > 0]
            if local_matches:
                for p in local_matches:
                    filtered.append(_serialize_pool(p, False))
            else:
                stocked = [p for p in candidates if p["total_qty"] > 0]
                if stocked:
                    chosen = min(stocked, key=lambda x: x["nearest_dist"])
                    filtered.append(_serialize_pool(chosen, chosen["district"].lower() != req_dist.lower()))
                else:
                    local_any = [p for p in candidates if req_dist.lower() in p["district"].lower()]
                    chosen = local_any[0] if local_any else candidates[0]
                    filtered.append(_serialize_pool(chosen, chosen["district"].lower() != req_dist.lower()))
        else:
            # All Districts view: show one best stocked hub per vegetable (closest if coords known, else highest stock)
            stocked = [p for p in candidates if p["total_qty"] > 0]
            if stocked:
                for p in stocked:
                    filtered.append(_serialize_pool(p, False))
            else:
                filtered.append(_serialize_pool(candidates[0], False))

    filtered.sort(
        key=lambda x: (
            0 if x["quantity"] > 0 else 1,
            1 if x["is_remote_hub"] else 0,
            x["distance_km"] if x["distance_km"] is not None else 9999.0,
            x["vegetable"],
            x["district"],
        )
    )
    return {"success": True, "results": filtered}


@router.get("/price-trends")
def get_price_trends(vegetable: str = Query("Tomato"), district: str = Query("Guntur")):
    import datetime
    prices_df = _state.get("prices_df")
    model = _state.get("model")
    encoders = _state.get("encoders")
    vegs_df = _state.get("vegs_df")

    if prices_df is None:
        return {"success": False, "message": "Price data unavailable"}

    veg_norm = vegetable.strip()
    dist_norm = district.strip()

    # Filter historical prices
    mask = (
        (prices_df["vegetable"].str.lower() == veg_norm.lower()) &
        (prices_df["district"].str.lower() == dist_norm.lower())
    )
    veg_prices = prices_df[mask].copy()

    if veg_prices.empty:
        veg_prices = prices_df[prices_df["vegetable"].str.lower() == veg_norm.lower()].copy()

    today = datetime.date.today()
    today_ts = pd.Timestamp(today)

    if "date_updated" in veg_prices.columns:
        veg_prices["date_dt"] = pd.to_datetime(veg_prices["date_updated"], errors="coerce")
        up_to_today = veg_prices[veg_prices["date_dt"] <= today_ts]
        if not up_to_today.empty:
            veg_prices = up_to_today
        veg_prices = veg_prices.sort_values("date_dt")
        hist_slice = veg_prices.drop_duplicates(subset=["date_updated"]).tail(30)
    else:
        hist_slice = veg_prices.tail(30)

    historical = []
    for _, row in hist_slice.iterrows():
        d_str = str(row.get("date_updated", ""))[:10]
        p_val = round(float(row.get("price_per_kg_inr", row.get("avg_price", 30.0))), 1)
        historical.append({"date": d_str, "price": p_val})

    if not historical:
        base_p = 35.0
        today = datetime.date.today()
        for i in range(30, 0, -1):
            d = today - datetime.timedelta(days=i)
            historical.append({"date": d.isoformat(), "price": round(base_p + (i % 5 - 2), 1)})

    current_price = historical[-1]["price"]

    avg_yield, avg_area = 20.0, 2000.0
    if vegs_df is not None:
        v_mask = (vegs_df["vegetable"].str.lower() == veg_norm.lower()) & (vegs_df["district"].str.lower() == dist_norm.lower())
        v_row = vegs_df[v_mask]
        if not v_row.empty:
            avg_yield = float(v_row["avg_yield"].iloc[0])
            avg_area = float(v_row["avg_area"].iloc[0])

    forecast = []
    today = datetime.date.today()
    target_date = today + datetime.timedelta(days=30)
    predict_fn = _state.get("predict_price")

    m_base = current_price
    if model and encoders and predict_fn:
        try:
            m_base = float(predict_fn(model, encoders, veg_norm, dist_norm, target_date.month, target_date.year, avg_yield, avg_area))
        except Exception:
            m_base = current_price

    for i in range(1, 31):
        f_date = today + datetime.timedelta(days=i)
        d_frac = i / 30.0
        day_of_year = f_date.timetuple().tm_yday
        seasonal_wave = math.sin(2 * math.pi * day_of_year / 365) * (m_base * 0.05)
        projected = (current_price * (1.0 - d_frac)) + (m_base * d_frac) + seasonal_wave
        forecast.append({"date": f_date.isoformat(), "price": round(max(5.0, projected), 1)})

    forecast_price_30d = forecast[-1]["price"]
    change_pct = round(((forecast_price_30d - current_price) / max(1.0, current_price)) * 100, 1)

    if change_pct > 3.0:
        trend = "rising"
        advisory = f"Prices for {veg_norm} in {dist_norm} are projected to rise by +{change_pct}% over the next 30 days due to seasonal demand. Favorable harvest window for farmers."
    elif change_pct < -3.0:
        trend = "falling"
        advisory = f"Prices for {veg_norm} in {dist_norm} are projected to ease by {change_pct}% over the next 30 days as harvest yields expand. Consumers can expect cheaper rates."
    else:
        trend = "stable"
        advisory = f"Prices for {veg_norm} in {dist_norm} are projected to remain steady near ₹{forecast_price_30d:.0f}/kg over the next month with consistent local arrivals."

    return {
        "success": True,
        "vegetable": veg_norm,
        "district": dist_norm,
        "current_price": current_price,
        "forecast_price_30d": forecast_price_30d,
        "change_pct": change_pct,
        "trend": trend,
        "advisory": advisory,
        "historical": historical,
        "forecast": forecast
    }
