import { useState, useEffect, useRef } from 'react';
import api from '../api';
import {
  Truck, Navigation, CheckCircle2, MapPin, Phone, PackageCheck,
  Loader2, LogOut, RefreshCw, Lock, User, Car, Radio, IndianRupee
} from 'lucide-react';
import toast, { Toaster } from 'react-hot-toast';

interface DriverProfile {
  driver_id: string;
  name: string;
  mobile: string;
  vehicle: string;
  district: string;
}

export default function DriverPortal() {
  const [driverToken, setDriverToken] = useState<string>(
    () => sessionStorage.getItem('agrismart_driver_token') || ''
  );
  const [driverProfile, setDriverProfile] = useState<DriverProfile | null>(() => {
    try {
      const saved = sessionStorage.getItem('agrismart_driver_profile');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [isLogin, setIsLogin] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [districts, setDistricts] = useState<string[]>([
    'Guntur', 'Visakhapatnam', 'Vijayawada', 'Tirupati', 'Chittoor',
    'Kurnool', 'Anantapur', 'Kadapa', 'Rajahmundry', 'Eluru', 'Ongole', 'Nellore',
  ]);
  const [formData, setFormData] = useState({
    name: '',
    mobile: '',
    email: '',
    vehicle: '',
    district: 'Guntur',
    password: '',
  });
  const [pendingNotice, setPendingNotice] = useState('');

  const [orders, setOrders] = useState<any[]>([]);
  const [driverPayouts, setDriverPayouts] = useState<any[]>([]);
  const [driverSummary, setDriverSummary] = useState<{
    driver_district?: string;
    other_hub_orders?: number;
    trip_rate?: number;
    delivered_trips?: number;
    active_trips?: number;
    cod_collected?: number;
    earned_amount?: number;
    settled_amount?: number;
    balance_due?: number;
  }>({
    trip_rate: 30,
    delivered_trips: 0,
    active_trips: 0,
    cod_collected: 0,
    earned_amount: 0,
    settled_amount: 0,
    balance_due: 0,
  });
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'active' | 'completed'>('active');
  const [showAllHubs, setShowAllHubs] = useState(false);

  const [gpsEnabled, setGpsEnabled] = useState(true);
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string>('Waiting for GPS...');
  const lastPingTimeRef = useRef<number>(0);

  const authHeader = { headers: { Authorization: `Bearer ${driverToken}` } };

  useEffect(() => {
    api.get('/districts').then((res) => {
      if (res.data.success && Array.isArray(res.data.districts)) {
        setDistricts(res.data.districts.map((d: any) => d.district).filter(Boolean));
      }
    }).catch(() => {});
  }, []);

  const fetchOrders = async (tokenOverride?: string, showAllOverride?: boolean) => {
    const tok = tokenOverride || driverToken;
    if (!tok) return;
    setLoadingOrders(true);
    try {
      const params = new URLSearchParams();
      if (currentCoords) {
        params.set('lat', String(currentCoords.lat));
        params.set('lon', String(currentCoords.lon));
      }
      if (showAllOverride ?? showAllHubs) {
        params.set('show_all', 'true');
      }
      const q = params.toString();
      const res = await api.get(q ? `/driver/orders?${q}` : '/driver/orders', {
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (res.data.success) {
        setOrders(res.data.orders || []);
        setDriverPayouts(res.data.payouts || []);
        if (res.data.summary) setDriverSummary(res.data.summary);
      } else {
        sessionStorage.removeItem('agrismart_driver_token');
        sessionStorage.removeItem('agrismart_driver_profile');
        setDriverToken('');
        setDriverProfile(null);
        toast.error(res.data.message || 'Driver session expired');
      }
    } catch {
      toast.error('Failed to load delivery queue');
    } finally {
      setLoadingOrders(false);
    }
  };

  useEffect(() => {
    if (!driverToken) return;
    fetchOrders(driverToken, showAllHubs);
    const poll = setInterval(() => {
      if (!document.hidden) fetchOrders(driverToken, showAllHubs);
    }, 10000);
    return () => clearInterval(poll);
  }, [driverToken, showAllHubs]);

  const activeDispatchedOrders = orders.filter(
    (o) => o.claimed_by_me && String(o.status).toLowerCase() === 'dispatched'
  );

  // Real-time live GPS broadcast while driver has an active dispatched order
  useEffect(() => {
    if (!driverToken || !gpsEnabled) return;
    if (!navigator.geolocation) {
      setGpsStatus('GPS unsupported in this browser');
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lon = Number(pos.coords.longitude.toFixed(6));
        setCurrentCoords({ lat, lon });
        setGpsStatus(`Live GPS locked (${lat.toFixed(4)}, ${lon.toFixed(4)})`);

        const now = Date.now();
        if (activeDispatchedOrders.length > 0 && now - lastPingTimeRef.current >= 4000) {
          lastPingTimeRef.current = now;
          for (const ord of activeDispatchedOrders) {
            try {
              await api.put(
                `/driver/orders/${encodeURIComponent(ord.id)}/location`,
                { lat, lon },
                authHeader
              );
            } catch {}
          }
        }
      },
      () => {
        setGpsStatus('Enable browser location permission to stream live tracking');
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [driverToken, gpsEnabled, activeDispatchedOrders.map((o) => o.id).join(',')]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError('');
    setPendingNotice('');
    try {
      const endpoint = isLogin ? '/driver/login' : '/driver/signup';
      const payload = isLogin
        ? { identifier: formData.mobile.trim() || formData.email.trim(), password: formData.password }
        : {
            name: formData.name.trim(),
            mobile: formData.mobile.trim(),
            email: formData.email.trim(),
            vehicle: formData.vehicle.trim(),
            district: formData.district,
            password: formData.password,
          };
      const res = await api.post(endpoint, payload);
      if (res.data.success && res.data.pending) {
        setPendingNotice(res.data.message || 'Registration submitted! Waiting for AgriSmart Admin approval before you can sign in.');
        setIsLogin(true);
        setFormData((prev) => ({ ...prev, password: '' }));
      } else if (res.data.success && res.data.token) {
        const prof: DriverProfile = {
          driver_id: res.data.driver_id || res.data.id,
          name: res.data.name || formData.name || 'Delivery Partner',
          mobile: res.data.mobile || formData.mobile,
          vehicle: res.data.vehicle || formData.vehicle || 'AP-07-AG',
          district: res.data.district || formData.district || 'Guntur',
        };
        sessionStorage.setItem('agrismart_driver_token', res.data.token);
        sessionStorage.setItem('agrismart_driver_profile', JSON.stringify(prof));
        setDriverToken(res.data.token);
        setDriverProfile(prof);
        toast.success('Signed in as Delivery Partner!');
      } else {
        setAuthError(res.data.message || 'Authentication failed');
      }
    } catch {
      setAuthError('Server error occurred');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem('agrismart_driver_token');
    sessionStorage.removeItem('agrismart_driver_profile');
    setDriverToken('');
    setDriverProfile(null);
    setOrders([]);
  };

  const getFreshPosition = (): Promise<{ lat: number; lon: number } | null> =>
    new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(currentCoords);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const c = { lat: Number(pos.coords.latitude.toFixed(6)), lon: Number(pos.coords.longitude.toFixed(6)) };
          setCurrentCoords(c);
          resolve(c);
        },
        () => resolve(currentCoords),
        { enableHighAccuracy: true, timeout: 6000 }
      );
    });

  const handleClaimAndStart = async (orderId: string) => {
    setUpdatingId(orderId);
    try {
      const coords = await getFreshPosition();
      const res = await api.put(
        `/driver/orders/${encodeURIComponent(orderId)}/claim`,
        coords ? { lat: coords.lat, lon: coords.lon } : {},
        authHeader
      );
      if (res.data.success) {
        toast.success(`Trip started for ${orderId}! Live GPS active.`);
        await fetchOrders();
      } else {
        toast.error(res.data.message || 'Could not start delivery');
      }
    } catch {
      toast.error('Failed to claim order');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleManualPing = async (orderId: string) => {
    setUpdatingId(orderId);
    try {
      const coords = await getFreshPosition();
      if (!coords) {
        toast.error('Allow GPS permission first');
        return;
      }
      const res = await api.put(
        `/driver/orders/${encodeURIComponent(orderId)}/location`,
        coords,
        authHeader
      );
      if (res.data.success) {
        toast.success(`GPS updated (${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)})`);
      }
    } catch {
      toast.error('Failed to send GPS ping');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeliver = async (orderId: string) => {
    setUpdatingId(orderId);
    try {
      const coords = await getFreshPosition();
      const res = await api.put(
        `/driver/orders/${encodeURIComponent(orderId)}/deliver`,
        coords ? { lat: coords.lat, lon: coords.lon } : {},
        authHeader
      );
      if (res.data.success) {
        toast.success(`${orderId} marked Delivered!`);
        await fetchOrders();
      } else {
        toast.error(res.data.message || 'Failed to mark delivered');
      }
    } catch {
      toast.error('Server error');
    } finally {
      setUpdatingId(null);
    }
  };

  if (!driverToken) {
    return (
      <div className="min-h-[82vh] flex items-center justify-center px-4 py-12">
        <Toaster position="top-center" toastOptions={{ style: { background: '#1e293b', color: '#fff' } }} />
        <div className="w-full max-w-md rounded-3xl glass border-amber-500/25 p-7 shadow-2xl space-y-5 animate-scale-in">
          <div className="flex items-center gap-3.5">
            <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30">
              <Truck className="w-7 h-7 text-amber-400" />
            </div>
            <div>
              <h1 className="text-xl font-black text-white">AgriSmart Delivery Partner</h1>
              <p className="text-xs text-slate-400">Live pickup, GPS route streaming &amp; doorstep drops</p>
            </div>
          </div>

          <div className="flex p-1 rounded-xl bg-slate-900/60 border border-white/5">
            {['Sign In', 'Register Driver'].map((tab, idx) => (
              <button
                key={tab}
                type="button"
                onClick={() => { setIsLogin(idx === 0); setAuthError(''); }}
                className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${
                  (idx === 0) === isLogin
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {pendingNotice && (
            <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-xs text-amber-200 font-semibold">
              ⏳ {pendingNotice}
            </div>
          )}

          {authError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300 font-semibold">
              {authError}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-3">
            {!isLogin && (
              <>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-amber-400/70" />
                  <input
                    type="text"
                    required
                    placeholder="Driver Full Name"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="input-dark input-with-icon"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="relative">
                    <Car className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-400/70" />
                    <input
                      type="text"
                      placeholder="Vehicle (AP-07-...)"
                      value={formData.vehicle}
                      onChange={(e) => setFormData({ ...formData, vehicle: e.target.value })}
                      className="input-dark input-with-icon text-xs"
                    />
                  </div>
                  <select
                    value={formData.district}
                    onChange={(e) => setFormData({ ...formData, district: e.target.value })}
                    className="input-dark text-xs"
                  >
                    {districts.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <div className="relative">
              <Phone className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-amber-400/70" />
              <input
                type="text"
                required
                placeholder={isLogin ? 'Mobile Number or Email' : '10-Digit Mobile Number'}
                value={formData.mobile}
                onChange={(e) => setFormData({ ...formData, mobile: e.target.value })}
                className="input-dark input-with-icon"
              />
            </div>

            <div className="relative">
              <Lock className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-amber-400/70" />
              <input
                type="password"
                required
                placeholder="Password"
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                className="input-dark input-with-icon"
              />
            </div>

            {!isLogin && (
              <p className="text-[11px] text-amber-300/80 bg-amber-500/10 border border-amber-500/20 rounded-xl p-2.5">
                New driver accounts require <b>AgriSmart Admin approval</b> before you can access orders.
              </p>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-3.5 rounded-xl font-black text-slate-950 bg-amber-400 hover:bg-amber-300 transition-all shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {authLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Truck className="w-4 h-4" />}
              {isLogin ? 'Open Driver Console' : 'Create Driver Account'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const activeOrders = orders.filter((o) => String(o.status).toLowerCase() !== 'delivered');
  const completedOrders = orders.filter((o) => String(o.status).toLowerCase() === 'delivered');
  const visibleOrders = activeTab === 'active' ? activeOrders : completedOrders;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 space-y-6">
      <Toaster position="top-center" toastOptions={{ style: { background: '#1e293b', color: '#fff' } }} />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="p-3 rounded-2xl glass border-amber-500/30 shadow-lg text-2xl">🛵</div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-white">
              {driverProfile?.name || 'Delivery Partner'}
            </h1>
            <p className="text-xs text-slate-400">
              Vehicle <b className="text-amber-300">{driverProfile?.vehicle}</b> · Hub: {driverProfile?.district}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowAllHubs((p) => !p)}
            className={`px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
              showAllHubs
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
            }`}
            title="Toggle between your nearby Hub orders and all 12 hubs"
          >
            {showAllHubs
              ? 'All Hubs Queue'
              : `📍 ${driverSummary.driver_district || driverProfile?.district || 'Local'} Hub Only${driverSummary.other_hub_orders ? ` (+${driverSummary.other_hub_orders} other)` : ''}`}
          </button>
          <button
            type="button"
            disabled={loadingOrders}
            onClick={() => fetchOrders()}
            className="px-3.5 py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs font-black flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingOrders ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-300 text-xs font-bold flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </div>

      {/* Earnings & Payout KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-2xl glass border-white/10">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Completed Trips</p>
          <p className="text-2xl font-black text-white mt-1">{driverSummary.delivered_trips ?? 0}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">₹{driverSummary.trip_rate ?? 30}/trip · {driverSummary.active_trips ?? 0} active</p>
        </div>
        <div className="p-4 rounded-2xl glass border-emerald-500/25">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Total Earned</p>
          <p className="text-2xl font-black text-emerald-400 mt-1">₹{driverSummary.earned_amount ?? 0}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">COD cash collected: ₹{driverSummary.cod_collected ?? 0}</p>
        </div>
        <div className="p-4 rounded-2xl glass border-amber-500/25">
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">Payout Status</p>
          <p className="text-2xl font-black text-amber-300 mt-1">₹{driverSummary.balance_due ?? 0} due</p>
          <p className="text-[10px] text-slate-400 mt-0.5">Settled by Hub: ₹{driverSummary.settled_amount ?? 0}</p>
        </div>
      </div>

      {/* Live GPS Broadcast Bar */}
      <div className="p-4 rounded-2xl glass border-green-500/25 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Radio className={`w-5 h-5 ${activeDispatchedOrders.length > 0 && gpsEnabled ? 'text-green-400 animate-pulse' : 'text-slate-400'}`} />
          <div>
            <div className="text-xs font-black text-white">
              {activeDispatchedOrders.length > 0 && gpsEnabled
                ? `Streaming Live GPS for ${activeDispatchedOrders.length} active trip(s)`
                : 'Live Driver GPS Telemetry'}
            </div>
            <div className="text-[11px] text-slate-400">{gpsStatus}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setGpsEnabled((p) => !p)}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-black border transition-all ${
            gpsEnabled
              ? 'bg-green-500/20 text-green-300 border-green-500/40'
              : 'bg-slate-800 text-slate-400 border-white/10'
          }`}
        >
          {gpsEnabled ? '🟢 GPS Sharing ON' : 'GPS Sharing OFF'}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex p-1.5 rounded-2xl bg-slate-900/70 border border-white/10">
        <button
          type="button"
          onClick={() => setActiveTab('active')}
          className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black transition-all ${
            activeTab === 'active'
              ? 'bg-amber-500 text-slate-950 shadow-lg'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          Active Deliveries ({activeOrders.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('completed')}
          className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black transition-all ${
            activeTab === 'completed'
              ? 'bg-green-600 text-white shadow-lg'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          Completed Trips ({completedOrders.length})
        </button>
      </div>

      {/* Order List */}
      <div className="space-y-4">
        {loadingOrders && orders.length === 0 ? (
          <div className="py-16 flex flex-col items-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
            <p className="text-xs text-slate-400">Loading deliveries...</p>
          </div>
        ) : visibleOrders.length === 0 ? (
          <div className="p-14 rounded-3xl glass border-white/10 text-center space-y-2 opacity-60">
            <Truck className="w-10 h-10 mx-auto text-slate-500" />
            <p className="font-bold text-white">
              {activeTab === 'active' ? 'No pending deliveries right now' : 'No completed trips yet'}
            </p>
          </div>
        ) : (
          visibleOrders.map((ord) => {
            const st = String(ord.status || 'pending').toLowerCase();
            const isCod = String(ord.payment_method || '').toLowerCase().includes('cash');
            return (
              <div key={ord.id} className="p-5 rounded-3xl glass border-white/10 space-y-4 shadow-xl">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-base font-black text-white">{ord.id}</span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                        st === 'delivered'
                          ? 'bg-green-500/15 text-green-400 border-green-500/30'
                          : st === 'dispatched'
                          ? 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      }`}>
                        {st === 'dispatched' ? 'Out for Delivery' : st}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 mt-1 font-semibold">
                      {ord.items_summary}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-black text-white">₹{ord.total_amount}</div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                      isCod && st !== 'delivered' ? 'bg-amber-500/20 text-amber-300' : 'bg-green-500/15 text-green-300'
                    }`}>
                      {isCod && st !== 'delivered' ? `Collect Cash: ₹${ord.total_amount}` : ord.payment_status}
                    </span>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-900/60 border border-white/5 space-y-1.5 text-xs">
                  <div className="flex items-center gap-2 text-slate-300">
                    <PackageCheck className="w-4 h-4 text-green-400 shrink-0" />
                    <span>
                      Pickup Hub: <b className="text-white">{ord.pickup_district || 'Local AgriSmart Hub'}</b>
                      {typeof ord.pickup_km === 'number' && (
                        <span className="text-emerald-300 font-semibold ml-1.5">({ord.pickup_km} km away)</span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-300">
                    <MapPin className="w-4 h-4 text-blue-400 shrink-0" />
                    <span>
                      Drop to <b className="text-white">{ord.consumer_name}</b>: {ord.delivery_address}
                    </span>
                  </div>
                  {ord.consumer_mobile && (
                    <div className="flex items-center gap-2 text-slate-300">
                      <Phone className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>Customer Phone: <b className="text-white">{ord.consumer_mobile}</b></span>
                    </div>
                  )}
                </div>

                {st !== 'delivered' && (
                  <div className="flex flex-wrap gap-2.5">
                    {st !== 'dispatched' ? (
                      <button
                        type="button"
                        disabled={updatingId === ord.id}
                        onClick={() => handleClaimAndStart(ord.id)}
                        className="flex-1 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center justify-center gap-2 disabled:opacity-50 transition-all"
                      >
                        {updatingId === ord.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Navigation className="w-4 h-4" />}
                        Accept Pickup &amp; Start Live GPS
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={updatingId === ord.id}
                          onClick={() => handleManualPing(ord.id)}
                          className="px-4 py-3 rounded-xl bg-blue-600/20 hover:bg-blue-600/35 text-blue-300 border border-blue-500/30 font-bold text-xs flex items-center gap-1.5 disabled:opacity-50 transition-all"
                        >
                          <Radio className="w-4 h-4" /> Send GPS Ping
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === ord.id}
                          onClick={() => handleDeliver(ord.id)}
                          className="flex-1 py-3 rounded-xl bg-green-600 hover:bg-green-500 text-white font-black text-xs flex items-center justify-center gap-2 disabled:opacity-50 transition-all shadow-lg shadow-green-600/20"
                        >
                          {updatingId === ord.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                          Mark Delivered
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {activeTab === 'completed' && driverPayouts.length > 0 && (
        <div className="rounded-3xl glass border-emerald-500/20 shadow-2xl overflow-hidden">
          <div className="px-5 py-3.5 bg-emerald-500/5 border-b border-emerald-500/10 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-black text-white">Payouts Received from Hub</h3>
            </div>
            <span className="text-[11px] font-bold text-emerald-300">{driverPayouts.length} Transfers</span>
          </div>
          <div className="divide-y divide-white/5">
            {driverPayouts.map((p: any) => (
              <div key={p.id} className="px-5 py-3 flex items-center justify-between text-xs hover:bg-white/5">
                <div>
                  <span className="font-black text-white">{p.id}</span>
                  <span className="text-slate-400 ml-2">· {p.reference || 'Driver Payout'}</span>
                  <div className="text-[10px] text-slate-500 mt-0.5">{p.settled_at ? new Date(p.settled_at).toLocaleString() : ''}</div>
                </div>
                <span className="text-sm font-black text-emerald-400">+ ₹{p.amount}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
