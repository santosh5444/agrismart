import json
import os
import threading
import uuid
import math
from datetime import datetime, timezone
from fastapi import APIRouter, Header
from pydantic import BaseModel
from typing import Optional, List

try:
    from ..db_helper import db_load, db_save
    from ..auth import decode_token
    from ..data_loader import (
        get_hub_price as _get_hub_price,
        get_procurement_price as _get_procurement_price,
        compute_consumer_hub_price as _compute_hub_price,
        get_district_coords as _get_district_coords,
    )
except ImportError:
    from db_helper import db_load, db_save
    from auth import decode_token
    from data_loader import (
        get_hub_price as _get_hub_price,
        get_procurement_price as _get_procurement_price,
        compute_consumer_hub_price as _compute_hub_price,
        get_district_coords as _get_district_coords,
    )

router = APIRouter(prefix="/api/farmer")

_db_lock = threading.Lock()

def _verify_farmer_auth(authorization: Optional[str], farmer_id: str = "", mobile: str = "") -> bool:
    if not authorization or not isinstance(authorization, str):
        return False
    try:
        token = authorization.replace("Bearer ", "").strip()
        if not token:
            return False
        decoded = decode_token(token)
        if not decoded:
            return False
        token_sub = str(decoded.get("sub", ""))
        token_mobile = str(decoded.get("mobile", ""))
        token_role = str(decoded.get("role", ""))
        if token_role != "farmer":
            return False
        if farmer_id and token_sub and token_sub != farmer_id:
            return False
        if mobile and token_mobile and token_mobile != mobile:
            return False
        return True
    except Exception:
        return False

def _verify_consumer_auth(authorization: Optional[str], user_id: str = "") -> Optional[str]:
    if not authorization or not isinstance(authorization, str):
        return None
    try:
        token = authorization.replace("Bearer ", "").strip()
        if not token:
            return None
        decoded = decode_token(token)
        if not decoded or str(decoded.get("role", "")) != "consumer":
            return None
        token_uid = str(decoded.get("sub", "")).strip()
        if not token_uid:
            return None
        req_uid = str(user_id or "").strip()
        if req_uid and req_uid != "guest" and req_uid != token_uid:
            return None
        return token_uid
    except Exception:
        return None

def _load_crops():
    crops = db_load("crops", [])
    modified = False
    for c in crops:
        if "id" not in c or not c["id"]:
            c["id"] = str(uuid.uuid4())
            modified = True
    if modified:
        db_save("crops", crops)
    return crops

def _save_crops(data):
    db_save("crops", data)

def _normalize(value):
    return str(value or "").strip()

def _matches_farmer(crop, farmer_id: str = "", mobile: str = ""):
    crop_farmer_id = _normalize(crop.get("farmer_id"))
    crop_mobile = _normalize(crop.get("mobile"))
    wanted_farmer_id = _normalize(farmer_id)
    wanted_mobile = _normalize(mobile)
    return (
        (wanted_farmer_id and crop_farmer_id == wanted_farmer_id) or
        (wanted_mobile and crop_mobile == wanted_mobile)
    )

class FarmerDetailsRequest(BaseModel):
    farmer_id: str
    name: Optional[str] = ""
    mobile: Optional[str] = ""
    district: str
    vegetable: str
    quantity: float
    price: float = 0.0
    unit: str = "kg"
    street: Optional[str] = ""
    city: Optional[str] = ""
    pincode: Optional[str] = ""
    lat: Optional[float] = None
    lon: Optional[float] = None

def _resolve_ai_farmer_rate(vegetable: str, district: str, fallback_price: float = 0.0) -> float:
    try:
        from .data_routes import get_ai_procurement_price
        ai_rate = get_ai_procurement_price(vegetable, district)
        if ai_rate is not None and ai_rate > 0:
            return float(ai_rate)
    except Exception:
        pass
    proc = _get_procurement_price(vegetable, district)
    if proc is not None and proc > 0:
        return float(proc)
    return float(fallback_price) if fallback_price and fallback_price > 0 else 0.0

@router.post("/details")
def submit_farmer_details(req: FarmerDetailsRequest, authorization: Optional[str] = Header(None)):
    effective_price = _resolve_ai_farmer_rate(req.vegetable, req.district, float(req.price or 0))
    if effective_price <= 0 or float(req.quantity or 0) <= 0 or not (req.vegetable or "").strip() or not (req.district or "").strip():
        return {"success": False, "message": "Invalid listing data. District, vegetable, and quantity must be positive."}

    if not _verify_farmer_auth(authorization, req.farmer_id, req.mobile or ""):
        return {"success": False, "message": "Unauthorized farmer session. Please sign out and sign in again."}

    with _db_lock:
        crops = _load_crops()
        entry = req.dict()
        entry["name"] = entry.get("name") or ""
        entry["mobile"] = entry.get("mobile") or ""
        entry["street"] = entry.get("street") or ""
        entry["city"] = entry.get("city") or ""
        entry["pincode"] = entry.get("pincode") or ""
        entry["price"] = effective_price
        entry["id"] = entry.get("id") or str(uuid.uuid4())
        
        # Auth lookup fallback
        if not entry.get("name") or not entry.get("mobile"):
            try:
                users = db_load("users", {"farmers": {}, "consumers": {}})
                for profile in users.get("farmers", {}).values():
                    if profile.get("id") == req.farmer_id:
                        if not entry.get("name"): entry["name"] = profile.get("name", "")
                        if not entry.get("mobile"): entry["mobile"] = profile.get("mobile", "")
                        break
            except Exception as e:
                print(f"[Farmer Routes] Auth lookup fallback error: {e}")

        crops.append(entry)
        _save_crops(crops)
        return {"success": True, "message": "Crop listed at AI Hub Rate", "entry": entry}

@router.put("/crops/{crop_id}")
def update_crop(crop_id: str, req: FarmerDetailsRequest, authorization: Optional[str] = Header(None)):
    if not _verify_farmer_auth(authorization, req.farmer_id, req.mobile or ""):
        return {"success": False, "message": "Unauthorized farmer operation"}

    effective_price = _resolve_ai_farmer_rate(req.vegetable, req.district, float(req.price or 0))
    if effective_price <= 0 or float(req.quantity or 0) <= 0:
        return {"success": False, "message": "Invalid listing data. Quantity and price must be positive."}

    with _db_lock:
        crops = _load_crops()
        for i, c in enumerate(crops):
            if c.get("id") == crop_id and _matches_farmer(c, req.farmer_id, req.mobile or ""):
                updated = req.dict()
                updated["name"] = updated.get("name") or c.get("name", "")
                updated["mobile"] = updated.get("mobile") or c.get("mobile", "")
                updated["street"] = updated.get("street") or c.get("street", "")
                updated["city"] = updated.get("city") or c.get("city", "")
                updated["pincode"] = updated.get("pincode") or c.get("pincode", "")
                updated["price"] = effective_price
                updated["id"] = crop_id
                updated["farmer_id"] = req.farmer_id
                crops[i] = updated
                _save_crops(crops)
                return {"success": True, "message": "Crop updated", "entry": updated}
        return {"success": False, "message": "Crop not found or unauthorized"}

@router.delete("/crops/{crop_id}")
def delete_crop(crop_id: str, farmer_id: str = "", mobile: str = "", authorization: Optional[str] = Header(None)):
    if not _verify_farmer_auth(authorization, farmer_id, mobile):
        return {"success": False, "message": "Unauthorized farmer operation"}

    with _db_lock:
        crops = _load_crops()
        filtered = [c for c in crops if not (c.get("id") == crop_id and _matches_farmer(c, farmer_id, mobile))]
        if len(crops) == len(filtered):
            return {"success": False, "message": "Crop not found or unauthorized"}
        _save_crops(filtered)
        return {"success": True, "message": "Crop deleted"}

@router.get("/crops")
def get_farmer_crops(farmer_id: str = "", mobile: str = "", authorization: Optional[str] = Header(None)):
    if not _verify_farmer_auth(authorization, farmer_id, mobile):
        return {"success": False, "message": "Unauthorized farmer access"}
    crops = _load_crops()
    farmer_crops = []
    for c in crops:
        if _matches_farmer(c, farmer_id, mobile):
            c_copy = dict(c)
            ai_rate = _resolve_ai_farmer_rate(c_copy.get("vegetable", ""), c_copy.get("district", ""), float(c_copy.get("price") or 0))
            if ai_rate > 0:
                c_copy["price"] = ai_rate
            farmer_crops.append(c_copy)
    return {"success": True, "crops": farmer_crops}

@router.get("/all-crops")
def get_all_crops(authorization: Optional[str] = Header(None)):
    token = (authorization or "").replace("Bearer ", "").strip()
    decoded = decode_token(token) if token else None
    if not decoded or decoded.get("role") != "admin":
        return {"success": False, "message": "Unauthorized access"}
    return {"success": True, "crops": _load_crops()}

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

def _load_orders():
    return db_load("orders", [])

def _save_orders(orders):
    db_save("orders", orders)

def _compute_order_status(items: list) -> str:
    statuses = [str(it.get("item_status", "pending")).lower() for it in items]
    if not statuses:
        return "pending"
    if all(s == "cancelled" for s in statuses):
        return "cancelled"
    if all(s == "delivered" for s in statuses):
        return "delivered"
    if all(s in ("dispatched", "delivered") for s in statuses):
        return "dispatched"
    if any(s in ("packing", "dispatched", "delivered") for s in statuses):
        return "packing"
    return "pending"

RIDER_POOL = [
    {"name": "Ravi Kumar", "vehicle": "AP-07-AG-4821", "rating": 4.9},
    {"name": "Suresh Babu", "vehicle": "AP-16-FR-2910", "rating": 4.8},
    {"name": "Venkatesh N.", "vehicle": "AP-31-DK-7342", "rating": 4.9},
    {"name": "Kiran Reddy", "vehicle": "AP-05-BL-1194", "rating": 4.7},
    {"name": "Mahesh P.", "vehicle": "AP-27-GR-6058", "rating": 4.8},
]

def _sanitize_order_for_consumer(order: dict) -> dict:
    clean_items = []
    for it in order.get("items", []):
        clean_items.append({
            "product_id": it.get("product_id"),
            "vegetable": it.get("vegetable"),
            "district": it.get("district"),
            "farmer_id": it.get("farmer_id"),
            "farmer_name": it.get("farmer_name", "Verified Farmer"),
            "quantity": it.get("quantity"),
            "price_per_kg": it.get("price_per_kg"),
            "line_total": it.get("line_total"),
            "item_status": it.get("item_status", "pending"),
        })
    return {
        "id": order.get("id"),
        "created_at": order.get("created_at"),
        "consumer_id": order.get("consumer_id"),
        "consumer_name": order.get("consumer_name"),
        "delivery_address": order.get("delivery_address"),
        "consumer_district": order.get("consumer_district"),
        "payment_method": order.get("payment_method"),
        "payment_status": order.get("payment_status"),
        "subtotal": order.get("subtotal"),
        "delivery_fee": order.get("delivery_fee"),
        "platform_fee": order.get("platform_fee"),
        "total_amount": order.get("total_amount"),
        "status": order.get("status", "pending"),
        "tracking": order.get("tracking"),
        "items": clean_items,
    }

class CheckoutItem(BaseModel):
    product_id: str
    farmer_id: str
    quantity: float
    price_per_kg: float
    vegetable: Optional[str] = ""
    district: Optional[str] = ""

class CheckoutRequest(BaseModel):
    user_id: Optional[str] = "guest"
    consumer_name: Optional[str] = "Customer"
    consumer_mobile: Optional[str] = ""
    delivery_address: Optional[str] = ""
    items: List[CheckoutItem]
    delivery_type: str = "home_delivery"
    payment_method: str = "cod"
    delivery_fee: float = 0.0
    platform_fee: float = 5.0
    consumer_lat: Optional[float] = None
    consumer_lon: Optional[float] = None
    consumer_district: Optional[str] = None

class OrderStatusUpdateRequest(BaseModel):
    farmer_id: str
    mobile: str = ""
    status: str

LOCAL_DELIVERY_RADIUS_KM = 20.0

def _resolve_checkout_allocations(req: CheckoutRequest, crops: list):
    """Resolve cart items into nearby farmer crop allocations (within 20km GPS or local district)."""
    crop_map = {str(c.get("id")): c for c in crops}
    available_qty = {str(c.get("id")): float(c.get("quantity", 0)) for c in crops}
    allocations = []

    req_dist = (req.consumer_district or "").strip()
    if req_dist.lower() == "all districts":
        req_dist = ""

    has_gps = req.consumer_lat is not None and req.consumer_lon is not None

    for item in req.items:
        qty_needed = float(item.quantity)
        if qty_needed <= 0:
            return None, "Item quantity must be positive"

        is_pool = (str(item.farmer_id) == "agrismart_pool") or str(item.product_id).startswith("pool::")
        if is_pool:
            target_veg = (item.vegetable or "").strip()
            target_dist = (item.district or "").strip()
            if str(item.product_id).startswith("pool::"):
                parts = str(item.product_id).split("::", 2)
                if len(parts) == 3:
                    if not target_dist:
                        target_dist = parts[1].strip()
                    if not target_veg:
                        target_veg = parts[2].strip()

            if not target_veg:
                return None, "Missing vegetable name for item"

            if not has_gps and req_dist and target_dist and req_dist.lower() != target_dist.lower():
                return None, f"Direct partner delivery only available within same area. {target_veg} is in {target_dist}."

            effective_dist = req_dist or target_dist
            candidates = []
            for c in crops:
                cid = str(c.get("id"))
                avail = available_qty.get(cid, 0.0)
                if avail <= 0:
                    continue
                if (c.get("vegetable") or "").strip().lower() != target_veg.lower():
                    continue

                c_dist_name = str(c.get("district") or "").strip()
                c_lat = c.get("lat")
                c_lon = c.get("lon")
                if c_lat is None or c_lon is None:
                    c_lat, c_lon = _get_district_coords(c_dist_name)

                dist_km = None
                if has_gps:
                    if c_lat is None or c_lon is None:
                        continue
                    dist_km = calculate_distance(req.consumer_lat, req.consumer_lon, c_lat, c_lon)
                    if dist_km is None or dist_km > LOCAL_DELIVERY_RADIUS_KM:
                        continue
                elif effective_dist and c_dist_name:
                    if effective_dist.lower() != c_dist_name.lower():
                        continue

                candidates.append((dist_km if dist_km is not None else 0.0, -avail, cid, c, avail))

            pool_avail = sum(cand[4] for cand in candidates)
            if pool_avail <= 0:
                return None, f"No local farmer stock available within {int(LOCAL_DELIVERY_RADIUS_KM)}km for {target_veg}"
            if pool_avail + 1e-9 < qty_needed:
                return None, f"Insufficient nearby stock for {target_veg} (only {round(pool_avail, 2)} kg available)"

            candidates.sort(key=lambda x: (round(x[0], 1), x[1], x[2]))
            local_dist = str(candidates[0][3].get("district") or target_dist or req_dist)
            total_val = sum(float(cand[3].get("price", item.price_per_kg)) * cand[4] for cand in candidates)
            equal_farmer_rate = _resolve_ai_farmer_rate(target_veg, local_dist, float(max(1.0, round(total_val / pool_avail))))
            consumer_unit_price = float(_compute_hub_price(equal_farmer_rate))

            remaining = qty_needed
            for _, _, cid, c, avail in candidates:
                if remaining <= 1e-9:
                    break
                take = min(avail, remaining)
                available_qty[cid] -= take
                remaining = round(remaining - take, 6)
                c_farmer_rate = _resolve_ai_farmer_rate(target_veg, str(c.get("district") or local_dist), equal_farmer_rate)
                allocations.append((c, round(take, 4), consumer_unit_price, c_farmer_rate))
        else:
            cid = str(item.product_id)
            c = crop_map.get(cid)
            if not c:
                return None, "Product not found"
            if str(c.get("farmer_id")) != str(item.farmer_id):
                return None, "Farmer mismatch"
            avail = available_qty.get(cid, 0.0)
            if avail + 1e-9 < qty_needed:
                return None, f"Insufficient stock for {c.get('vegetable', 'item')}"

            c_lat = c.get("lat")
            c_lon = c.get("lon")
            if c_lat is None or c_lon is None:
                c_lat, c_lon = _get_district_coords(c.get("district", ""))

            if has_gps and c_lat is not None and c_lon is not None:
                dist = calculate_distance(req.consumer_lat, req.consumer_lon, c_lat, c_lon)
                if dist is None or dist > LOCAL_DELIVERY_RADIUS_KM:
                    return None, f"Direct partner delivery is only available within {int(LOCAL_DELIVERY_RADIUS_KM)}km. {c.get('vegetable')} is {dist if dist is not None else 'too far'} km away."
            elif req_dist and c.get("district"):
                if req_dist.lower() != c.get("district").strip().lower():
                    return None, f"Delivery only available within same district. {c.get('vegetable')} is in {c.get('district')}."

            available_qty[cid] -= qty_needed
            farmer_unit_price = _resolve_ai_farmer_rate(c.get("vegetable", ""), c.get("district", ""), float(c.get("price") or item.price_per_kg))
            consumer_unit_price = float(_compute_hub_price(farmer_unit_price))
            allocations.append((c, qty_needed, consumer_unit_price, farmer_unit_price))

    return allocations, None

@router.post("/checkout/validate")
def checkout_validate(req: CheckoutRequest):
    if not req.items:
        return {"success": False, "message": "Cart is empty"}
    crops = _load_crops()
    _, err = _resolve_checkout_allocations(req, crops)
    if err:
        return {"success": False, "message": err}
    return {"success": True}

@router.post("/checkout/confirm")
def checkout_confirm(req: CheckoutRequest, authorization: Optional[str] = Header(None)):
    auth_uid = _verify_consumer_auth(authorization, req.user_id or "")
    if not auth_uid:
        return {"success": False, "message": "Unauthorized consumer session. Please sign in again."}
    if not req.items:
        return {"success": False, "message": "Cart is empty"}
    with _db_lock:
        crops = _load_crops()
        allocations, err = _resolve_checkout_allocations(req, crops)
        if err or not allocations:
            return {"success": False, "message": err or "Validation failed during confirmation"}

        order_items = []
        subtotal = 0.0
        total_farmer_payout = 0.0
        for c, take_qty, unit_price, farmer_unit_price in allocations:
            c["quantity"] = max(0.0, round(float(c.get("quantity", 0)) - take_qty, 4))
            line_total = round(unit_price * take_qty, 2)
            farmer_payout = round(farmer_unit_price * take_qty, 2)
            subtotal += line_total
            total_farmer_payout += farmer_payout
            order_items.append({
                "product_id": str(c.get("id")),
                "vegetable": c.get("vegetable", "Vegetable"),
                "district": c.get("district", ""),
                "farmer_id": str(c.get("farmer_id", "")),
                "mobile": str(c.get("mobile", "")),
                "farmer_name": c.get("name", "Verified Farmer"),
                "quantity": float(take_qty),
                "price_per_kg": unit_price,
                "line_total": line_total,
                "farmer_price_per_kg": farmer_unit_price,
                "farmer_payout": farmer_payout,
                "item_status": "pending",
            })

        first_crop = allocations[0][0]
        pickup_district = str(first_crop.get("district") or req.consumer_district or "Guntur")
        d_lat, d_lon = _get_district_coords(req.consumer_district or "")
        dest_lat = float(req.consumer_lat) if req.consumer_lat is not None else float(d_lat if d_lat is not None else (first_crop.get("lat") or 16.3067))
        dest_lon = float(req.consumer_lon) if req.consumer_lon is not None else float(d_lon if d_lon is not None else (first_crop.get("lon") or 80.4365))

        raw_hub_lat = first_crop.get("lat")
        raw_hub_lon = first_crop.get("lon")
        if raw_hub_lat is None or raw_hub_lon is None:
            raw_hub_lat, raw_hub_lon = _get_district_coords(pickup_district)
        hub_lat = float(raw_hub_lat) if raw_hub_lat is not None else dest_lat + 0.022
        hub_lon = float(raw_hub_lon) if raw_hub_lon is not None else dest_lon - 0.018
        if abs(hub_lat - dest_lat) < 0.005 and abs(hub_lon - dest_lon) < 0.005:
            hub_lat = dest_lat + 0.022
            hub_lon = dest_lon - 0.018

        subtotal = round(subtotal, 2)
        delivery_fee = 0.0 if subtotal >= 199 else 20.0
        platform_fee = 5.0
        total_amount = round(subtotal + delivery_fee + platform_fee, 2)
        hub_margin = round((subtotal - total_farmer_payout) + platform_fee, 2)

        pay_code = (req.payment_method or "cod").strip().lower()
        payment_method_label = "UPI (Instant)" if pay_code == "upi" else "Cash on Delivery"
        payment_status = "Paid via UPI" if pay_code == "upi" else "Pay on Delivery"

        order_uid = uuid.uuid4().hex[:6].upper()
        rider = RIDER_POOL[sum(ord(ch) for ch in order_uid) % len(RIDER_POOL)]

        order_record = {
            "id": f"ORD-{order_uid}",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "consumer_id": auth_uid,
            "consumer_name": req.consumer_name or "Customer",
            "consumer_mobile": req.consumer_mobile or "",
            "delivery_address": (req.delivery_address or "").strip() or (req.consumer_district or "Local District"),
            "consumer_district": req.consumer_district or "",
            "payment_method": payment_method_label,
            "payment_status": payment_status,
            "subtotal": subtotal,
            "delivery_fee": delivery_fee,
            "platform_fee": platform_fee,
            "total_amount": total_amount,
            "hub_margin": hub_margin,
            "status": "pending",
            "tracking": {
                "rider_name": rider["name"],
                "rider_vehicle": rider["vehicle"],
                "rider_rating": rider["rating"],
                "hub_lat": round(hub_lat, 5),
                "hub_lon": round(hub_lon, 5),
                "dest_lat": round(dest_lat, 5),
                "dest_lon": round(dest_lon, 5),
                "dispatched_at": None,
                "delivered_at": None,
            },
            "items": order_items,
        }

        _save_crops(crops)
        orders = _load_orders()
        orders.insert(0, order_record)
        _save_orders(orders)

    return {
        "success": True,
        "message": "Transaction complete",
        "order": _sanitize_order_for_consumer(order_record),
    }

@router.get("/orders")
def get_farmer_orders(farmer_id: str = "", mobile: str = "", authorization: Optional[str] = Header(None)):
    if not _verify_farmer_auth(authorization, farmer_id, mobile):
        return {"success": False, "message": "Unauthorized farmer access"}

    token_sub = ""
    if authorization and isinstance(authorization, str):
        decoded = decode_token(authorization.replace("Bearer ", "").strip())
        if decoded:
            token_sub = str(decoded.get("sub", ""))
    effective_farmer_id = _normalize(farmer_id) or token_sub

    orders = _load_orders()
    farmer_orders = []
    total_earnings = 0.0
    delivered_earned = 0.0
    pending_count = 0

    for o in orders:
        my_items = [it for it in o.get("items", []) if _matches_farmer(it, effective_farmer_id, mobile)]
        if not my_items:
            continue
        farmer_subtotal = round(sum(float(it.get("farmer_payout", it.get("line_total", 0))) for it in my_items), 2)
        farmer_status = _compute_order_status(my_items)
        if farmer_status != "cancelled":
            total_earnings += farmer_subtotal
            if farmer_status == "delivered":
                delivered_earned += farmer_subtotal
        if farmer_status in ("pending", "packing"):
            pending_count += 1
        farmer_orders.append({
            "id": o.get("id"),
            "created_at": o.get("created_at"),
            "consumer_name": o.get("consumer_name", "Customer"),
            "delivery_address": o.get("delivery_address", ""),
            "consumer_district": o.get("consumer_district", ""),
            "payment_method": o.get("payment_method", "Cash on Delivery"),
            "payment_status": o.get("payment_status", "Pay on Delivery"),
            "farmer_subtotal": farmer_subtotal,
            "status": farmer_status,
            "items": [
                {
                    "product_id": it.get("product_id"),
                    "vegetable": it.get("vegetable"),
                    "quantity": it.get("quantity"),
                    "price_per_kg": it.get("farmer_price_per_kg", it.get("price_per_kg")),
                    "line_total": it.get("farmer_payout", it.get("line_total")),
                    "item_status": it.get("item_status", "pending"),
                }
                for it in my_items
            ],
        })

    all_payouts = db_load("payouts", [])
    my_payouts = [
        p for p in all_payouts
        if effective_farmer_id and str(p.get("farmer_id", "")) == effective_farmer_id
    ]
    my_payouts.sort(key=lambda p: str(p.get("settled_at") or ""), reverse=True)
    settled_amount = round(sum(float(p.get("amount", 0) or 0) for p in my_payouts), 2)
    delivered_earned = round(delivered_earned, 2)
    balance_due = round(max(0.0, delivered_earned - settled_amount), 2)

    return {
        "success": True,
        "orders": farmer_orders,
        "payouts": my_payouts,
        "summary": {
            "total_orders": len(farmer_orders),
            "pending_count": pending_count,
            "total_earnings": round(total_earnings, 2),
            "delivered_earned": delivered_earned,
            "settled_amount": settled_amount,
            "balance_due": balance_due,
        },
    }

@router.put("/orders/{order_id}/status")
def update_farmer_order_status(order_id: str, req: OrderStatusUpdateRequest, authorization: Optional[str] = Header(None)):
    allowed = {"pending", "packing", "dispatched", "delivered"}
    next_status = req.status.strip().lower()
    if next_status not in allowed:
        return {"success": False, "message": "Invalid order status"}

    if not _verify_farmer_auth(authorization, req.farmer_id, req.mobile):
        return {"success": False, "message": "Unauthorized farmer operation"}

    with _db_lock:
        orders = _load_orders()
        target_order = None
        for o in orders:
            if o.get("id") == order_id:
                updated_any = False
                for it in o.get("items", []):
                    if _matches_farmer(it, req.farmer_id, req.mobile):
                        it["item_status"] = next_status
                        updated_any = True
                if updated_any:
                    o["status"] = _compute_order_status(o.get("items", []))
                    tracking = o.setdefault("tracking", {})
                    if next_status == "dispatched" and not tracking.get("dispatched_at"):
                        tracking["dispatched_at"] = datetime.now(timezone.utc).isoformat()
                    elif next_status == "delivered":
                        tracking["delivered_at"] = datetime.now(timezone.utc).isoformat()
                    target_order = o
                break

        if not target_order:
            return {"success": False, "message": "Order not found or unauthorized"}

        _save_orders(orders)

    return {"success": True, "message": f"Order marked as {next_status}", "status": next_status}

@router.get("/consumer-orders")
def get_consumer_orders(user_id: str = "", authorization: Optional[str] = Header(None)):
    auth_uid = _verify_consumer_auth(authorization, user_id)
    if not auth_uid:
        return {"success": False, "message": "Unauthorized consumer access"}

    orders = _load_orders()
    my_orders = [_sanitize_order_for_consumer(o) for o in orders if str(o.get("consumer_id", "")) == auth_uid]
    my_orders.sort(key=lambda o: str(o.get("created_at") or ""), reverse=True)
    return {"success": True, "orders": my_orders}

class ConsumerOrderCompleteRequest(BaseModel):
    user_id: Optional[str] = ""

@router.put("/consumer-orders/{order_id}/complete")
def complete_consumer_order(order_id: str, req: ConsumerOrderCompleteRequest, authorization: Optional[str] = Header(None)):
    auth_uid = _verify_consumer_auth(authorization, req.user_id or "")
    if not auth_uid:
        return {"success": False, "message": "Unauthorized consumer order update"}

    with _db_lock:
        orders = _load_orders()
        target = None
        now_iso = datetime.now(timezone.utc).isoformat()
        for o in orders:
            if o.get("id") == order_id:
                owner_id = str(o.get("consumer_id", ""))
                if owner_id != auth_uid:
                    return {"success": False, "message": "Unauthorized consumer order update"}
                for it in o.get("items", []):
                    it["item_status"] = "delivered"
                o["status"] = "delivered"
                if o.get("payment_status") == "Pay on Delivery":
                    o["payment_status"] = "Paid on Delivery"
                tracking = o.setdefault("tracking", {})
                if not tracking.get("dispatched_at"):
                    tracking["dispatched_at"] = now_iso
                tracking["delivered_at"] = now_iso
                target = o
                break

        if not target:
            return {"success": False, "message": "Order not found"}
        _save_orders(orders)
        return {"success": True, "order": _sanitize_order_for_consumer(target)}

@router.put("/consumer-orders/{order_id}/cancel")
def cancel_consumer_order(order_id: str, req: ConsumerOrderCompleteRequest, authorization: Optional[str] = Header(None)):
    auth_uid = _verify_consumer_auth(authorization, req.user_id or "")
    if not auth_uid:
        return {"success": False, "message": "Unauthorized consumer order cancellation"}

    with _db_lock:
        orders = _load_orders()
        crops = _load_crops()
        crop_map = {str(c.get("id")): c for c in crops}
        target = None
        now_iso = datetime.now(timezone.utc).isoformat()

        for o in orders:
            if o.get("id") == order_id:
                owner_id = str(o.get("consumer_id", ""))
                if owner_id != auth_uid:
                    return {"success": False, "message": "Unauthorized consumer order cancellation"}
                cur_status = str(o.get("status") or "pending").lower()
                if cur_status == "cancelled":
                    return {"success": False, "message": "Order is already cancelled"}
                if cur_status != "pending":
                    return {"success": False, "message": f"Cannot cancel order once it is {cur_status}."}

                for it in o.get("items", []):
                    it["item_status"] = "cancelled"
                    c = crop_map.get(str(it.get("product_id", "")))
                    if c is not None:
                        c["quantity"] = round(float(c.get("quantity", 0) or 0) + float(it.get("quantity", 0) or 0), 4)

                o["status"] = "cancelled"
                o["cancelled_at"] = now_iso
                if "UPI" in str(o.get("payment_status", "")):
                    o["payment_status"] = "Refund Initiated"
                else:
                    o["payment_status"] = "Cancelled"
                target = o
                break

        if not target:
            return {"success": False, "message": "Order not found"}
        _save_crops(crops)
        _save_orders(orders)
        return {"success": True, "order": _sanitize_order_for_consumer(target)}
