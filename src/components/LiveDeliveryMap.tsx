import { useEffect, useState, useMemo, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { X, Truck, CheckCircle2, PackageCheck, Clock, MapPin, Star, Navigation, Play } from 'lucide-react';
import { calculateDistance } from '../utils/distance';

interface TrackingInfo {
  rider_name?: string;
  rider_vehicle?: string;
  rider_rating?: number;
  hub_lat?: number;
  hub_lon?: number;
  dest_lat?: number;
  dest_lon?: number;
  rider_lat?: number;
  rider_lon?: number;
  rider_updated_at?: string | null;
  driver_id?: string | null;
  dispatched_at?: string | null;
  delivered_at?: string | null;
}

interface LiveDeliveryMapProps {
  order: {
    id: string;
    status: string;
    delivery_address: string;
    payment_method: string;
    payment_status: string;
    total_amount: number;
    items: any[];
    tracking?: TrackingInfo;
  } | null;
  isOpen: boolean;
  onClose: () => void;
  onOrderDelivered?: (orderId: string) => void;
}

const createCustomMarker = (html: string, size: [number, number], anchor: [number, number]) => {
  try {
    return L.divIcon({
      className: 'agrismart-live-marker',
      html,
      iconSize: size,
      iconAnchor: anchor,
      popupAnchor: [0, -anchor[1] + 4],
    });
  } catch {
    return undefined;
  }
};

const homeMarkerHtml = `
  <div style="display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;background:#2563eb;border:3px solid #fff;box-shadow:0 6px 14px rgba(37,99,235,0.55);font-size:16px;">
    🏠
  </div>
`;

const hubMarkerHtml = `
  <div style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:50%;background:#16a34a;border:3px solid #fff;box-shadow:0 6px 14px rgba(22,163,74,0.55);font-size:15px;">
    🌾
  </div>
`;

const riderMarkerHtml = `
  <div style="position:relative;display:flex;align-items:center;justify-content:center;width:42px;height:42px;">
    <span style="position:absolute;inset:0;border-radius:50%;background:rgba(250,204,21,0.35);animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></span>
    <div style="position:relative;display:flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:50%;background:#facc15;border:3px solid #0f172a;box-shadow:0 6px 18px rgba(250,204,21,0.65);font-size:18px;">
      🛵
    </div>
  </div>
`;

function FitRouteBounds({ hub, dest }: { hub: [number, number]; dest: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    try {
      const bounds = L.latLngBounds([hub, dest]);
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 14 });
    } catch {}
  }, [hub[0], hub[1], dest[0], dest[1], map]);
  return null;
}

export default function LiveDeliveryMap({ order, isOpen, onClose, onOrderDelivered }: LiveDeliveryMapProps) {
  const [simProgress, setSimProgress] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const deliveredNotifiedRef = useRef(false);

  useEffect(() => {
    deliveredNotifiedRef.current = false;
    setSimProgress(null);
  }, [order?.id, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => {
      setNowTick(Date.now());
      setSimProgress((prev) => {
        if (prev === null || prev >= 1) return prev;
        return Math.min(1, +(prev + 0.08).toFixed(3));
      });
    }, 750);
    return () => clearInterval(timer);
  }, [isOpen, order?.id]);

  useEffect(() => {
    if (!isOpen || !order) return;
    if (simProgress !== null && simProgress >= 1 && !deliveredNotifiedRef.current) {
      deliveredNotifiedRef.current = true;
      if (String(order.status || '').toLowerCase() !== 'delivered') {
        onOrderDelivered?.(order.id);
      }
    }
  }, [simProgress, isOpen, order?.id, order?.status, onOrderDelivered]);

  const tracking = order?.tracking || {};
  const hubLat = typeof tracking.hub_lat === 'number' ? tracking.hub_lat : 16.3287;
  const hubLon = typeof tracking.hub_lon === 'number' ? tracking.hub_lon : 80.4185;
  const destLat = typeof tracking.dest_lat === 'number' ? tracking.dest_lat : 16.3067;
  const destLon = typeof tracking.dest_lon === 'number' ? tracking.dest_lon : 80.4365;

  const progress = useMemo(() => {
    if (!order) return 0;
    if (simProgress !== null) return simProgress;
    const st = String(order.status || 'pending').toLowerCase();
    if (st === 'delivered') return 1;
    if (st === 'dispatched') {
      if (tracking.dispatched_at) {
        const elapsedSec = Math.max(0, (nowTick - new Date(tracking.dispatched_at).getTime()) / 1000);
        return Math.min(0.95, 0.12 + (elapsedSec / 60) * 0.83);
      }
      return 0.45;
    }
    if (st === 'packing') return 0.05;
    return 0;
  }, [order, simProgress, nowTick, tracking.dispatched_at]);

  if (!isOpen || !order) return null;

  const serverStatus = String(order.status || 'pending').toLowerCase();
  const hasLiveDriverGps =
    simProgress === null &&
    serverStatus !== 'delivered' &&
    typeof tracking.rider_lat === 'number' &&
    typeof tracking.rider_lon === 'number';

  const riderLat = hasLiveDriverGps
    ? Number(tracking.rider_lat)
    : hubLat + (destLat - hubLat) * progress;
  const riderLon = hasLiveDriverGps
    ? Number(tracking.rider_lon)
    : hubLon + (destLon - hubLon) * progress;

  const remainingKm = calculateDistance(riderLat, riderLon, destLat, destLon) ?? 0;
  const etaMins =
    serverStatus === 'delivered' || (!hasLiveDriverGps && progress >= 0.99)
      ? 0
      : Math.max(1, Math.ceil(remainingKm * 4 + 2));

  const effectiveStatus =
    serverStatus === 'delivered'
      ? 'delivered'
      : simProgress !== null
      ? simProgress >= 1
        ? 'delivered'
        : simProgress < 0.2
        ? 'packing'
        : 'dispatched'
      : serverStatus;

  const homeIcon = createCustomMarker(homeMarkerHtml, [36, 36], [18, 18]);
  const hubIcon = createCustomMarker(hubMarkerHtml, [34, 34], [17, 17]);
  const riderIcon = createCustomMarker(riderMarkerHtml, [42, 42], [21, 21]);

  const statusSteps = ['pending', 'packing', 'dispatched', 'delivered'];
  const activeStep = Math.max(0, statusSteps.indexOf(effectiveStatus));

  const headline =
    effectiveStatus === 'delivered'
      ? 'Delivered at your doorstep!'
      : effectiveStatus === 'dispatched'
      ? etaMins <= 1
        ? 'Rider is outside your location!'
        : `Arriving in ${etaMins} mins`
      : effectiveStatus === 'packing'
      ? 'Packing fresh harvest at local hub'
      : 'Order placed · Assigning rider';

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[99999] flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-[#0d1424] border border-blue-500/25 rounded-3xl overflow-hidden shadow-2xl animate-scale-in max-h-[92vh] flex flex-col">
        {/* Top Blinkit-style Live Banner */}
        <div className="p-5 sm:p-6 bg-gradient-to-r from-green-600/20 via-blue-600/20 to-slate-900 border-b border-white/10 flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-green-400">
              <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
              <span>Order {order.id} · Live Delivery Tracker</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-white mt-1">{headline}</h2>
            <p className="text-xs text-slate-300 mt-1 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span>Delivering to: <b className="text-white">{order.delivery_address}</b></span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto custom-scrollbar flex-1 p-5 sm:p-6 space-y-5">
          {/* 4-Step Progress Bar */}
          <div className="grid grid-cols-4 gap-2">
            {[
              { label: 'Placed', icon: Clock },
              { label: 'Packing', icon: PackageCheck },
              { label: 'On The Way', icon: Truck },
              { label: 'Delivered', icon: CheckCircle2 },
            ].map((step, idx) => {
              const Icon = step.icon;
              const active = idx <= activeStep;
              return (
                <div key={step.label} className="space-y-1.5">
                  <div className={`h-1.5 rounded-full transition-all duration-500 ${active ? 'bg-green-500' : 'bg-slate-800'}`} />
                  <div className={`flex items-center justify-center gap-1 text-[10px] font-bold ${active ? 'text-green-400' : 'text-slate-500'}`}>
                    <Icon className="w-3 h-3" />
                    <span className="hidden sm:inline">{step.label}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live Map */}
          <div className="relative h-[280px] sm:h-[310px] w-full rounded-2xl overflow-hidden border border-white/10 shadow-inner" style={{ isolation: 'isolate' }}>
            <MapContainer
              center={[destLat, destLon]}
              zoom={13}
              style={{ height: '100%', width: '100%', zIndex: 10 }}
              scrollWheelZoom={false}
            >
              <TileLayer
                attribution='&copy; OpenStreetMap contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <FitRouteBounds hub={[hubLat, hubLon]} dest={[destLat, destLon]} />

              {/* Completed route (solid green) */}
              {progress > 0 && (
                <Polyline
                  positions={[[hubLat, hubLon], [riderLat, riderLon]]}
                  color="#22c55e"
                  weight={4}
                />
              )}

              {/* Remaining route (dashed blue) */}
              {progress < 1 && (
                <Polyline
                  positions={[[riderLat, riderLon], [destLat, destLon]]}
                  color="#3b82f6"
                  dashArray="7, 8"
                  weight={3}
                />
              )}

              {/* Regional Farm Hub */}
              <Marker position={[hubLat, hubLon]} icon={hubIcon}>
                <Popup>
                  <div className="text-xs font-sans">
                    <b className="text-green-700">AgriSmart Dispatch Hub</b>
                    <p className="text-[11px] text-gray-500 m-0">Fresh produce pickup center</p>
                  </div>
                </Popup>
              </Marker>

              {/* Moving Delivery Rider */}
              <Marker position={[riderLat, riderLon]} icon={riderIcon}>
                <Popup>
                  <div className="text-xs font-sans">
                    <b className="text-gray-900">🛵 {tracking.rider_name || 'Delivery Partner'}</b>
                    <p className="text-[11px] text-gray-600 m-0">
                      {effectiveStatus === 'delivered'
                        ? 'Order delivered!'
                        : `${remainingKm < 1 ? `${Math.round(remainingKm * 1000)} m` : `${remainingKm} km`} away`}
                    </p>
                  </div>
                </Popup>
              </Marker>

              {/* Consumer Destination */}
              <Marker position={[destLat, destLon]} icon={homeIcon}>
                <Popup>
                  <div className="text-xs font-sans">
                    <b className="text-blue-700">Your Delivery Address</b>
                    <p className="text-[11px] text-gray-500 m-0">{order.delivery_address}</p>
                  </div>
                </Popup>
              </Marker>
            </MapContainer>

            {/* Floating Live Distance & ETA Overlay */}
            <div className="absolute bottom-3 left-3 right-3 z-[400] flex flex-wrap items-center justify-between gap-2 pointer-events-none">
              <div className="px-3.5 py-2 rounded-xl bg-slate-950/90 border border-white/15 backdrop-blur-md text-xs font-bold text-white flex items-center gap-2 shadow-xl pointer-events-auto">
                <Navigation className="w-3.5 h-3.5 text-yellow-400" />
                {effectiveStatus === 'delivered' ? (
                  <span className="text-green-400">Arrived at Doorstep</span>
                ) : (
                  <span>
                    {hasLiveDriverGps && (
                      <span className="text-emerald-400 mr-1.5">● LIVE GPS ·</span>
                    )}
                    {remainingKm < 1 ? `${Math.max(50, Math.round(remainingKm * 1000))} m` : `${remainingKm} km`} away ·{' '}
                    <span className="text-green-400">{etaMins} min ETA</span>
                  </span>
                )}
              </div>

              {effectiveStatus !== 'delivered' && simProgress === null && !hasLiveDriverGps && (
                <button
                  type="button"
                  onClick={() => setSimProgress(0.05)}
                  title="Simulate live rider approach"
                  className="pointer-events-auto px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-white/15 text-[10px] font-bold flex items-center gap-1.5 shadow-xl transition-all"
                >
                  <Play className="w-3 h-3 text-yellow-400 fill-current" /> Live Demo
                </button>
              )}
            </div>
          </div>

          {/* Delivery Partner Card (Blinkit Style) */}
          <div className="p-4 rounded-2xl bg-white/5 border border-white/10 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-yellow-400/15 border border-yellow-400/30 flex items-center justify-center text-2xl">
                🛵
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="font-black text-white text-sm">{tracking.rider_name || 'Ravi Kumar'}</h4>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-500/15 text-green-400 font-bold flex items-center gap-0.5">
                    <Star className="w-2.5 h-2.5 fill-current" /> {tracking.rider_rating || 4.9}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  AgriSmart Delivery Partner · Vehicle <b className="text-slate-200">{tracking.rider_vehicle || 'AP-07-AG-4821'}</b>
                </p>
              </div>
            </div>
            <div className="text-right">
              <div className="text-sm font-black text-green-400">₹{order.total_amount}</div>
              <div className="text-[10px] text-slate-400">{order.payment_method} · {order.payment_status}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
