import { useState, useEffect } from 'react';
import api from '../api';
import {
  PackageOpen, MapPin, Scale, Plus, Loader2, Navigation, CheckCircle2,
  Sprout, IndianRupee, TrendingUp, ClipboardList, Truck, PackageCheck, Clock, Volume2, Sparkles, XCircle
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import VoiceAssistant from '../components/VoiceAssistant';
import PriceTrendModal from '../components/PriceTrendModal';
import {
  AppLang, FARMER_COPY, getVegEmoji, getVegLocalName, getVegTelugu, speakText
} from '../utils/telugu';
import { calculateDistance } from '../utils/distance';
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
  const [checkingPrice, setCheckingPrice] = useState(false);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [location, setLocation] = useState<{ lat: number; lon: number } | null>(() => {
    try {
      const saved = localStorage.getItem('agrismart_farmer_loc');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [autoAddressLabel, setAutoAddressLabel] = useState<string>(
    () => localStorage.getItem('agrismart_farmer_addr_label') || ''
  );
  const [locating, setLocating] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [activeTab, setActiveTab] = useState<'inventory' | 'orders' | 'advisor'>('inventory');
  const [advVeg, setAdvVeg] = useState('Tomato');
  const [advDist, setAdvDist] = useState(() => localStorage.getItem('agrismart_farmer_district') || 'Guntur');
  const [advHorizon, setAdvHorizon] = useState<0 | 1 | 3>(1);
  const [advResult, setAdvResult] = useState<{ procurement_price: number; predicted_price: number; as_of_date: string } | null>(null);
  const [advLoading, setAdvLoading] = useState(false);
  const [advRecs, setAdvRecs] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [orderSummary, setOrderSummary] = useState<{
    total_orders: number;
    pending_count: number;
    total_earnings: number;
    delivered_earned?: number;
    settled_amount?: number;
    balance_due?: number;
  }>({
    total_orders: 0,
    pending_count: 0,
    total_earnings: 0,
    delivered_earned: 0,
    settled_amount: 0,
    balance_due: 0,
  });
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [uiLang, setUiLang] = useState<AppLang>(() => {
    const saved = localStorage.getItem('agrismart_farmer_lang');
    return (saved === 'te-IN' || saved === 'hi-IN' || saved === 'en-IN') ? saved : 'en-IN';
  });
  const [trendModal, setTrendModal] = useState<{ open: boolean; vegetable: string; district: string }>({
    open: false,
    vegetable: '',
    district: '',
  });
  const navigate = useNavigate();
  const t = FARMER_COPY[uiLang];

  const changeUiLang = (nextLang: AppLang) => {
    setUiLang(nextLang);
    localStorage.setItem('agrismart_farmer_lang', nextLang);
  };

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
        setPayouts(ordRes.data.payouts || []);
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
        if (distRes.data.success) {
          setDistricts(distRes.data.districts);
          const firstCropDist = cropsRes.data.success && cropsRes.data.crops?.[0]?.district;
          const savedDist = localStorage.getItem('agrismart_farmer_district');
          const defaultDist = savedDist || firstCropDist || (distRes.data.districts.find((d: any) => d.district === 'Guntur')?.district) || distRes.data.districts[0]?.district || '';
          if (defaultDist) {
            setFormData(prev => prev.district ? prev : { ...prev, district: defaultDist });
          }
          detectFarmerGps(distRes.data.districts, true);
        }
        if (vegRes.data.success) setVegetables(vegRes.data.vegetables);
        if (ordRes.data.success) {
          setOrders(ordRes.data.orders || []);
          setPayouts(ordRes.data.payouts || []);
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
            setFormData(prev => ({ ...prev, price: String(Math.round(procRate)) }));
          }
        } catch {} finally { setCheckingPrice(false); }
      } else { setPredictedPrice(null); setProcurementPrice(null); }
    };
    fetchPrediction();
  }, [formData.district, formData.vegetable]);

  useEffect(() => {
    if (formData.price) {
      const p = parseFloat(formData.price);
      if (isNaN(p) || p <= 0) {
        setPriceError('⚠️ Price must be greater than ₹0/kg');
      } else { setPriceError(null); }
    } else { setPriceError(null); }
  }, [formData.price]);

  const detectFarmerGps = (districtPool: any[], silent = false) => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { latitude: lat, longitude: lon } = pos.coords;
      const coords = { lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)) };
      setLocation(coords);
      localStorage.setItem('agrismart_farmer_loc', JSON.stringify(coords));

      let matchedDist = '';
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`);
        const data = await res.json();
        const addr = data.address || {};
        const rawDist = String(addr.state_district || addr.county || addr.city || '');
        matchedDist = districtPool.find(d => rawDist.toLowerCase().includes(d.district.toLowerCase()))?.district || '';

        if (!matchedDist && districtPool.length > 0) {
          let bestDist = '';
          let minKm = Infinity;
          for (const d of districtPool) {
            if (typeof d.latitude === 'number' && typeof d.longitude === 'number') {
              const km = calculateDistance(lat, lon, d.latitude, d.longitude);
              if (km !== null && km < minKm) {
                minKm = km;
                bestDist = d.district;
              }
            }
          }
          matchedDist = bestDist;
        }

        const nextCity = addr.city || addr.town || addr.village || addr.suburb || '';
        const nextStreet = addr.road || addr.neighbourhood || addr.hamlet || '';
        const nextPin = addr.postcode || '';
        const fullLabel = [nextStreet, nextCity, matchedDist || rawDist, nextPin].filter(Boolean).join(', ');

        if (matchedDist) {
          localStorage.setItem('agrismart_farmer_district', matchedDist);
          setAdvDist(matchedDist);
        }
        if (fullLabel) {
          setAutoAddressLabel(fullLabel);
          localStorage.setItem('agrismart_farmer_addr_label', fullLabel);
        }
        setFormData(p => ({
          ...p,
          city: nextCity || p.city,
          pincode: nextPin || p.pincode,
          street: nextStreet || p.street,
          district: matchedDist || p.district,
        }));
      } catch {
        if (districtPool.length > 0) {
          let bestDist = '';
          let minKm = Infinity;
          for (const d of districtPool) {
            if (typeof d.latitude === 'number' && typeof d.longitude === 'number') {
              const km = calculateDistance(lat, lon, d.latitude, d.longitude);
              if (km !== null && km < minKm) {
                minKm = km;
                bestDist = d.district;
              }
            }
          }
          if (bestDist) {
            localStorage.setItem('agrismart_farmer_district', bestDist);
            setFormData(p => ({ ...p, district: bestDist }));
          }
        }
      }
      setLocating(false);
      if (!silent) {
        toast.success(uiLang === 'te-IN' ? 'స్థానం మరియు చిరునామా ఖరారయ్యాయి!' : uiLang === 'hi-IN' ? 'लोकेशन और पता लॉक हो गया!' : 'Farm GPS & address detected!');
      }
    }, () => {
      setLocating(false);
      if (!silent) {
        toast.error('Please allow GPS access to auto-detect your farm address.');
      }
    }, { enableHighAccuracy: true, timeout: 10000 });
  };

  const handleGetLocation = () => detectFarmerGps(districts, false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveDistrict = (
      formData.district ||
      localStorage.getItem('agrismart_farmer_district') ||
      districts[0]?.district ||
      ''
    ).trim();
    if (!effectiveDistrict) {
      toast.error(uiLang === 'te-IN' ? 'దయచేసి మీ జిల్లాను ఎంచుకోండి' : uiLang === 'hi-IN' ? 'कृपया अपना जिला चुनें' : 'Please select your district');
      return;
    }
    if (!formData.vegetable) {
      toast.error(uiLang === 'te-IN' ? 'దయచేసి కూరగాయను ఎంచుకోండి' : uiLang === 'hi-IN' ? 'कृपया सब्जी चुनें' : 'Please select a vegetable');
      return;
    }
    const qtyNum = parseFloat(formData.quantity || '0');
    if (isNaN(qtyNum) || qtyNum <= 0) {
      toast.error(uiLang === 'te-IN' ? 'దయచేసి సరైన బరువు (కేజీ) నమోదు చేయండి' : uiLang === 'hi-IN' ? 'कृपया सही मात्रा (किलो) दर्ज करें' : 'Please enter a valid quantity in kg');
      return;
    }
    const rawPriceNum = parseFloat(formData.price || '0');
    const submitPrice = !isNaN(rawPriceNum) && rawPriceNum > 0
      ? rawPriceNum
      : (procurementPrice !== null ? Math.round(procurementPrice) : 0);
    if (!submitPrice || submitPrice <= 0) {
      toast.error(uiLang === 'te-IN' ? 'దయచేసి కిలో ధర నమోదు చేయండి' : uiLang === 'hi-IN' ? 'कृपया प्रति किलो दाम दर्ज करें' : 'Please enter your price per kg');
      return;
    }
    if (priceError) {
      toast.error(priceError);
      return;
    }
    if (!formData.district && effectiveDistrict) {
      setFormData(prev => ({ ...prev, district: effectiveDistrict }));
    }
    setLoading(true);
    try {
      const res = await api.post('/farmer/details', {
        farmer_id: farmerId || '',
        name: farmerName || '',
        mobile: farmerMobile || '',
        district: effectiveDistrict,
        vegetable: formData.vegetable,
        quantity: qtyNum,
        price: submitPrice,
        street: formData.street || '',
        city: formData.city || '',
        pincode: formData.pincode || '',
        lat: location?.lat ?? null,
        lon: location?.lon ?? null,
      });
      if (res.data.success) {
        setCrops([...crops, res.data.entry]);
        const spokenVeg = getVegLocalName(formData.vegetable, uiLang);
        speakText(
          uiLang === 'te-IN' ? `${formData.quantity} కేజీల ${spokenVeg} లిస్ట్ అయింది!`
          : uiLang === 'hi-IN' ? `${formData.quantity} किलो ${spokenVeg} लिस्ट हो गई!`
          : `${formData.quantity} kg ${formData.vegetable} listed!`,
          uiLang
        );
        setFormData(prev => ({ ...prev, district: effectiveDistrict, vegetable: '', quantity: '', price: '' }));
        toast.success(`Crop listed at ₹${res.data.entry?.price ?? submitPrice}/kg! 🌾`);
      } else {
        toast.error(res.data.message || "Could not list crop");
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.response?.data?.detail?.[0]?.msg || 'Server error while saving crop';
      toast.error(msg);
    } finally { setLoading(false); }
  };

  const handleVoiceCommand = async (res: any) => {
    if (res.intent === 'add_crop_confirm' && res.data) {
      const { vegetable, quantity, district, price } = res.data;
      const matchedVeg = vegetables.find(v => v.toLowerCase() === String(vegetable || '').toLowerCase()) || vegetable;
      const matchedDist = districts.find(d => d.district.toLowerCase() === String(district || '').toLowerCase())?.district || formData.district || districts[0]?.district || 'Guntur';
      if (!matchedVeg || !quantity) return;
      try {
        const postRes = await api.post('/farmer/details', {
          farmer_id: farmerId || '',
          name: farmerName || '',
          mobile: farmerMobile || '',
          district: matchedDist,
          vegetable: matchedVeg,
          quantity: Number(quantity),
          price: Number(price || 0),
          street: formData.street || '',
          city: formData.city || '',
          pincode: formData.pincode || '',
          lat: location?.lat ?? null,
          lon: location?.lon ?? null,
        });
        if (postRes.data.success) {
          setCrops(prev => [...prev, postRes.data.entry]);
          setActiveTab('inventory');
          toast.success(`${quantity} kg ${matchedVeg} listed at ₹${postRes.data.entry.price}/kg!`);
        } else {
          toast.error(postRes.data.message || 'Could not list crop');
        }
      } catch {
        toast.error('Server error while saving crop');
      }
    } else if (res.intent === 'add_crop') {
      const { vegetable, quantity, district, price } = res.data;
      const matchedVeg = vegetables.find(v => v.toLowerCase() === vegetable?.toLowerCase()) || vegetable;
      const matchedDist = districts.find(d => d.district.toLowerCase() === district?.toLowerCase())?.district || district;
      setFormData(prev => ({ ...prev, vegetable: matchedVeg || prev.vegetable, quantity: quantity ? String(quantity) : prev.quantity, district: matchedDist || prev.district, price: price ? String(price) : prev.price }));
      toast.success("Voice Data Applied!");
    } else if (res.intent === 'predict' && res.data?.vegetable) {
      setTrendModal({ open: true, vegetable: res.data.vegetable, district: res.data.district || formData.district || 'Guntur' });
    } else if (res.intent === 'navigate') {
      navigate(res.data.path);
    }
  };

  const speakDashboardGuide = () => {
    if (uiLang === 'te-IN') {
      speakText(`మీ డ్యాష్‌బోర్డ్: ${crops.length} పంటలు లిస్ట్ అయ్యాయి. ${orderSummary.pending_count} ఆర్డర్లు ప్యాక్ చేయడానికి సిద్ధంగా ఉన్నాయి. మొత్తం ఆదాయం ${orderSummary.total_earnings} రూపాయలు. పంట అమ్మడానికి కూరగాయ బొమ్మను నొక్కండి లేదా మైక్ నొక్కి మాట్లాడండి.`, 'te-IN');
    } else if (uiLang === 'hi-IN') {
      speakText(`आपका डैशबोर्ड: ${crops.length} फसलें लिस्ट हैं। ${orderSummary.pending_count} ऑर्डर पैक करने के लिए तैयार हैं। कुल कमाई ${orderSummary.total_earnings} रुपये। फसल बेचने के लिए सब्जी की तस्वीर दबाएं या माइक पर बोलें।`, 'hi-IN');
    } else {
      speakText(`Your dashboard: ${crops.length} crops listed, ${orderSummary.pending_count} orders waiting to pack, total earnings ${orderSummary.total_earnings} rupees. Tap any vegetable picture or press Speak to sell.`, 'en-IN');
    }
  };

  const speakOrderSummary = (ord: any) => {
    const first = ord.items?.[0];
    const veg = first ? getVegLocalName(first.vegetable, uiLang) : '';
    const qty = first?.quantity ?? '';
    if (uiLang === 'te-IN') {
      speakText(`ఆర్డర్: ${qty} కేజీల ${veg}. మీకు వచ్చే మొత్తం ${ord.farmer_subtotal} రూపాయలు. ${ord.status === 'pending' ? 'ప్యాక్ చేయడానికి పసుపు బటన్ నొక్కండి.' : ''}`, 'te-IN');
    } else if (uiLang === 'hi-IN') {
      speakText(`ऑर्डर: ${qty} किलो ${veg}। आपकी कुल कमाई ${ord.farmer_subtotal} रुपये। ${ord.status === 'pending' ? 'पैक करने के लिए पीला बटन दबाएं।' : ''}`, 'hi-IN');
    } else {
      speakText(`Order for ${qty} kg ${first?.vegetable || 'produce'}. Payout ${ord.farmer_subtotal} rupees. Status ${ord.status}.`, 'en-IN');
    }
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
    const req = {
      ...currentCrop,
      ...diff,
      farmer_id: farmerId || currentCrop.farmer_id || '',
      name: currentCrop.name || farmerName || '',
      mobile: currentCrop.mobile || farmerMobile || '',
      street: currentCrop.street || '',
      city: currentCrop.city || '',
      pincode: currentCrop.pincode || '',
    };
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

  const handleAdvisorPredict = async (veg = advVeg, dist = advDist, horizon = advHorizon) => {
    if (!veg || !dist) return;
    setAdvLoading(true);
    try {
      const target = new Date();
      target.setMonth(target.getMonth() + horizon);
      const res = await api.post('/predict-price', {
        vegetable: veg,
        district: dist,
        month: target.getMonth() + 1,
        year: target.getFullYear(),
      });
      if (res.data.success) {
        const proc = Math.round(res.data.procurement_price ?? res.data.latest_price ?? res.data.predicted_price);
        setAdvResult({
          procurement_price: proc,
          predicted_price: res.data.predicted_price,
          as_of_date: res.data.as_of_date || 'Today',
        });
      }
    } catch {} finally { setAdvLoading(false); }
  };

  useEffect(() => {
    if (activeTab !== 'advisor' || !advDist) return;
    handleAdvisorPredict(advVeg, advDist, advHorizon);
    api.get(`/recommendations?district=${encodeURIComponent(advDist)}`)
      .then((res) => { if (res.data.success) setAdvRecs(res.data.recommendations || []); })
      .catch(() => {});
  }, [activeTab, advDist, advVeg, advHorizon]);

  const selectStyle = { background: 'rgba(10,15,30,0.8)', border: '1px solid rgba(34,197,94,0.2)', color: 'white', borderRadius: '10px', padding: '10px 14px', width: '100%', outline: 'none' };

  if (fetching) return <div className="flex flex-col items-center mt-20 gap-4"><Loader2 className="w-10 h-10 animate-spin text-green-500" /><p className="text-sm text-slate-500">Loading profile...</p></div>;

  return (
    <>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-32 space-y-6">
        <Toaster position="top-center" toastOptions={{ style: { background: '#1e293b', color: '#fff' } }} />
        <div className="flex flex-wrap items-center justify-between gap-4 mb-2 animate-slide-up">
          <div className="flex items-center gap-4">
            <div className="p-3 rounded-2xl glass border-green-500/30 shadow-lg"><Sprout className="w-6 h-6 text-green-400" /></div>
            <div><h1 className="text-2xl font-black text-white">{t.title}</h1><p className="text-sm text-slate-400">{t.subtitle}</p></div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex p-1 rounded-xl bg-slate-900/90 border border-white/10">
              {([
                { code: 'en-IN', label: 'EN' },
                { code: 'te-IN', label: 'తెలుగు' },
                { code: 'hi-IN', label: 'हिन्दी' },
              ] as { code: AppLang; label: string }[]).map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => changeUiLang(l.code)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all ${
                    uiLang === l.code ? 'bg-green-600 text-white shadow' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={speakDashboardGuide}
              className="px-3 py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs font-black flex items-center gap-1.5 transition-all"
              title="Listen to dashboard summary"
            >
              <Volume2 className="w-4 h-4" />
              <span>{t.listenGuide}</span>
            </button>
          </div>
        </div>

        {/* KPI Summary Cards */}
        <div className="grid grid-cols-3 gap-3 sm:gap-4 animate-slide-up">
          <div className="p-4 rounded-2xl glass border-green-500/20">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t.activeCrops}</p>
            <p className="text-2xl font-black text-white mt-1">{crops.length}</p>
          </div>
          <div className="p-4 rounded-2xl glass border-blue-500/20">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t.pendingOrders}</p>
            <p className="text-2xl font-black text-amber-400 mt-1">{orderSummary.pending_count}</p>
          </div>
          <div className="p-4 rounded-2xl glass border-green-500/20">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t.earnings}</p>
            <p className="text-2xl font-black text-green-400 mt-1">₹{orderSummary.total_earnings}</p>
            <p className="text-[10px] text-slate-400 mt-0.5">
              ₹{orderSummary.settled_amount ?? 0} settled · <span className="text-amber-300 font-semibold">₹{orderSummary.balance_due ?? 0} due</span>
            </p>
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
            <PackageOpen className="w-4 h-4" /> {t.tabInventory} ({crops.length})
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
            <span>{t.tabOrders}</span>
            {orderSummary.pending_count > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black animate-pulse">
                {orderSummary.pending_count} New
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('advisor')}
            className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all ${
              activeTab === 'advisor'
                ? 'bg-purple-600 text-white shadow-lg shadow-purple-600/20'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>{t.tabAdvisor}</span>
          </button>
        </div>

        {activeTab === 'advisor' ? (
          <div className="space-y-6 animate-slide-up">
            <div className="rounded-3xl glass border-purple-500/25 p-6 shadow-2xl space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-purple-500/20"><Sparkles className="w-5 h-5 text-purple-300" /></div>
                  <div>
                    <h2 className="text-lg font-black text-white">AI Crop Price & Harvest Advisor</h2>
                    <p className="text-[11px] text-slate-400">See which crop pays more & decide whether to sell today or wait</p>
                  </div>
                </div>
                {advResult && (
                  <button
                    type="button"
                    onClick={() => {
                      const vName = getVegLocalName(advVeg, uiLang);
                      const diff = Math.round(advResult.predicted_price - advResult.procurement_price);
                      if (uiLang === 'te-IN') {
                        speakText(`${advDist} లో ${vName} నేటి ధర కిలో ${advResult.procurement_price} రూపాయలు. AI అంచనా ${Math.round(advResult.predicted_price)} రూపాయలు. ${diff >= 2 ? 'ధర పెరిగే అవకాశం ఉంది.' : 'నేడు అమ్మడం మంచిది.'}`, 'te-IN');
                      } else if (uiLang === 'hi-IN') {
                        speakText(`${advDist} में ${vName} का आज का रेट ${advResult.procurement_price} रुपये किलो है। AI अनुमान ${Math.round(advResult.predicted_price)} रुपये है। ${diff >= 2 ? 'दाम बढ़ने की उम्मीद है।' : 'आज बेचना अच्छा है।'}`, 'hi-IN');
                      } else {
                        speakText(`${advVeg} in ${advDist}: today's equal rate is ${advResult.procurement_price} rupees per kg, AI forecast is ${advResult.predicted_price} rupees. ${diff >= 2 ? 'Prices may rise.' : 'Selling today is strong.'}`, 'en-IN');
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs font-black flex items-center gap-1.5"
                  >
                    <Volume2 className="w-4 h-4" /> {t.listenGuide}
                  </button>
                )}
              </div>

              <div className="grid md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase text-purple-300/80 block">Vegetable</label>
                  <select value={advVeg} onChange={e => setAdvVeg(e.target.value)} style={selectStyle}>
                    {vegetables.map(v => <option key={v} value={v}>{getVegEmoji(v)} {v} {getVegTelugu(v) ? `(${getVegTelugu(v)})` : ''}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase text-purple-300/80 block">District</label>
                  <select value={advDist} onChange={e => setAdvDist(e.target.value)} style={selectStyle}>
                    {districts.map(d => <option key={d.district} value={d.district}>{d.district}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase text-purple-300/80 block">Forecast Window</label>
                  <select value={advHorizon} onChange={e => setAdvHorizon(Number(e.target.value) as 0 | 1 | 3)} style={selectStyle}>
                    <option value={0}>This Month (Current)</option>
                    <option value={1}>Next Month (+1M)</option>
                    <option value={3}>In 3 Months (+3M)</option>
                  </select>
                </div>
              </div>

              {advLoading ? (
                <div className="py-6 flex items-center justify-center gap-2 text-purple-300 text-xs font-bold">
                  <Loader2 className="w-4 h-4 animate-spin" /> Running AI market forecast...
                </div>
              ) : advResult && (
                <div className="grid sm:grid-cols-3 gap-4">
                  <div className="p-4 rounded-2xl bg-slate-900/70 border border-white/10">
                    <p className="text-[10px] font-bold uppercase text-slate-400">Today&apos;s Equal Pay Rate</p>
                    <p className="text-2xl font-black text-white mt-1">₹{advResult.procurement_price}<span className="text-xs text-slate-400 font-normal">/kg</span></p>
                  </div>
                  <div className="p-4 rounded-2xl bg-purple-500/10 border border-purple-500/30">
                    <p className="text-[10px] font-bold uppercase text-purple-300">
                      AI Forecast ({advHorizon === 0 ? 'Current Month' : advHorizon === 1 ? '+1 Month' : '+3 Months'})
                    </p>
                    <p className="text-2xl font-black text-purple-300 mt-1">₹{advResult.predicted_price}<span className="text-xs text-slate-400 font-normal">/kg</span></p>
                  </div>
                  <div className={`p-4 rounded-2xl border flex flex-col justify-between ${
                    advResult.predicted_price - advResult.procurement_price >= 2
                      ? 'bg-amber-500/10 border-amber-500/30'
                      : 'bg-green-500/10 border-green-500/30'
                  }`}>
                    <p className="text-[10px] font-bold uppercase text-slate-300">AI Harvest Guidance</p>
                    <p className="text-sm font-black text-white mt-1">
                      {advResult.predicted_price - advResult.procurement_price >= 2
                        ? `📈 Likely to rise (+₹${(advResult.predicted_price - advResult.procurement_price).toFixed(1)}/kg) — Wait if storable`
                        : '✅ Strong rate today — Sell now'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setTrendModal({ open: true, vegetable: advVeg, district: advDist })}
                      className="mt-2 text-[11px] font-bold text-blue-300 hover:underline flex items-center gap-1"
                    >
                      <TrendingUp className="w-3.5 h-3.5" /> View 30-Day Trend Chart
                    </button>
                  </div>
                </div>
              )}
            </div>

            {advRecs.length > 0 && (
              <div className="rounded-3xl glass border-green-500/20 p-6 shadow-2xl">
                <h3 className="text-base font-black text-white mb-1">Top Profitable Crops in {advDist}</h3>
                <p className="text-[11px] text-slate-400 mb-4">Compare market &amp; forecasted per-kg rates before planting next</p>
                <div className="grid sm:grid-cols-2 md:grid-cols-4 gap-3">
                  {advRecs.map((r: any, idx: number) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => { setAdvVeg(r.vegetable); setTrendModal({ open: true, vegetable: r.vegetable, district: r.district }); }}
                      className="p-3.5 rounded-2xl bg-slate-900/60 border border-white/10 hover:border-green-500/40 text-left transition-all"
                    >
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-xl">{getVegEmoji(r.vegetable)}</span>
                        <div className="font-bold text-white text-xs truncate">{getVegLocalName(r.vegetable, uiLang)}</div>
                      </div>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">Now: ₹{Math.round(r.avg_price)}</span>
                        <span className="text-green-400 font-black">AI: ₹{r.predicted_price}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : activeTab === 'orders' ? (
          <div className="space-y-6 animate-slide-up">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-2xl glass border-white/10">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Delivered Earned</p>
                <p className="text-xl font-black text-white mt-1">₹{orderSummary.delivered_earned ?? 0}</p>
              </div>
              <div className="p-4 rounded-2xl glass border-emerald-500/25">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Settled by Hub</p>
                <p className="text-xl font-black text-emerald-400 mt-1">₹{orderSummary.settled_amount ?? 0}</p>
              </div>
              <div className="p-4 rounded-2xl glass border-amber-500/25">
                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">Balance Due</p>
                <p className="text-xl font-black text-amber-300 mt-1">₹{orderSummary.balance_due ?? 0}</p>
              </div>
            </div>

            <div className="rounded-3xl glass border-blue-500/20 shadow-2xl overflow-hidden">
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
                            ord.status === 'cancelled' ? 'bg-red-500/15 text-red-400 border-red-500/30' :
                            'bg-yellow-500/15 text-yellow-300 border-yellow-500/30'
                          }`}>
                            {ord.status === 'delivered' ? <CheckCircle2 className="w-3 h-3" /> :
                             ord.status === 'dispatched' ? <Truck className="w-3 h-3" /> :
                             ord.status === 'packing' ? <PackageCheck className="w-3 h-3" /> :
                             ord.status === 'cancelled' ? <XCircle className="w-3 h-3" /> :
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
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => speakOrderSummary(ord)}
                          className="px-3 py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs font-black flex items-center gap-1.5 transition-all"
                        >
                          <Volume2 className="w-3.5 h-3.5" /> {t.listenOrder}
                        </button>
                        {ord.status === 'pending' && (
                          <button
                            type="button"
                            disabled={updatingOrderId === ord.id}
                            onClick={() => handleUpdateOrderStatus(ord.id, 'packing')}
                            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1.5 disabled:opacity-50 transition-all"
                          >
                            {updatingOrderId === ord.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackageCheck className="w-3.5 h-3.5" />}
                            {t.acceptPack}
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
                            {t.dispatchBtn}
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
                            {t.deliveredBtn}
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

            {payouts.length > 0 && (
              <div className="rounded-3xl glass border-emerald-500/20 shadow-2xl overflow-hidden">
                <div className="px-6 py-4 bg-emerald-500/5 border-b border-emerald-500/10 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <IndianRupee className="w-4 h-4 text-emerald-400" />
                    <h3 className="text-sm font-black text-white">Settlement Payouts Received</h3>
                  </div>
                  <span className="text-[11px] font-bold text-emerald-300">{payouts.length} Transfers</span>
                </div>
                <div className="divide-y divide-white/5">
                  {payouts.map((p: any) => (
                    <div key={p.id} className="px-6 py-3.5 flex items-center justify-between text-xs hover:bg-white/5">
                      <div>
                        <span className="font-black text-white">{p.id}</span>
                        <span className="text-slate-400 ml-2">· {p.reference || 'Settlement Transfer'}</span>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {p.settled_at ? new Date(p.settled_at).toLocaleString() : ''}
                        </div>
                      </div>
                      <span className="text-sm font-black text-emerald-400">+ ₹{p.amount}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
        <div className="rounded-3xl glass border-green-500/20 overflow-hidden shadow-2xl animate-slide-up" style={{ animationDelay: '100ms' }}>
          <div className="p-6 bg-green-500/5 border-b border-green-500/10 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Plus className="w-5 text-green-400" />
              <h2 className="text-lg font-black text-white">{t.addCropTitle}</h2>
            </div>
            <button
              type="button"
              onClick={handleGetLocation}
              className={`px-3.5 py-2 rounded-xl text-xs font-black border flex items-center gap-1.5 transition-all ${
                location ? 'bg-green-500/20 text-green-300 border-green-500/40' : 'bg-blue-500/15 text-blue-300 border-blue-500/30 hover:bg-blue-500/25'
              }`}
            >
              {locating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5" />}
              <span>{location ? t.gpsLocked : t.autoGps}</span>
            </button>
          </div>
          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            {/* Picture-Tap Vegetable Grid */}
            <div className="space-y-2.5">
              <label className="text-sm font-bold flex items-center gap-1.5 text-green-300/90">
                <PackageOpen className="w-4" /> {t.pickVeg}
              </label>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                {vegetables.map((v) => {
                  const selected = formData.vegetable === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        setFormData(prev => ({ ...prev, vegetable: v }));
                        speakText(getVegLocalName(v, uiLang), uiLang);
                      }}
                      className={`p-2.5 rounded-2xl border text-center transition-all flex flex-col items-center justify-center gap-1 ${
                        selected
                          ? 'bg-green-600/25 border-green-400 shadow-lg shadow-green-500/15 scale-[1.03]'
                          : 'bg-slate-900/60 border-white/10 hover:border-green-500/40'
                      }`}
                    >
                      <span className="text-2xl leading-none">{getVegEmoji(v)}</span>
                      <span className={`text-[10px] font-bold leading-tight line-clamp-1 ${selected ? 'text-white' : 'text-slate-300'}`}>
                        {getVegLocalName(v, uiLang)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid md:grid-cols-3 gap-5">
              <div className="space-y-2">
                <label className="text-sm font-bold flex items-center gap-1.5 text-green-300/80"><MapPin className="w-4" /> {t.pickDistrict}</label>
                <select value={formData.district} onChange={e => { localStorage.setItem('agrismart_farmer_district', e.target.value); setFormData({...formData, district: e.target.value}); }} style={selectStyle}>
                  <option value="">Select...</option>
                  {districts.map(d=><option key={d.district} value={d.district}>{d.district}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-bold flex items-center gap-1.5 text-green-300/80"><Scale className="w-4" /> {t.qtyLabel}</label>
                <input type="number" step="any" min="1" placeholder="e.g. 50" value={formData.quantity} onChange={e=>setFormData({...formData, quantity: e.target.value})} className="input-dark" />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[25, 50, 100, 250].map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, quantity: String(w) }))}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black border transition-all ${
                        formData.quantity === String(w)
                          ? 'bg-green-600 text-white border-green-400'
                          : 'bg-white/5 text-slate-300 border-white/10 hover:border-green-500/40'
                      }`}
                    >
                      {w} kg
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-bold flex items-center gap-1.5 text-green-300/80"><IndianRupee className="w-4" /> {t.payRateLabel} (₹/kg)</label>
                <input type="number" step="any" min="1" placeholder="Set ₹/kg price" value={formData.price} onChange={e=>setFormData({...formData, price: e.target.value})} className={`input-dark ${priceError ? 'border-red-500' : ''}`} />
              </div>
            </div>
            {priceError && <p className="text-[10px] text-red-400 mt-1">{priceError}</p>}

            {/* Auto-Detected GPS Address Pill */}
            <div className="p-3.5 rounded-2xl bg-slate-900/60 border border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <MapPin className={`w-4 h-4 shrink-0 ${location ? 'text-green-400' : 'text-blue-400'}`} />
                <div className="text-xs truncate">
                  {locating ? (
                    <span className="text-blue-300 font-semibold">Detecting your farm GPS address...</span>
                  ) : autoAddressLabel || [formData.street, formData.city, formData.district, formData.pincode].filter(Boolean).length > 0 ? (
                    <span className="text-slate-200">
                      <b className="text-green-400">Farm Location:</b>{' '}
                      {autoAddressLabel || [formData.street, formData.city, formData.district, formData.pincode].filter(Boolean).join(', ')}
                    </span>
                  ) : (
                    <span className="text-slate-400">Tap Locate Me to auto-fill your village, city &amp; district</span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button type="button" onClick={handleGetLocation} className="text-[11px] font-bold text-blue-300 hover:text-blue-200">
                  {locating ? 'Detecting...' : '↻ Refresh GPS'}
                </button>
                <button type="button" onClick={()=>setShowAdvanced(!showAdvanced)} className="text-[10px] font-bold uppercase tracking-widest text-green-400/80 hover:text-green-300">
                  {showAdvanced ? '− Hide Fields' : '+ Edit Address'}
                </button>
              </div>
            </div>

            {showAdvanced && <div className="grid md:grid-cols-3 gap-5 animate-scale-in">
              <input type="text" placeholder="Street" value={formData.street} onChange={e=>setFormData({...formData, street: e.target.value})} className="input-dark" />
              <input type="text" placeholder="City" value={formData.city} onChange={e=>setFormData({...formData, city: e.target.value})} className="input-dark" />
              <input type="text" placeholder="Pincode" value={formData.pincode} onChange={e=>setFormData({...formData, pincode: e.target.value})} className="input-dark" />
            </div>}

            {formData.district && formData.vegetable && (
              <div className="p-4 rounded-2xl bg-blue-500/10 border border-blue-500/30 flex flex-wrap justify-between items-center gap-3 text-center">
                <div className="text-left">
                  <h4 className="font-bold text-white text-sm">AI Suggested Market Price (Editable)</h4>
                  <p className="text-[10px] text-blue-200/70">
                    Suggested {formData.district} rate: {procurementPrice !== null ? `₹${Math.round(procurementPrice)}/kg` : '--'} · You can edit your price above anytime
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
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
                    onClick={() => {
                      const rate = procurementPrice !== null ? Math.round(procurementPrice) : Math.round(predictedPrice || 0);
                      const vName = getVegLocalName(formData.vegetable, uiLang);
                      speakText(
                        uiLang === 'te-IN' ? `${vName} మార్కెట్ అంచనా ధర కిలో ${rate} రూపాయలు.`
                        : uiLang === 'hi-IN' ? `${vName} का अनुमानित बाजार दाम ${rate} रुपये प्रति किलो है।`
                        : `${formData.vegetable} suggested market rate is ${rate} rupees per kg.`,
                        uiLang
                      );
                    }}
                    className="p-2 rounded-xl bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 border border-blue-500/30 transition-all"
                    title="Listen to rate"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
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

            <button type="submit" disabled={loading || !!priceError} className="w-full py-4 rounded-2xl font-black text-base text-white bg-green-600 hover:bg-green-500 shadow-xl shadow-green-600/20 disabled:opacity-50 flex items-center justify-center gap-2">{loading ? <Loader2 className="animate-spin" /> : <Plus />} {t.listButton}</button>
          </form>
        </div>

        <div className="rounded-3xl glass border-green-500/20 shadow-2xl overflow-hidden animate-slide-up" style={{ animationDelay: '200ms' }}>
          <div className="p-6 bg-green-500/5 border-b border-green-500/10 flex justify-between items-center"><h2 className="text-lg font-black text-white flex items-center gap-2"><PackageOpen className="w-5 text-green-400" /> {t.tabInventory}</h2><span className="px-3 py-1 bg-green-500/10 border border-green-500/30 text-[10px] font-bold text-green-400 rounded-full">{crops.length} Listed</span></div>
          <div className="divide-y divide-white/5">
            {crops.length === 0 ? <div className="p-16 text-center opacity-30"><p>No crops listed.</p></div> : crops.map((c, i) => (
              <div key={c.id || i} className="p-5 flex items-center justify-between hover:bg-white/5 transition-all">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-green-500/15 border border-green-500/25 flex items-center justify-center text-2xl">{getVegEmoji(c.vegetable)}</div>
                  <div>
                    <h3 className="font-bold text-white text-sm flex items-center gap-1.5">
                      <span>{c.vegetable}</span>
                      {getVegTelugu(c.vegetable) && <span className="text-[11px] text-green-400 font-medium">({getVegTelugu(c.vegetable)})</span>}
                    </h3>
                    <p className="text-[10px] text-slate-500">📍 {c.district}{predictions[c.id] !== undefined ? ` · AI Fair: ₹${predictions[c.id].toFixed(0)}/kg` : ''}</p>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const vName = getVegLocalName(c.vegetable, uiLang);
                        speakText(
                          uiLang === 'te-IN' ? `${vName}, ${c.quantity} కేజీలు, కిలో ${c.price} రూపాయలు.`
                          : uiLang === 'hi-IN' ? `${vName}, ${c.quantity} किलो, दाम ${c.price} रुपये किलो।`
                          : `${c.vegetable}, ${c.quantity} kg at ${c.price} rupees per kg.`,
                          uiLang
                        );
                      }}
                      className="p-1.5 rounded-lg bg-blue-500/15 text-blue-300 border border-blue-500/30 hover:bg-blue-500/25"
                      title="Listen"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                    <div className="flex border border-green-500/30 rounded-full overflow-hidden text-[10px] font-bold"><span className="px-3 py-1 bg-green-500/10 text-green-300">₹{c.price}/kg</span><button type="button" onClick={()=>handleUpdate(c.id, {price: Number(c.price || 1)+1})} className="px-2 bg-green-500/20 hover:bg-green-500/35" title="Increase price ₹1">+</button><button type="button" onClick={()=>handleUpdate(c.id, {price: Math.max(1, Number(c.price || 1)-1)})} className="px-2 bg-green-500/20 hover:bg-green-500/35" title="Decrease price ₹1">-</button></div>
                    <div className="flex border border-green-500/30 rounded-full overflow-hidden text-[10px] font-bold"><span className="px-3 py-1 bg-green-500/10 text-green-400">{c.quantity}kg</span><button type="button" onClick={()=>handleUpdate(c.id, {quantity: Number(c.quantity || 1)+1})} className="px-2 bg-green-500/20">+</button><button type="button" onClick={()=>handleUpdate(c.id, {quantity: Math.max(1, Number(c.quantity || 1)-1)})} className="px-2 bg-green-500/20">-</button></div>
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
      <VoiceAssistant
        onCommand={handleVoiceCommand}
        contextDistrict={formData.district || 'Guntur'}
        lang={uiLang}
        onLangChange={changeUiLang}
      />

      <PriceTrendModal
        isOpen={trendModal.open}
        vegetable={trendModal.vegetable}
        district={trendModal.district}
        onClose={() => setTrendModal({ open: false, vegetable: '', district: '' })}
      />
    </>
  );
}
