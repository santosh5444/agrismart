import os
import hmac
from typing import Optional
from fastapi import APIRouter, Header
from pydantic import BaseModel

try:
    from ..db_helper import db_load
    from ..auth import create_token, decode_token, driver_signup, list_drivers, delete_driver, set_driver_status
except ImportError:
    from db_helper import db_load
    from auth import create_token, decode_token, driver_signup, list_drivers, delete_driver, set_driver_status

router = APIRouter(prefix="/api/admin")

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

    total_orders = len(orders)
    delivered_orders = 0
    active_orders = 0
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

        dist_name = str(o.get("consumer_district") or (o.get("items", [{}])[0].get("district") if o.get("items") else "") or "Unknown").strip() or "Unknown"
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

    farmer_settlements = [
        {
            "farmer_id": f["farmer_id"],
            "farmer_name": f["farmer_name"],
            "orders": len(f["order_ids"]),
            "kg_sold": round(f["kg_sold"], 1),
            "total_earned": round(f["total_earned"], 2),
            "delivered_earned": round(f["delivered_earned"], 2),
            "pending_earned": round(f["pending_earned"], 2),
        }
        for f in farmer_map.values()
    ]
    farmer_settlements.sort(key=lambda x: x["total_earned"], reverse=True)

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
    return {
        "success": True,
        "summary": {
            "total_orders": total_orders,
            "delivered_orders": delivered_orders,
            "active_orders": active_orders,
            "gross_sales": round(gross_sales, 2),
            "total_produce_subtotal": round(total_produce_subtotal, 2),
            "total_farmer_payout": round(total_farmer_payout, 2),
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
        },
        "farmer_settlements": farmer_settlements,
        "district_stats": district_stats,
        "recent_orders": recent_orders,
        "drivers": drivers,
    }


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
