import { useState, useEffect } from 'react';
import api from '../api';
import {
  PackageOpen, MapPin, Scale, Plus, Loader2, Navigation, CheckCircle2,
  Sprout, IndianRupee, TrendingUp, ClipboardList, Truck, PackageCheck, Clock
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import VoiceAssistant from '../components/VoiceAssistant';
import PriceTrendModal from '../components/PriceTrendModal';
import { getVegTelugu } from '../utils/telugu';
import toast, { Toaster } from 'react-hot-toast';
import { useAuthStore } from '../store/useAuthStore';

export default function FarmerDetails() {
  const [districts, setDistricts] = useState<{ district: string }[]>([]);
  const [vegetables, setVegetables] = useState<string[]>([]);
  const [crops, setCrops] = useState<any[]>([]);
  const [predictions, setPredictions] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [formData, setFormData] = useState({ district: '', vegetable: '', quantity: '', price: '', street: '', city: '', pincode: '' });
  const [predictedPrice, setPredictedPrice] = useState<number | null>(null);
  const [procurementPrice, setProcurementPrice] = useState<number | null>(null);
  const [hubPrice, setHubPrice] = useState<number | null>(null);
  const [checkingPrice, setCheckingPrice] = useState(false);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [location, setLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [activeTab, setActiveTab] = useState<'inventory' | 'orders'>('inventory');
  const [orders, setOrders] = useState<any[]>([]);
  const [orderSummary, setOrderSummary] = useState<{ total_orders: number; pending_count: number; total_earnings: number }>({
    total_orders: 0,
    pending_count: 0,
    total_earnings: 0,
  });
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [trendModal, setTrendModal] = useState<{ open: boolean; vegetable: string; district: string }>({
    open: false,
    vegetable: '',
    district: '',
  });
  const navigate = useNavigate();

  const { userId: farmerId, name: farmerName, mobile: farmerMobile } = useAuthStore();
  const farmerQuery = new URLSearchParams();
  if (farmerId) farmerQuery.set('farmer_id', farmerId);
  if (farmerMobile) farmerQuery.set('mobile', farmerMobile);
  const farmerCropsEndpoint = `/farmer/crops?${farmerQuery.toString()}`;
  const farmerOrdersEndpoint = `/farmer/orders?${farmerQuery.toString()}`;

  const fetchOrders = async () => {
    try {
      const ordRes = await api.get(farmerOrdersEndpoint);
      if (ordRes.data.success) {
        setOrders(ordRes.data.orders || []);
        if (ordRes.data.summary) setOrderSummary(ordRes.data.summary);
      }
    } catch {}
  };

  useEffect(() => {
    const loadData = async () => {
      try {
        const [distRes, vegRes, cropsRes, ordRes] = await Promise.all([
          api.get('/districts'),
          api.get('/vegetables-list'),
          api.get(farmerCropsEndpoint),
          api.get(farmerOrdersEndpoint),
        ]);
        if (distRes.data.success) setDistricts(distRes.data.districts);
        if (vegRes.data.success) setVegetables(vegRes.data.vegetables);
        if (ordRes.data.success) {
          setOrders(ordRes.data.orders || []);
          if (ordRes.data.summary) setOrderSummary(ordRes.data.summary);
        }
        if (cropsRes.data.success) {
          const fetchedCrops = cropsRes.data.crops;
          setCrops(fetchedCrops);
          setFetching(false);
          
          const now = new Date();
          // Deduplicate vegetable-district pairs and enrich prices in background (non-blocking)
          const uniquePairs = new Map<string, { veg: string; dist: string }>();
          fetchedCrops.forEach((c: any) => {
            const key = `${c.vegetable}__${c.district}`;
            if (!uniquePairs.has(key)) {
              uniquePairs.set(key, { veg: c.vegetable, dist: c.district });
            }
          });
          const pairPreds: Record<string, number> = {};
          Promise.all(Array.from(uniquePairs.entries()).slice(0, 8).map(async ([key, pair]) => {
            try {
              const pRes = await api.post('/predict-price', {
                vegetable: pair.veg, district: pair.dist, month: now.getMonth() + 1, year: now.getFullYear()
              });
              if (pRes.data.success) pairPreds[key] = pRes.data.predicted_price;
            } catch {}
          })).then(() => {
            const preds: Record<string, number> = {};
            fetchedCrops.forEach((c: any) => {
              const key = `${c.vegetable}__${c.district}`;
              if (pairPreds[key] !== undefined) preds[c.id] = pairPreds[key];
            });
            setPredictions(preds);
          });
        }
      } catch (err) { console.error(err); }
      finally { setFetching(false); }
    };
    loadData();

    // Lightweight background sync every 25s when window is active
    const pollInterval = setInterval(async () => {
      if (document.hidden) return;
      try {
        const [cropsRes, ordRes] = await Promise.all([
          api.get(farmerCropsEndpoint),
          api.get(farmerOrdersEndpoint),
        ]);
        if (cropsRes.data.success) {
          setCrops((prev) => JSON.stringify(prev) === JSON.stringify(cropsRes.data.crops) ? prev : cropsRes.data.crops);
        }
        if (ordRes.data.success) {
          setOrders((prev) => JSON.stringify(prev) === JSON.stringify(ordRes.data.orders) ? prev : (ordRes.data.orders || []));
          if (ordRes.data.summary) setOrderSummary(ordRes.data.summary);
        }
      } catch {}
    }, 25000);
    return () => clearInterval(pollInterval);
  }, [farmerCropsEndpoint, farmerOrdersEndpoint]);

  useEffect(() => {
    const fetchPrediction = async () => {
      if (formData.district && formData.vegetable) {
        setCheckingPrice(true);
        try {
          const now = new Date();
          const res = await api.post('/predict-price', { vegetable: formData.vegetable, district: formData.district, month: now.getMonth() + 1, year: now.getFullYear() });
          if (res.data.success) {
            const procRate = res.data.procurement_price ?? Math.max(1, Math.round(res.data.latest_price ?? res.data.predicted_price));
            setPredictedPrice(res.data.predicted_price);
            setProcurementPrice(procRate);
            setHubPrice(res.data.hub_price ?? procRate);
            setFormData(prev => ({ ...prev, price: String(Math.round(procRate)) }));
          }
        } catch {} finally { setCheckingPrice(false); }
      } else { setPredictedPrice(null); setProcurementPrice(null); setHubPrice(null); }
    };
    fetchPrediction();
  }, [formData.district, formData.vegetable]);

  useEffect(() => {
    if (procurementPrice === null && formData.price) {
      const p = parseFloat(formData.price);
      if (isNaN(p) || p <= 0) {
        setPriceError('⚠️ Price must be greater than ₹0/kg');
      } else { setPriceError(null); }
    } else { setPriceError(null); }
  }, [formData.price, procurementPrice]);

  const handleGetLocation = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { latitude: lat, longitude: lon } = pos.coords;
      setLocation({ lat, lon });
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`);
        const data = await res.json();
        setFormData(p => ({ ...p, city: data.address?.city || data.address?.town || p.city, pincode: data.address?.postcode || p.pincode, street: data.address?.road || p.street, district: data.address?.state_district || p.district }));
      } catch {}
      setLocating(false);
      toast.success("Location locked!");
    }, () => setLocating(false));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (priceError) return;
    setLoading(true);
    try {
      const res = await api.post('/farmer/details', { farmer_id: farmerId, name: farmerName, mobile: farmerMobile, district: formData.district, vegetable: formData.vegetable, quantity: parseFloat(formData.quantity), price: parseFloat(formData.price), street: formData.street, city: formData.city, pincode: formData.pincode, lat: location?.lat, lon: location?.lon });
      if (res.data.success) {
        setCrops([...crops, res.data.entry]);
        setFormData({ district: '', vegetable: '', quantity: '', price: '', street: '', city: '', pincode: '' });
        setLocation(null);
        toast.success("Crop listed successfully! 🌾");
      } else {
        toast.error(res.data.message || "Could not list crop");
      }
    } catch { toast.error("Server error"); } finally { setLoading(false); }
  };

  const handleVoiceCommand = (res: any) => {
    if (res.intent === 'add_crop') {
      const { vegetable, quantity, district, price } = res.data;
      const matchedVeg = vegetables.find(v => v.toLowerCase() === vegetable?.toLowerCase()) || vegetable;
      const matchedDist = districts.find(d => d.district.toLowerCase() === district?.toLowerCase())?.district || district;
      setFormData(prev => ({ ...prev, vegetable: matchedVeg || prev.vegetable, quantity: quantity || prev.quantity, district: matchedDist || prev.district, price: price || prev.price }));
      toast.success("Voice Data Applied!");
    } else if (res.intent === 'navigate') { navigate(res.data.path); }
  };

  const handleDelete = async (cropId: string) => {
    try {
      const res = await api.delete(`/farmer/crops/${cropId}?${farmerQuery.toString()}`);
      if (res.data.success) { setCrops(crops.filter(c => c.id !== cropId)); toast.success("Listing deleted."); }
    } catch { toast.error("Error deleting"); }
  };

  const handleUpdate = async (cropId: string, diff: {price?: number, quantity?: number}) => {
    const currentCrop = crops.find(c => c.id === cropId);
    if (!currentCrop) return;
    const req = { ...currentCrop, ...diff, farmer_id: farmerId };
    try {
      const res = await api.put(`/farmer/crops/${cropId}`, req);
      if (res.data.success) {
        setCrops(prev => prev.map(c => c.id === cropId ? { ...c, ...res.data.entry, id: cropId } : c));
      } else {
        toast.error(res.data.message || "Could not update crop");
      }
    } catch { toast.error("Sync error"); }
  };

  const handleUpdateOrderStatus = async (orderId: string, status: string) => {
    setUpdatingOrderId(orderId);
    try {
      const res = await api.put(`/farmer/orders/${orderId}/status`, {
        farmer_id: farmerId || '',
        mobile: farmerMobile || '',
        status,
      });
      if (res.data.success) {
        toast.success(`Order ${orderId} marked as ${status}!`);
        await fetchOrders();
      } else {
        toast.error(res.data.message || "Could not update order");
      }
    } catch {
      toast.error("Failed to update order status");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const selectStyle = { background: 'rgba(10,15,30,0.8)', border: '1px solid rgba(34,197,94,0.2)', color: 'white', borderRadius: '10px', padding: '10px 14px', width: '100%', outline: 'none' };

  if (fetching) return <div className="flex flex-col items-center mt-20 gap-4"><Loader2 className="w-10 h-10 animate-spin text-green-500" /><p className="text-sm text-slate-500">Loading profile...</p></div>;

  return (
    <>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-32 space-y-6">
        <Toaster position="top-center" toastOptions={{ style: { background: '#1e293b', color: '#fff' } }} />
        <div className="flex flex-wrap items-center justify-between gap-4 mb-2 animate-slide-up">
          <div className="flex items-center gap-4">
            <div className="p-3 rounded-2xl glass border-green-500/30 shadow-lg"><Sprout className="w-6 h-6 text-green-400" /></div>
            <div><h1 className="text-2xl font-black text-white">Farmer Dashboard</h1><p className="text-sm text-slate-500">Manage harvest, prices & incoming orders</p></div>
          </div>
        </div>

        {/* KPI Summary Cards */}
        <div className="grid grid-cols-3 gap-3 sm:gap-4 animate-slide-up">
          <div className="p-4 rounded-2xl glass border-green-500/20">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Active Crops</p>
            <p className="text-2xl font-black text-white mt-1">{crops.length}</p>
          </div>
          <div className="p-4 rounded-2xl glass border-blue-500/20">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Pending Dispatch</p>
            <p className="text-2xl font-black text-amber-400 mt-1">{orderSummary.pending_count}</p>
          </div>
          <div className="p-4 rounded-2xl glass border-green-500/20">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Earnings</p>
            <p className="text-2xl font-black text-green-400 mt-1">₹{orderSummary.total_earnings}</p>
          </div>
        </div>

        {/* Section Tab Switcher */}
        <div className="flex p-1.5 rounded-2xl bg-slate-900/70 border border-white/10">
          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all ${
              activeTab === 'inventory'
                ? 'bg-green-600 text-white shadow-lg shadow-green-600/20'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <PackageOpen className="w-4 h-4" /> Crop Inventory ({crops.length})
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('orders'); fetchOrders(); }}
            className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all ${
              activeTab === 'orders'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>Orders to Dispatch</span>
            {orderSummary.pending_count > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black animate-pulse">
                {orderSummary.pending_count} New
              </span>
            )}
          </button>
        </div>

        {activeTab === 'orders' ? (
          <div className="rounded-3xl glass border-blue-500/20 shadow-2xl overflow-hidden animate-slide-up">
            <div className="p-6 bg-blue-500/5 border-b border-blue-500/10 flex justify-between items-center">
              <div className="flex items-center gap-3">
                <Truck className="w-5 h-5 text-blue-400" />
                <div>
                  <h2 className="text-lg font-black text-white">Incoming Orders & Dispatch</h2>
                  <p className="text-[11px] text-slate-400">Pack and hand over fresh produce to the AgriSmart delivery partner</p>
                </div>
              </div>
              <span className="px-3 py-1 bg-blue-500/10 border border-blue-500/30 text-[10px] font-bold text-blue-300 rounded-full">
                {orders.length} Orders
              </span>
            </div>
            <div className="divide-y divide-white/5">
              {orders.length === 0 ? (
                <div className="p-16 text-center space-y-2 opacity-60">
                  <ClipboardList className="w-12 h-12 mx-auto text-slate-500" />
                  <p className="font-bold text-white">No incoming orders yet</p>
                  <p className="text-xs text-slate-400">When consumers order your vegetables, they will appear here for packing and dispatch.</p>
                </div>
              ) : (
                orders.map((ord) => (
                  <div key={ord.id} className="p-5 space-y-4 hover:bg-white/5 transition-all">
                    <div className="flex flex-wrap justify-between items-start gap-3">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-black text-white">{ord.id}</span>
                          <span className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border flex items-center gap-1 ${
                            ord.status === 'delivered' ? 'bg-green-500/15 text-green-400 border-green-500/30' :
                            ord.status === 'dispatched' ? 'bg-blue-500/15 text-blue-400 border-blue-500/30' :
                            ord.status === 'packing' ? 'bg-amber-500/15 text-amber-400 border-amber-500/30' :
                            'bg-yellow-500/15 text-yellow-300 border-yellow-500/30'
                          }`}>
                            {ord.status === 'delivered' ? <CheckCircle2 className="w-3 h-3" /> :
                             ord.status === 'dispatched' ? <Truck className="w-3 h-3" /> :
                             ord.status === 'packing' ? <PackageCheck className="w-3 h-3" /> :
                             <Clock className="w-3 h-3" />}
                            {ord.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1">
                          {ord.created_at ? new Date(ord.created_at).toLocaleString() : ''} · Buyer: <b className="text-slate-200">{ord.consumer_name}</b>
                        </p>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-black text-green-400">₹{ord.farmer_subtotal}</div>
                        <div className="text-[10px] text-slate-400">{ord.payment_method} · {ord.payment_status}</div>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-900/60 border border-white/5 space-y-1.5">
                      {(ord.items || []).map((it: any, idx: number) => (
                        <div key={idx} className="flex justify-between text-xs">
                          <span className="text-white font-semibold">
                            {it.vegetable} {getVegTelugu(it.vegetable) ? `(${getVegTelugu(it.vegetable)})` : ''} — {it.quantity} kg @ ₹{it.price_per_kg}/kg
                          </span>
                          <span className="text-green-300 font-bold">₹{it.line_total}</span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="text-xs text-slate-300 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span>Deliver to: <b className="text-white">{ord.delivery_address}</b></span>
                      </div>
                      <div className="flex items-center gap-2">
                        {ord.status === 'pending' && (
                          <button
                            type="button"
                            disabled={updatingOrderId === ord.id}
                            onClick={() => handleUpdateOrderStatus(ord.id, 'packing')}
                            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1.5 disabled:opacity-50 transition-all"
                          >
                            {updatingOrderId === ord.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackageCheck className="w-3.5 h-3.5" />}
                            Accept & Pack
                          </button>
                        )}
                        {ord.status === 'packing' && (
                          <button
                            type="button"
                            disabled={updatingOrderId === ord.id}
                            onClick={() => handleUpdateOrderStatus(ord.id, 'dispatched')}
                            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black flex items-center gap-1.5 disabled:opacity-50 transition-all"
                          >
                            {updatingOrderId === ord.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Truck className="w-3.5 h-3.5" />}
                            Mark Dispatched
                          </button>
                        )}
                        {ord.status === 'dispatched' && (
                          <button
                            type="button"
                            disabled={updatingOrderId === ord.id}
                            onClick={() => handleUpdateOrderStatus(ord.id, 'delivered')}
                            className="px-4 py-2 rounded-xl bg-green-600 hover:bg-green-500 text-white text-xs font-black flex items-center gap-1.5 disabled:opacity-50 transition-all"
                          >
                            {updatingOrderId === ord.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                            Mark Delivered
                          </button>
                        )}
                        {ord.status === 'delivered' && (
                          <span className="text-xs font-bold text-green-400 flex items-center gap-1">
                            <CheckCircle2 className="w-4 h-4" /> Completed
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <>
        <div className="rounded-3xl glass border-green-500/20 overflow-hidden shadow-2xl animate-slide-up" style={{ animationDelay: '100ms' }}>
          <div className="p-6 bg-green-500/5 border-b border-green-500/10 flex items-center gap-3"><Plus className="w-5 text-green-400" /><h2 className="text-lg font-black text-white">Add Crop Availability</h2></div>
          <form onSubmit={handleSubmit} className="p-6">
            <div className="grid md:grid-cols-4 gap-5">
              <div className="space-y-2"><label className="text-sm font-bold flex items-center gap-1.5 text-green-300/80"><MapPin className="w-4" /> District</label><select required value={formData.district} onChange={e=>setFormData({...formData, district: e.target.value})} style={selectStyle}><option value="">Select...</option>{districts.map(d=><option key={d.district} value={d.district}>{d.district}</option>)}</select></div>
              <div className="space-y-2"><label className="text-sm font-bold flex items-center gap-1.5 text-green-300/80"><PackageOpen className="w-4" /> Vegetable</label><select required value={formData.vegetable} onChange={e=>setFormData({...formData, vegetable: e.target.value})} style={selectStyle}><option value="">Select...</option>{vegetables.map(v=><option key={v} value={v}>{v} {getVegTelugu(v) ? `(${getVegTelugu(v)})` : ''}</option>)}</select></div>
              <div className="space-y-2"><label className="text-sm font-bold flex items-center gap-1.5 text-green-300/80"><Scale className="w-4" /> Quantity (kg)</label><input type="number" required min="1" value={formData.quantity} onChange={e=>setFormData({...formData, quantity: e.target.value})} className="input-dark" /></div>
              <div className="space-y-2"><label className="text-sm font-bold flex items-center gap-1.5 text-green-300/80"><IndianRupee className="w-4" /> Equal Pay Rate (₹/kg)</label><input type="number" required min="1" readOnly={procurementPrice !== null} placeholder="Auto-set rate" value={formData.price} onChange={e=>setFormData({...formData, price: e.target.value})} className={`input-dark ${procurementPrice !== null ? 'opacity-80 cursor-not-allowed border-green-500/30' : ''} ${priceError ? 'border-red-500' : ''}`} /></div>
            </div>
            {priceError && <p className="text-[10px] text-red-400 mt-1">{priceError}</p>}
            <button type="button" onClick={()=>setShowAdvanced(!showAdvanced)} className="mt-4 text-[10px] font-bold uppercase tracking-widest text-green-500/60 hover:text-green-400">{showAdvanced ? '− Hide Address' : '+ Add Address'}</button>
            {showAdvanced && <div className="grid md:grid-cols-3 gap-5 mt-4 animate-scale-in">
              <input type="text" placeholder="Street" value={formData.street} onChange={e=>setFormData({...formData, street: e.target.value})} className="input-dark" />
              <input type="text" placeholder="City" value={formData.city} onChange={e=>setFormData({...formData, city: e.target.value})} className="input-dark" />
              <input type="text" placeholder="Pincode" value={formData.pincode} onChange={e=>setFormData({...formData, pincode: e.target.value})} className="input-dark" />
            </div>}

            {formData.district && formData.vegetable && (
              <div className="mt-5 p-4 rounded-2xl bg-blue-500/10 border border-blue-500/30 flex flex-wrap justify-between items-center gap-3 text-center">
                <div className="text-left">
                  <h4 className="font-bold text-white text-sm">Equal Daily Farmer Pay Rate</h4>
                  <p className="text-[10px] text-blue-200/70">
                    All {formData.district} farmers receive {procurementPrice !== null ? `₹${Math.round(procurementPrice)}/kg` : '--'} · Store price: {hubPrice !== null ? `₹${Math.round(hubPrice)}/kg` : '--'} (incl. Hub margin)
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {checkingPrice ? <Loader2 className="animate-spin text-blue-400" /> : (
                    <div className="text-right">
                      <div className="text-2xl font-black text-blue-400">₹{procurementPrice !== null ? Math.round(procurementPrice) : (predictedPrice !== null ? predictedPrice.toFixed(0) : '--')}<span className="text-xs ml-1">/kg</span></div>
                      {predictedPrice !== null && (
                        <div className="text-[10px] text-slate-400">AI Est: ₹{predictedPrice.toFixed(1)}/kg</div>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setTrendModal({ open: true, vegetable: formData.vegetable, district: formData.district })}
                    className="px-3 py-1.5 rounded-xl bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 border border-blue-500/30 text-xs font-bold flex items-center gap-1.5 transition-all"
                  >
                    <TrendingUp className="w-3.5 h-3.5" /> 30-Day Trend
                  </button>
                </div>
              </div>
            )}

            {formData.district && formData.vegetable && (
              <div className="mt-5 p-4 rounded-2xl glass border-white/5 flex items-center justify-between">
                <div className="flex items-center gap-3"><Navigation className="w-5 text-green-400" /><div><h4 className="font-bold text-white text-sm">GPS Location</h4><p className="text-[10px] text-slate-500">{location ? 'Locked and Verified' : 'Required for consumer map'}</p></div></div>
                <button type="button" onClick={handleGetLocation} className="px-4 py-2 rounded-xl text-xs font-bold bg-green-500/10 text-green-400 border border-green-500/20">{locating ? <Loader2 className="animate-spin" /> : location ? '📍 Locked' : 'Get GPS'}</button>
              </div>
            )}
            <button type="submit" disabled={loading || !!priceError} className="w-full mt-6 py-4 rounded-2xl font-black text-white bg-green-600 hover:bg-green-500 shadow-xl shadow-green-600/20 disabled:opacity-50 flex items-center justify-center gap-2">{loading ? <Loader2 className="animate-spin" /> : <Plus />} List Harvest</button>
          </form>
        </div>

        <div className="rounded-3xl glass border-green-500/20 shadow-2xl overflow-hidden animate-slide-up" style={{ animationDelay: '200ms' }}>
          <div className="p-6 bg-green-500/5 border-b border-green-500/10 flex justify-between items-center"><h2 className="text-lg font-black text-white flex items-center gap-2"><PackageOpen className="w-5 text-green-400" /> Your Active Listings</h2><span className="px-3 py-1 bg-green-500/10 border border-green-500/30 text-[10px] font-bold text-green-400 rounded-full">{crops.length} Listed</span></div>
          <div className="divide-y divide-white/5">
            {crops.length === 0 ? <div className="p-16 text-center opacity-30"><p>No crops listed.</p></div> : crops.map((c, i) => (
              <div key={c.id || i} className="p-5 flex items-center justify-between hover:bg-white/5 transition-all">
                <div className="flex items-center gap-4"><div className="w-12 h-12 rounded-xl bg-green-500/20 flex items-center justify-center font-black text-green-400">{c.vegetable[0]}</div><div><h3 className="font-bold text-white text-sm flex items-center gap-1.5">
                      <span>{c.vegetable}</span>
                      {getVegTelugu(c.vegetable) && <span className="text-[11px] text-green-400 font-medium">({getVegTelugu(c.vegetable)})</span>}
                    </h3><p className="text-[10px] text-slate-500">📍 {c.district}{predictions[c.id] !== undefined ? ` · AI Fair: ₹${predictions[c.id].toFixed(0)}/kg` : ''}</p></div></div>
                <div className="flex flex-col items-end gap-2">
                  <div className="flex gap-2">
                    <div className="flex items-center px-3 py-1 rounded-full bg-green-500/10 border border-green-500/25 text-[10px] font-bold text-green-300">Paid: ₹{c.price}/kg · Equal Rate</div>
                    <div className="flex border border-green-500/30 rounded-full overflow-hidden text-[10px] font-bold"><span className="px-3 py-1 bg-green-500/10 text-green-400">{c.quantity}kg</span><button onClick={()=>handleUpdate(c.id, {quantity: c.quantity+1})} className="px-2 bg-green-500/20">+</button><button onClick={()=>handleUpdate(c.id, {quantity: Math.max(1, c.quantity-1)})} className="px-2 bg-green-500/20">-</button></div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setTrendModal({ open: true, vegetable: c.vegetable, district: c.district })}
                      className="text-[10px] text-blue-400 hover:text-blue-300 font-bold flex items-center gap-1"
                    >
                      <TrendingUp className="w-3 h-3" /> Forecast
                    </button>
                    <button onClick={()=>handleDelete(c.id)} className="text-[10px] text-red-400 hover:underline">Delete</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
          </>
        )}
      </div>
      <VoiceAssistant onCommand={handleVoiceCommand} contextDistrict={formData.district || 'Guntur'} />

      <PriceTrendModal
        isOpen={trendModal.open}
        vegetable={trendModal.vegetable}
        district={trendModal.district}
        onClose={() => setTrendModal({ open: false, vegetable: '', district: '' })}
      />
    </>
  );
}
