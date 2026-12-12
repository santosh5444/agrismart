import math
import threading
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Header
from pydantic import BaseModel

try:
    from ..db_helper import db_load, db_save
    from ..auth import driver_signup, driver_login, decode_token, is_driver_approved
    from ..data_loader import get_district_coords
except ImportError:
    from db_helper import db_load, db_save
    from auth import driver_signup, driver_login, decode_token, is_driver_approved
    from data_loader import get_district_coords

router = APIRouter(prefix="/api/driver")

_driver_lock = threading.Lock()
DRIVER_TRIP_FEE = 30.0


def _haversine_km(lat1, lon1, lat2, lon2) -> Optional[float]:
    if lat1 is None or lon1 is None or lat2 is None or lon2 is None:
        return None
    try:
        la1, lo1, la2, lo2 = map(float, (lat1, lon1, lat2, lon2))
    except (TypeError, ValueError):
        return None
    r = 6371.0
    dlat = math.radians(la2 - la1)
    dlon = math.radians(lo2 - lo1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(la1)) * math.cos(math.radians(la2)) * math.sin(dlon / 2) ** 2
    return round(r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 1)


class DriverSignupRequest(BaseModel):
    name: str
    mobile: str
    password: str
    vehicle: str = ""
    district: str = "Guntur"
    email: str = ""


class DriverLoginRequest(BaseModel):
    identifier: str
    password: str


class DriverLocationRequest(BaseModel):
    lat: float
    lon: float


class DriverClaimRequest(BaseModel):
    lat: Optional[float] = None
    lon: Optional[float] = None


def _verify_driver(authorization: Optional[str]) -> Optional[dict]:
    if not authorization or not isinstance(authorization, str):
        return None
    token = authorization.replace("Bearer ", "").strip()
    decoded = decode_token(token)
    if decoded and decoded.get("role") == "driver" and is_driver_approved(str(decoded.get("sub", ""))):
        return decoded
    return None


@router.post("/signup")
def api_driver_signup(req: DriverSignupRequest):
    res = driver_signup(
        name=req.name,
        mobile=req.mobile,
        password=req.password,
        vehicle=req.vehicle,
        district=req.district,
        email=req.email,
        status="pending",
    )
    if "error" in res:
        return {"success": False, "message": res["error"]}
    return {
        "success": True,
        "message": "Driver registration submitted! Waiting for AgriSmart Hub Admin approval.",
        **res,
    }


@router.post("/login")
def api_driver_login(req: DriverLoginRequest):
    res = driver_login(req.identifier, req.password)
    if "error" in res:
        return {"success": False, "message": res["error"]}
    return {"success": True, **res}


@router.get("/orders")
def get_driver_orders(
    lat: Optional[float] = None,
    lon: Optional[float] = None,
    authorization: Optional[str] = Header(None),
):
    driver = _verify_driver(authorization)
    if not driver:
        return {"success": False, "message": "Unauthorized driver access"}

    driver_id = str(driver.get("sub", ""))
    driver_district = str(driver.get("district") or "").strip()
    d_lat, d_lon = (float(lat), float(lon)) if (lat is not None and lon is not None) else get_district_coords(driver_district)

    orders = db_load("orders", [])
    sorted_orders = sorted(orders, key=lambda o: str(o.get("created_at") or ""), reverse=True)

    driver_orders = []
    delivered_trips = 0
    active_trips = 0
    cod_collected = 0.0
    for o in sorted_orders:
        tracking = o.get("tracking") or {}
        assigned_id = str(tracking.get("driver_id") or "")
        status = str(o.get("status") or "pending").lower()

        if assigned_id == driver_id and status != "cancelled":
            if status == "delivered":
                delivered_trips += 1
                if "cash" in str(o.get("payment_method") or "").lower():
                    cod_collected += float(o.get("total_amount", 0) or 0)
            else:
                active_trips += 1

        # Drivers see trips they claimed, OR unassigned active orders near their location / area
        if assigned_id and assigned_id != driver_id:
            continue
        if not assigned_id and status in ("delivered", "cancelled"):
            continue

        items = o.get("items") or []
        item_parts = [f"{float(it.get('quantity', 0) or 0):g}kg {it.get('vegetable', 'Crop')}" for it in items]
        pickup_districts = sorted({str(it.get("district") or "").strip() for it in items if it.get("district")})
        primary_area = str((pickup_districts[0] if pickup_districts else "") or o.get("consumer_district") or "").strip()

        pickup_lat = tracking.get("hub_lat")
        pickup_lon = tracking.get("hub_lon")
        if pickup_lat is None or pickup_lon is None:
            pickup_lat, pickup_lon = get_district_coords(primary_area)
        pickup_km = _haversine_km(d_lat, d_lon, pickup_lat, pickup_lon)
        drop_km = _haversine_km(d_lat, d_lon, tracking.get("dest_lat"), tracking.get("dest_lon"))

        if not assigned_id:
            area_matches = bool(
                driver_district and (
                    primary_area.lower() == driver_district.lower()
                    or str(o.get("consumer_district") or "").strip().lower() == driver_district.lower()
                    or any(pd.lower() == driver_district.lower() for pd in pickup_districts)
                )
            )
            gps_nearby = (
                lat is not None and lon is not None and (
                    (pickup_km is not None and pickup_km <= 25.0)
                    or (drop_km is not None and drop_km <= 25.0)
                )
            )
            if (lat is not None and lon is not None):
                if not gps_nearby and not area_matches:
                    continue
            elif driver_district and not area_matches:
                continue

        driver_orders.append({
            "id": o.get("id"),
            "created_at": o.get("created_at"),
            "status": status,
            "consumer_name": o.get("consumer_name", "Customer"),
            "consumer_mobile": o.get("consumer_mobile", ""),
            "delivery_address": o.get("delivery_address", ""),
            "consumer_district": o.get("consumer_district", ""),
            "payment_method": o.get("payment_method", "Cash on Delivery"),
            "payment_status": o.get("payment_status", "Pay on Delivery"),
            "total_amount": o.get("total_amount", 0),
            "items_summary": ", ".join(item_parts),
            "pickup_district": primary_area or ", ".join(pickup_districts) or o.get("consumer_district", ""),
            "pickup_km": pickup_km,
            "claimed_by_me": assigned_id == driver_id,
            "tracking": tracking,
        })

    all_dp = db_load("driver_payouts", [])
    my_payouts = [p for p in all_dp if str(p.get("driver_id") or "") == driver_id]
    my_payouts.sort(key=lambda p: str(p.get("settled_at") or ""), reverse=True)
    earned_amount = round(delivered_trips * DRIVER_TRIP_FEE, 2)
    settled_amount = round(sum(float(p.get("amount", 0) or 0) for p in my_payouts), 2)
    balance_due = round(max(0.0, earned_amount - settled_amount), 2)

    return {
        "success": True,
        "orders": driver_orders,
        "payouts": my_payouts,
        "summary": {
            "driver_district": driver_district,
            "trip_rate": DRIVER_TRIP_FEE,
            "delivered_trips": delivered_trips,
            "active_trips": active_trips,
            "cod_collected": round(cod_collected, 2),
            "earned_amount": earned_amount,
            "settled_amount": settled_amount,
            "balance_due": balance_due,
        },
    }


@router.put("/orders/{order_id}/claim")
def claim_and_dispatch_order(order_id: str, req: DriverClaimRequest = DriverClaimRequest(), authorization: Optional[str] = Header(None)):
    driver = _verify_driver(authorization)
    if not driver:
        return {"success": False, "message": "Unauthorized driver operation"}

    driver_id = str(driver.get("sub", ""))
    driver_name = str(driver.get("name", "Delivery Partner"))
    driver_vehicle = str(driver.get("vehicle", "AP-07-AG"))

    with _driver_lock:
        orders = db_load("orders", [])
        now_iso = datetime.now(timezone.utc).isoformat()
        target = None

        for o in orders:
            if o.get("id") == order_id:
                tracking = o.setdefault("tracking", {})
                existing_driver = str(tracking.get("driver_id") or "")
                if existing_driver and existing_driver != driver_id:
                    return {"success": False, "message": "Order already claimed by another driver"}
                if str(o.get("status") or "").lower() == "delivered":
                    return {"success": False, "message": "Order is already delivered"}
                if str(o.get("status") or "").lower() == "cancelled":
                    return {"success": False, "message": "Order was cancelled by customer"}

                tracking["driver_id"] = driver_id
                tracking["rider_name"] = driver_name
                tracking["rider_vehicle"] = driver_vehicle
                if not tracking.get("dispatched_at"):
                    tracking["dispatched_at"] = now_iso
                if req.lat is not None and req.lon is not None:
                    tracking["rider_lat"] = round(float(req.lat), 6)
                    tracking["rider_lon"] = round(float(req.lon), 6)
                    tracking["rider_updated_at"] = now_iso

                for it in o.get("items", []):
                    if str(it.get("item_status") or "").lower() != "delivered":
                        it["item_status"] = "dispatched"
                o["status"] = "dispatched"
                target = o
                break

        if not target:
            return {"success": False, "message": "Order not found"}
        db_save("orders", orders)
        return {"success": True, "status": "dispatched", "tracking": target.get("tracking")}


@router.put("/orders/{order_id}/location")
def update_driver_location(order_id: str, req: DriverLocationRequest, authorization: Optional[str] = Header(None)):
    driver = _verify_driver(authorization)
    if not driver:
        return {"success": False, "message": "Unauthorized driver operation"}

    driver_id = str(driver.get("sub", ""))
    with _driver_lock:
        orders = db_load("orders", [])
        now_iso = datetime.now(timezone.utc).isoformat()
        for o in orders:
            if o.get("id") == order_id:
                tracking = o.setdefault("tracking", {})
                existing_driver = str(tracking.get("driver_id") or "")
                if existing_driver and existing_driver != driver_id:
                    return {"success": False, "message": "Order belongs to another driver"}
                tracking["rider_lat"] = round(float(req.lat), 6)
                tracking["rider_lon"] = round(float(req.lon), 6)
                tracking["rider_updated_at"] = now_iso
                db_save("orders", orders)
                return {"success": True, "rider_lat": tracking["rider_lat"], "rider_lon": tracking["rider_lon"]}
        return {"success": False, "message": "Order not found"}


@router.put("/orders/{order_id}/deliver")
def driver_complete_delivery(order_id: str, req: DriverClaimRequest = DriverClaimRequest(), authorization: Optional[str] = Header(None)):
    driver = _verify_driver(authorization)
    if not driver:
        return {"success": False, "message": "Unauthorized driver operation"}

    driver_id = str(driver.get("sub", ""))
    with _driver_lock:
        orders = db_load("orders", [])
        now_iso = datetime.now(timezone.utc).isoformat()
        for o in orders:
            if o.get("id") == order_id:
                tracking = o.setdefault("tracking", {})
                existing_driver = str(tracking.get("driver_id") or "")
                if existing_driver and existing_driver != driver_id:
                    return {"success": False, "message": "Order belongs to another driver"}

                for it in o.get("items", []):
                    it["item_status"] = "delivered"
                o["status"] = "delivered"
                if o.get("payment_status") == "Pay on Delivery":
                    o["payment_status"] = "Paid on Delivery"
                if not tracking.get("dispatched_at"):
                    tracking["dispatched_at"] = now_iso
                tracking["delivered_at"] = now_iso
                if req.lat is not None and req.lon is not None:
                    tracking["rider_lat"] = round(float(req.lat), 6)
                    tracking["rider_lon"] = round(float(req.lon), 6)
                elif tracking.get("dest_lat") is not None and tracking.get("dest_lon") is not None:
                    tracking["rider_lat"] = tracking["dest_lat"]
                    tracking["rider_lon"] = tracking["dest_lon"]
                tracking["rider_updated_at"] = now_iso

                db_save("orders", orders)
                return {"success": True, "status": "delivered"}
        return {"success": False, "message": "Order not found"}
