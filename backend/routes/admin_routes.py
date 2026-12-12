import os
import hmac
import uuid
import threading
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Header
from pydantic import BaseModel

try:
    from ..db_helper import db_load, db_save
    from ..auth import create_token, decode_token, driver_signup, list_drivers, delete_driver, set_driver_status
except ImportError:
    from db_helper import db_load, db_save
    from auth import create_token, decode_token, driver_signup, list_drivers, delete_driver, set_driver_status

router = APIRouter(prefix="/api/admin")
_payout_lock = threading.Lock()
DRIVER_TRIP_FEE = 30.0

ADMIN_PASSKEY = os.environ.get("ADMIN_PASSKEY", "agrismart-admin-2026")


class AdminLoginRequest(BaseModel):
    passkey: str


def _verify_admin(authorization: Optional[str]) -> bool:
    if not authorization or not isinstance(authorization, str):
        return False
    token = authorization.replace("Bearer ", "").strip()
    decoded = decode_token(token)
    return bool(decoded and decoded.get("role") == "admin")


@router.post("/login")
def admin_login(req: AdminLoginRequest):
    supplied = (req.passkey or "").strip()
    expected = (os.environ.get("ADMIN_PASSKEY") or ADMIN_PASSKEY).strip()
    if not supplied or not hmac.compare_digest(supplied, expected):
        return {"success": False, "message": "Invalid Admin passkey"}
    token = create_token({"sub": "admin", "role": "admin"})
    return {"success": True, "token": token}


@router.get("/overview")
def admin_overview(authorization: Optional[str] = Header(None)):
    if not _verify_admin(authorization):
        return {"success": False, "message": "Unauthorized admin access"}

    orders = db_load("orders", [])
    crops = db_load("crops", [])
    users = db_load("users", {"farmers": {}, "consumers": {}})
    payouts = db_load("payouts", [])

    settled_by_farmer = {}
    for p in payouts:
        fid_p = str(p.get("farmer_id") or "")
        settled_by_farmer[fid_p] = settled_by_farmer.get(fid_p, 0.0) + float(p.get("amount", 0) or 0)

    total_orders = len(orders)
    delivered_orders = 0
    active_orders = 0
    cancelled_orders = 0
    gross_sales = 0.0
    total_produce_subtotal = 0.0
    total_farmer_payout = 0.0
    total_hub_margin = 0.0
    total_delivery_fees = 0.0
    total_platform_fees = 0.0
    total_kg_sold = 0.0

    farmer_map = {}
    district_map = {}
    recent_orders = []

    sorted_orders = sorted(orders, key=lambda o: str(o.get("created_at") or ""), reverse=True)

    for o in sorted_orders:
        status = str(o.get("status") or "pending").lower()
        dist_name = str(o.get("consumer_district") or (o.get("items", [{}])[0].get("district") if o.get("items") else "") or "Unknown").strip() or "Unknown"

        pickup_dist = str(o.get("hub_district") or (o.get("items", [{}])[0].get("district") if o.get("items") else "") or dist_name).strip()

        if status == "cancelled":
            cancelled_orders += 1
            item_parts = [f"{float(it.get('quantity', 0) or 0):g}kg {it.get('vegetable', 'Crop')}" for it in o.get("items", [])]
            if len(recent_orders) < 25:
                recent_orders.append({
                    "id": o.get("id"),
                    "created_at": o.get("created_at"),
                    "consumer_name": o.get("consumer_name", "Customer"),
                    "consumer_district": dist_name,
                    "pickup_district": pickup_dist,
                    "distance_km": o.get("distance_km"),
                    "status": "cancelled",
                    "payment_method": o.get("payment_method", "Cash on Delivery"),
                    "payment_status": o.get("payment_status", "Cancelled"),
                    "subtotal": 0.0,
                    "delivery_fee": 0.0,
                    "platform_fee": 0.0,
                    "total_amount": 0.0,
                    "farmer_payout": 0.0,
                    "hub_margin": 0.0,
                    "items_summary": ", ".join(item_parts),
                })
            continue

        if status == "delivered":
            delivered_orders += 1
        else:
            active_orders += 1

        subtotal = float(o.get("subtotal", 0) or 0)
        delivery_fee = float(o.get("delivery_fee", 0) or 0)
        platform_fee = float(o.get("platform_fee", 5.0) or 0)
        total_amount = float(o.get("total_amount", subtotal + delivery_fee + platform_fee) or 0)

        order_farmer_payout = 0.0
        order_kg = 0.0
        item_parts = []

        for it in o.get("items", []):
            qty = float(it.get("quantity", 0) or 0)
            f_payout = float(it.get("farmer_payout", it.get("line_total", 0)) or 0)
            order_farmer_payout += f_payout
            order_kg += qty
            item_parts.append(f"{qty:g}kg {it.get('vegetable', 'Crop')}")

            fid = str(it.get("farmer_id") or "unknown")
            fname = str(it.get("farmer_name") or "Farmer")
            it_status = str(it.get("item_status") or status).lower()
            if fid not in farmer_map:
                farmer_map[fid] = {
                    "farmer_id": fid,
                    "farmer_name": fname,
                    "order_ids": set(),
                    "kg_sold": 0.0,
                    "total_earned": 0.0,
                    "delivered_earned": 0.0,
                    "pending_earned": 0.0,
                }
            f_rec = farmer_map[fid]
            f_rec["order_ids"].add(str(o.get("id", "")))
            f_rec["kg_sold"] += qty
            f_rec["total_earned"] += f_payout
            if it_status == "delivered":
                f_rec["delivered_earned"] += f_payout
            else:
                f_rec["pending_earned"] += f_payout

        order_margin = float(
            o.get("hub_margin")
            if o.get("hub_margin") is not None
            else (subtotal - order_farmer_payout) + platform_fee
        )

        gross_sales += total_amount
        total_produce_subtotal += subtotal
        total_farmer_payout += order_farmer_payout
        total_hub_margin += order_margin
        total_delivery_fees += delivery_fee
        total_platform_fees += platform_fee
        total_kg_sold += order_kg

        if dist_name not in district_map:
            district_map[dist_name] = {
                "district": dist_name,
                "orders": 0,
                "kg_sold": 0.0,
                "gross_sales": 0.0,
                "hub_margin": 0.0,
            }
        d_rec = district_map[dist_name]
        d_rec["orders"] += 1
        d_rec["kg_sold"] += order_kg
        d_rec["gross_sales"] += total_amount
        d_rec["hub_margin"] += order_margin

        if len(recent_orders) < 25:
            recent_orders.append({
                "id": o.get("id"),
                "created_at": o.get("created_at"),
                "consumer_name": o.get("consumer_name", "Customer"),
                "consumer_district": dist_name,
                "pickup_district": pickup_dist,
                "distance_km": o.get("distance_km"),
                "status": status,
                "payment_method": o.get("payment_method", "Cash on Delivery"),
                "payment_status": o.get("payment_status", ""),
                "subtotal": round(subtotal, 2),
                "delivery_fee": round(delivery_fee, 2),
                "platform_fee": round(platform_fee, 2),
                "total_amount": round(total_amount, 2),
                "farmer_payout": round(order_farmer_payout, 2),
                "hub_margin": round(order_margin, 2),
                "items_summary": ", ".join(item_parts),
            })

    farmer_settlements = []
    total_settled_payout = 0.0
    total_balance_due = 0.0
    for f in farmer_map.values():
        deliv_e = round(f["delivered_earned"], 2)
        settled_amt = round(settled_by_farmer.get(f["farmer_id"], 0.0), 2)
        bal_due = max(0.0, round(deliv_e - settled_amt, 2))
        total_settled_payout += settled_amt
        total_balance_due += bal_due
        farmer_settlements.append({
            "farmer_id": f["farmer_id"],
            "farmer_name": f["farmer_name"],
            "orders": len(f["order_ids"]),
            "kg_sold": round(f["kg_sold"], 1),
            "total_earned": round(f["total_earned"], 2),
            "delivered_earned": deliv_e,
            "pending_earned": round(f["pending_earned"], 2),
            "settled_amount": settled_amt,
            "balance_due": bal_due,
        })
    farmer_settlements.sort(key=lambda x: (x["balance_due"], x["total_earned"]), reverse=True)

    district_stats = [
        {
            "district": d["district"],
            "orders": d["orders"],
            "kg_sold": round(d["kg_sold"], 1),
            "gross_sales": round(d["gross_sales"], 2),
            "hub_margin": round(d["hub_margin"], 2),
        }
        for d in district_map.values()
    ]
    district_stats.sort(key=lambda x: x["gross_sales"], reverse=True)

    total_stock_kg = round(sum(max(0.0, float(c.get("quantity", 0) or 0)) for c in crops), 1)
    active_batches = sum(1 for c in crops if float(c.get("quantity", 0) or 0) > 0)

    drivers = list_drivers()
    pending_drivers = sum(1 for d in drivers if d.get("status") == "pending")

    driver_trip_stats = {}
    for o in orders:
        st = str(o.get("status") or "pending").lower()
        if st == "cancelled":
            continue
        tr = o.get("tracking") or {}
        d_id = str(tr.get("driver_id") or "")
        if not d_id:
            continue
        bucket = driver_trip_stats.setdefault(d_id, {"delivered": 0, "active": 0, "cod": 0.0})
        if st == "delivered":
            bucket["delivered"] += 1
            if "cash" in str(o.get("payment_method") or "").lower():
                bucket["cod"] += float(o.get("total_amount", 0) or 0)
        else:
            bucket["active"] += 1

    driver_payouts = db_load("driver_payouts", [])
    driver_settled_map = {}
    for dp in driver_payouts:
        did = str(dp.get("driver_id") or "")
        if did:
            driver_settled_map[did] = round(driver_settled_map.get(did, 0.0) + float(dp.get("amount", 0) or 0), 2)

    total_driver_earned = 0.0
    total_driver_settled = 0.0
    total_driver_due = 0.0
    for d in drivers:
        did = str(d.get("id") or "")
        st_info = driver_trip_stats.get(did, {"delivered": 0, "active": 0, "cod": 0.0})
        earned_amt = round(st_info["delivered"] * DRIVER_TRIP_FEE, 2)
        settled_amt = round(driver_settled_map.get(did, 0.0), 2)
        due_amt = round(max(0.0, earned_amt - settled_amt), 2)
        d["delivered_trips"] = st_info["delivered"]
        d["active_trips"] = st_info["active"]
        d["cod_collected"] = round(st_info["cod"], 2)
        d["trip_rate"] = DRIVER_TRIP_FEE
        d["earned_amount"] = earned_amt
        d["settled_amount"] = settled_amt
        d["balance_due"] = due_amt
        total_driver_earned += earned_amt
        total_driver_settled += settled_amt
        total_driver_due += due_amt

    payout_history = sorted(payouts, key=lambda p: str(p.get("settled_at") or ""), reverse=True)[:30]
    driver_payout_history = sorted(driver_payouts, key=lambda p: str(p.get("settled_at") or ""), reverse=True)[:30]
    overrides_raw = db_load("price_overrides", {})
    price_overrides = sorted(
        (list(overrides_raw.values()) if isinstance(overrides_raw, dict) else []),
        key=lambda r: str(r.get("updated_at") or ""),
        reverse=True,
    )
    return {
        "success": True,
        "summary": {
            "total_orders": total_orders,
            "delivered_orders": delivered_orders,
            "active_orders": active_orders,
            "cancelled_orders": cancelled_orders,
            "gross_sales": round(gross_sales, 2),
            "total_produce_subtotal": round(total_produce_subtotal, 2),
            "total_farmer_payout": round(total_farmer_payout, 2),
            "total_settled_payout": round(total_settled_payout, 2),
            "total_balance_due": round(total_balance_due, 2),
            "total_hub_margin": round(total_hub_margin, 2),
            "total_delivery_fees": round(total_delivery_fees, 2),
            "total_platform_fees": round(total_platform_fees, 2),
            "total_kg_sold": round(total_kg_sold, 1),
            "total_stock_kg": total_stock_kg,
            "active_batches": active_batches,
            "registered_farmers": len(users.get("farmers", {})),
            "registered_consumers": len(users.get("consumers", {})),
            "registered_drivers": len(drivers),
            "pending_drivers": pending_drivers,
            "total_driver_earned": round(total_driver_earned, 2),
            "total_driver_settled": round(total_driver_settled, 2),
            "total_driver_due": round(total_driver_due, 2),
        },
        "farmer_settlements": farmer_settlements,
        "payout_history": payout_history,
        "driver_payout_history": driver_payout_history,
        "price_overrides": price_overrides,
        "district_stats": district_stats,
        "recent_orders": recent_orders,
        "drivers": drivers,
    }


class AdminPriceOverrideRequest(BaseModel):
    vegetable: str
    district: str = "All Districts"
    price: float
    note: str = ""


@router.post("/price-overrides")
def admin_set_price_override(req: AdminPriceOverrideRequest, authorization: Optional[str] = Header(None)):
    if not _verify_admin(authorization):
        return {"success": False, "message": "Unauthorized admin access"}
    veg = (req.vegetable or "").strip()
    dist = (req.district or "All Districts").strip() or "All Districts"
    amt = round(float(req.price or 0), 2)
    if not veg or amt <= 0:
        return {"success": False, "message": "Vegetable and positive ₹/kg rate are required"}

    dist_key = "all" if dist.lower() in ("all", "all districts") else dist.lower()
    key = f"{veg.lower()}::{dist_key}"
    with _payout_lock:
        overrides = db_load("price_overrides", {})
        if not isinstance(overrides, dict):
            overrides = {}
        record = {
            "key": key,
            "vegetable": veg,
            "district": "All Districts" if dist_key == "all" else dist,
            "price": amt,
            "note": (req.note or "").strip() or "Live Market Spike Adjustment",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        overrides[key] = record
        db_save("price_overrides", overrides)
        return {"success": True, "override": record}


@router.delete("/price-overrides/{override_key}")
def admin_delete_price_override(override_key: str, authorization: Optional[str] = Header(None)):
    if not _verify_admin(authorization):
        return {"success": False, "message": "Unauthorized admin access"}
    with _payout_lock:
        overrides = db_load("price_overrides", {})
        if not isinstance(overrides, dict) or override_key not in overrides:
            return {"success": False, "message": "Price override not found"}
        overrides.pop(override_key, None)
        db_save("price_overrides", overrides)
        return {"success": True}


class AdminSettlementRequest(BaseModel):
    farmer_id: str
    farmer_name: str = ""
    amount: float
    reference: str = ""


@router.post("/settlements")
def admin_record_settlement(req: AdminSettlementRequest, authorization: Optional[str] = Header(None)):
    if not _verify_admin(authorization):
        return {"success": False, "message": "Unauthorized admin access"}
    amt = round(float(req.amount or 0), 2)
    if amt <= 0 or not req.farmer_id:
        return {"success": False, "message": "Farmer ID and positive settlement amount are required"}

    with _payout_lock:
        payouts = db_load("payouts", [])
        record = {
            "id": f"PAY-{uuid.uuid4().hex[:6].upper()}",
            "farmer_id": str(req.farmer_id),
            "farmer_name": req.farmer_name or "Farmer",
            "amount": amt,
            "reference": (req.reference or "").strip() or "Bank/UPI Transfer",
            "settled_at": datetime.now(timezone.utc).isoformat(),
        }
        payouts.append(record)
        db_save("payouts", payouts)
        return {"success": True, "payout": record}


class AdminDriverSettlementRequest(BaseModel):
    driver_id: str
    driver_name: str = ""
    amount: float
    reference: str = ""


@router.post("/driver-settlements")
def admin_record_driver_settlement(req: AdminDriverSettlementRequest, authorization: Optional[str] = Header(None)):
    if not _verify_admin(authorization):
        return {"success": False, "message": "Unauthorized admin access"}
    amt = round(float(req.amount or 0), 2)
    if amt <= 0 or not req.driver_id:
        return {"success": False, "message": "Driver ID and positive settlement amount are required"}

    with _payout_lock:
        driver_payouts = db_load("driver_payouts", [])
        record = {
            "id": f"DPAY-{uuid.uuid4().hex[:6].upper()}",
            "driver_id": str(req.driver_id),
            "driver_name": req.driver_name or "Delivery Partner",
            "amount": amt,
            "reference": (req.reference or "").strip() or "Driver UPI/Cash Payout",
            "settled_at": datetime.now(timezone.utc).isoformat(),
        }
        driver_payouts.append(record)
        db_save("driver_payouts", driver_payouts)
        return {"success": True, "payout": record}


class AdminCreateDriverRequest(BaseModel):
    name: str
    mobile: str
    password: str
    vehicle: str = ""
    district: str = "Guntur"


class AdminDriverStatusRequest(BaseModel):
    status: str


@router.post("/drivers")
def admin_create_driver(req: AdminCreateDriverRequest, authorization: Optional[str] = Header(None)):
    if not _verify_admin(authorization):
        return {"success": False, "message": "Unauthorized admin access"}
    res = driver_signup(
        name=req.name,
        mobile=req.mobile,
        password=req.password,
        vehicle=req.vehicle,
        district=req.district,
        status="approved",
    )
    if "error" in res:
        return {"success": False, "message": res["error"]}
    return {"success": True, "driver": res}


@router.put("/drivers/{driver_id}/status")
def admin_update_driver_status(driver_id: str, req: AdminDriverStatusRequest, authorization: Optional[str] = Header(None)):
    if not _verify_admin(authorization):
        return {"success": False, "message": "Unauthorized admin access"}
    updated = set_driver_status(driver_id, req.status.strip().lower())
    if not updated:
        return {"success": False, "message": "Driver not found or invalid status"}
    return {"success": True, "driver": updated}


@router.delete("/drivers/{driver_id}")
def admin_remove_driver(driver_id: str, authorization: Optional[str] = Header(None)):
    if not _verify_admin(authorization):
        return {"success": False, "message": "Unauthorized admin access"}
    ok = delete_driver(driver_id)
    if not ok:
        return {"success": False, "message": "Driver not found"}
    return {"success": True}
